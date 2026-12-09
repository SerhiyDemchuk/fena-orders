import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { buildApp } from '../app.js';
import { prisma } from '../prisma.js';
import { resetDb } from '../test-helpers.js';
import { backoffMs, processOutbox } from './process.js';
import { formatMoney, renderOrderConfirmation } from '../mail/templates.js';
import type { EmailMessage } from '../mail/mailer.js';

const app = buildApp();

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

// Creates and pays an order, which writes one outbox row.
async function createPaid(productId = 'prod_giftcard') {
  const created = await app.inject({
    method: 'POST', url: '/orders',
    payload: { email: 'alice@example.com', items: [{ productId, quantity: 1 }] },
  });
  const id = created.json().id as string;
  await app.inject({
    method: 'POST', url: `/orders/${id}/payments`,
    payload: { email: 'alice@example.com', outcome: 'success' },
  });
  return id;
}

const rowOf = (orderId: string) => prisma.outbox.findFirstOrThrow({ where: { orderId } });
const failing = () => vi.fn().mockRejectedValue(new Error('SMTP down'));

describe('backoffMs', () => {
  it('doubles and caps at 10 minutes / удваивается и ограничен 10 минутами', () => {
    expect(backoffMs(1)).toBe(10_000);
    expect(backoffMs(2)).toBe(20_000);
    expect(backoffMs(3)).toBe(40_000);
    expect(backoffMs(20)).toBe(600_000);
  });
});

describe('renderOrderConfirmation', () => {
  it('formats money in minor units / форматирует суммы из minor units', () => {
    expect(formatMoney(49900, 'GBP')).toBe('£499.00');
    expect(formatMoney(5, 'EUR')).toBe('€0.05');
  });

  it('includes items, VAT and total, discount only when present / включает позиции, НДС и итог, скидку только если она есть', () => {
    const base = {
      id: 'abcdef12-0000-4000-8000-000000000000', currency: 'GBP',
      items: [{ name: 'Sofa', quantity: 2, lineTotal: 99800 }],
      subtotal: 99800, discount: 0, vatRateBp: 2000, vat: 19960, total: 119760,
    };
    const plain = renderOrderConfirmation({ to: 'a@b.c', order: base });
    expect(plain.text).toContain('2 x Sofa - £998.00');
    expect(plain.text).toContain('VAT (20%): £199.60');
    expect(plain.text).toContain('Total: £1197.60');
    expect(plain.text).not.toContain('Discount');

    const withDiscount = renderOrderConfirmation({ to: 'a@b.c', order: { ...base, discount: 500 } });
    expect(withDiscount.text).toContain('Discount: -£5.00');
  });
});

describe('processOutbox', () => {
  it('sends the email and marks the row as sent / отправляет письмо и помечает sent', async () => {
    const orderId = await createPaid();
    const send = vi.fn().mockResolvedValue(undefined);

    expect(await processOutbox({ send })).toEqual({ sent: 1, failed: 0 });

    const row = await rowOf(orderId);
    expect(row).toMatchObject({ status: 'sent', attempts: 1, lockedUntil: null });
    expect(row.sentAt).not.toBeNull();

    const message = send.mock.calls[0][0] as EmailMessage;
    expect(message.to).toBe('alice@example.com');
    expect(message.idempotencyKey).toBe(`outbox-${row.id}`);
    expect(message.text).toContain('Gift card');
  });

  it('failed delivery does not touch the order / сбой доставки не затрагивает заказ', async () => {
    const orderId = await createPaid();
    await processOutbox({ send: failing() });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order).toMatchObject({ paymentStatus: 'paid', status: 'confirmed' });
  });

  it('failure schedules a retry with backoff / сбой планирует повтор с задержкой', async () => {
    const orderId = await createPaid();
    const before = Date.now();
    expect(await processOutbox({ send: failing() })).toEqual({ sent: 0, failed: 1 });

    const row = await rowOf(orderId);
    expect(row).toMatchObject({ status: 'pending', attempts: 1, lockedUntil: null, lastError: 'SMTP down' });
    expect(row.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 9_000);
  });

  it('does not retry before nextAttemptAt / не повторяет до наступления nextAttemptAt', async () => {
    await createPaid();
    await processOutbox({ send: failing() });

    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processOutbox({ send })).toEqual({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('retries when due and then succeeds / повторяет в срок и успешно доставляет', async () => {
    const orderId = await createPaid();
    await processOutbox({ send: failing() });
    await prisma.outbox.updateMany({ data: { nextAttemptAt: new Date(Date.now() - 1000) } });

    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processOutbox({ send })).toEqual({ sent: 1, failed: 0 });
    expect(await rowOf(orderId)).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('becomes dead after max attempts and is never picked again / становится dead после лимита и больше не берётся', async () => {
    const orderId = await createPaid();
    await prisma.outbox.updateMany({ data: { attempts: 2 } });

    await processOutbox({ send: failing(), maxAttempts: 3 });
    expect(await rowOf(orderId)).toMatchObject({ status: 'dead', attempts: 3 });

    await prisma.outbox.updateMany({ data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    const send = vi.fn();
    expect(await processOutbox({ send, maxAttempts: 3 })).toEqual({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('skips rows locked by another worker / пропускает строки, занятые другим воркером', async () => {
    await createPaid();
    await prisma.outbox.updateMany({ data: { lockedUntil: new Date(Date.now() + 60_000) } });

    const send = vi.fn();
    expect(await processOutbox({ send })).toEqual({ sent: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('picks up rows with an expired lock (crashed worker) / подбирает строки с истёкшей блокировкой (упавший воркер)', async () => {
    const orderId = await createPaid();
    await prisma.outbox.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });

    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processOutbox({ send })).toEqual({ sent: 1, failed: 0 });
    expect((await rowOf(orderId)).status).toBe('sent');
  });

  it('three workers send each email exactly once / три воркера отправляют каждое письмо ровно один раз', async () => {
    for (let i = 0; i < 6; i++) await createPaid();

    const keys: string[] = [];
    const send = async (m: EmailMessage) => {
      keys.push(m.idempotencyKey);
    };

    const results = await Promise.all([
      processOutbox({ send, batchSize: 2 }),
      processOutbox({ send, batchSize: 2 }),
      processOutbox({ send, batchSize: 2 }),
    ]);

    expect(results.reduce((sum, r) => sum + r.sent, 0)).toBe(6);
    expect(new Set(keys).size).toBe(6);
    expect(keys).toHaveLength(6);
  });
});