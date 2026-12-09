import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { buildApp } from '../app.js';
import { prisma } from '../prisma.js';
import { resetDb } from '../test-helpers.js';

const app = buildApp();

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const post = (payload: unknown) => app.inject({ method: 'POST', url: '/orders', payload: payload as object });
const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).inStock;

describe('POST /orders: calculation', () => {
  it('creates a GB order without a coupon and reduces stock levels', async () => {
    const res = await post({ email: 'alice@example.com', items: [{ productId: 'prod_sofa', quantity: 2 }] });
    expect(res.statusCode).toBe(201);

    const o = res.json();
    expect(o).toMatchObject({
      status: 'pending', paymentStatus: 'pending', currency: 'GBP', deliveryCountry: 'GB',
      subtotal: 99800, discount: 0, vat: 19960, total: 119760,
    });
    expect(o.items).toEqual([
      { productId: 'prod_sofa', name: 'Sofa', unitPrice: 49900, quantity: 2, lineTotal: 99800 },
    ]);
    expect(await stockOf('prod_sofa')).toBe(3);
  });

  it('the order expires in 10 minutes', async () => {
    const res = await post({ email: 'alice@example.com', items: [{ productId: 'prod_sofa', quantity: 1 }] });
    const o = res.json();
    const diff = new Date(o.expiresAt).getTime() - new Date(o.createdAt).getTime();
    expect(Math.abs(diff - 10 * 60 * 1000)).toBeLessThan(2000);
  });

  it('The category coupon applies to furniture.', async () => {
    const res = await post({
      email: 'alice@example.com',
      couponCode: 'furn15',
      items: [{ productId: 'prod_sofa', quantity: 1 }, { productId: 'prod_headphones', quantity: 1 }],
    });
    expect(res.json()).toMatchObject({ subtotal: 57899, discount: 7485, vat: 10083, total: 60497 });
  });

  it('IE and EUR: 23% rate', async () => {
    const res = await post({ email: 'bob@example.com', items: [{ productId: 'prod_headphones', quantity: 1 }] });
    expect(res.json()).toMatchObject({ currency: 'EUR', deliveryCountry: 'IE', vat: 2070, total: 11069 });
  });
});

describe('POST /orders: rejections', () => {
  it('404 for unknown client', async () => {
    const res = await post({ email: 'nobody@example.com', items: [{ productId: 'prod_sofa', quantity: 1 }] });
    expect(res.statusCode).toBe(404);
  });

  it('400 for a quantity of 0', async () => {
    const res = await post({ email: 'alice@example.com', items: [{ productId: 'prod_sofa', quantity: 0 }] });
    expect(res.statusCode).toBe(400);
  });

  it('422 for an item with no price in the customer\'s currency, the warehouse remains unaffected.', async () => {
    const res = await post({ email: 'bob@example.com', items: [{ productId: 'prod_giftcard', quantity: 1 }] });
    expect(res.statusCode).toBe(422);
    expect(await stockOf('prod_giftcard')).toBe(100);
    expect(await prisma.order.count()).toBe(0);
  });

  it('422 for an expired coupon', async () => {
    const res = await post({
      email: 'alice@example.com', couponCode: 'OLD20', items: [{ productId: 'prod_sofa', quantity: 1 }],
    });
    expect(res.statusCode).toBe(422);
    expect(await stockOf('prod_sofa')).toBe(5);
  });

  it('422, if coupon belongs to another client', async () => {
    // Only Alice has FURN15
    const res = await post({
      email: 'bob@example.com',
      couponCode: 'FURN15',
      items: [{ productId: 'prod_sofa', quantity: 1 }],
    });
    expect(res.statusCode).toBe(422);
    expect(await stockOf('prod_sofa')).toBe(5);
    expect(await prisma.order.count()).toBe(0);
  });

  it('An alien coupon and a non-existent one are indistinguishable.', async () => {
    const items = [{ productId: 'prod_sofa', quantity: 1 }];
    const foreign = await post({ email: 'bob@example.com', couponCode: 'FURN15', items });
    const unknown = await post({ email: 'bob@example.com', couponCode: 'NOSUCH', items });

    expect(foreign.statusCode).toBe(unknown.statusCode);
    expect(foreign.json()).toEqual(unknown.json());
  });
});

describe('POST /orders: warehouse', () => {
  it('409 if the product is unavailable and its sale is prohibited', async () => {
    const res = await post({ email: 'alice@example.com', items: [{ productId: 'prod_monitor', quantity: 1 }] });
    expect(res.statusCode).toBe(409);
  });

  it('pre-orders allowed: stock balance goes into the negative', async () => {
    const res = await post({ email: 'alice@example.com', items: [{ productId: 'prod_lamp', quantity: 2 }] });
    expect(res.statusCode).toBe(201);
    expect(await stockOf('prod_lamp')).toBe(-2);
  });

  it('rollback: if the second position fails, the first one is restored', async () => {
    // prod_desk is reserved first (sorted by ID), then prod_monitor is reserved, and it fails.
    const res = await post({
      email: 'alice@example.com',
      items: [{ productId: 'prod_desk', quantity: 1 }, { productId: 'prod_monitor', quantity: 1 }],
    });
    expect(res.statusCode).toBe(409);
    expect(await stockOf('prod_desk')).toBe(1);
    expect(await prisma.order.count()).toBe(0);
  });

  it('two simultaneous orders for the last remaining item: exactly one goes through', async () => {
    const [a, b] = await Promise.all([
      post({ email: 'alice@example.com', items: [{ productId: 'prod_desk', quantity: 1 }] }),
      post({ email: 'bob@example.com', items: [{ productId: 'prod_desk', quantity: 1 }] }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect(await stockOf('prod_desk')).toBe(0);
  });
});

const get = (url: string, query?: Record<string, string>) =>
  app.inject({ method: 'GET', url, query });

const createFor = async (email: string, productId = 'prod_sofa') => {
  const res = await post({ email, items: [{ productId, quantity: 1 }] });
  return res.json() as { id: string };
};

describe('GET /orders', () => {
  it('returns only this customer\'s orders', async () => {
    const a = await createFor('alice@example.com');
    await createFor('bob@example.com', 'prod_headphones');

    const res = await get('/orders', { email: 'alice@example.com' });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((o: { id: string }) => o.id)).toEqual([a.id]);
  });

  it('sorts from newest to oldest', async () => {
    const first = await createFor('alice@example.com');
    const second = await createFor('alice@example.com');

    await prisma.order.update({ where: { id: first.id }, data: { createdAt: new Date('2026-01-01T10:00:00Z') } });
    await prisma.order.update({ where: { id: second.id }, data: { createdAt: new Date('2026-01-01T11:00:00Z') } });

    const res = await get('/orders', { email: 'alice@example.com' });
    expect(res.json().map((o: { id: string }) => o.id)).toEqual([second.id, first.id]);
  });

  it('set limit', async () => {
    await createFor('alice@example.com');
    await createFor('alice@example.com');
    const res = await get('/orders', { email: 'alice@example.com', limit: '1' });
    expect(res.json()).toHaveLength(1);
  });

  it('an empty list for a client with no orders', async () => {
    const res = await get('/orders', { email: 'carol@example.com' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('404 for the unknown client', async () => {
    const res = await get('/orders', { email: 'nobody@example.com' });
    expect(res.statusCode).toBe(404);
  });

  it.each([{}, { email: 'not-an-email' }, { email: 'alice@example.com', limit: '0' }, { email: 'alice@example.com', limit: '101' }])(
    '400 for incorrect params',
    async (query) => {
      const res = await get('/orders', query as Record<string, string>);
      expect(res.statusCode).toBe(400);
    },
  );
});

describe('GET /orders/:id', () => {
  it('returns an order with line items and amounts', async () => {
    const created = await createFor('alice@example.com');
    const res = await get(`/orders/${created.id}`, { email: 'alice@example.com' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: created.id, paymentStatus: 'pending', total: 59880 });
    expect(res.json().items).toHaveLength(1);
  });

  it('same order is found even when the email address is in a different case.', async () => {
    const created = await createFor('alice@example.com');
    const res = await get(`/orders/${created.id}`, { email: 'ALICE@example.com' });
    expect(res.statusCode).toBe(200);
  });

  it('404 An order that isn\'t yours and an order that doesn\'t exist are indistinguishable.', async () => {
    const created = await createFor('alice@example.com');
    const foreign = await get(`/orders/${created.id}`, { email: 'bob@example.com' });
    const missing = await get('/orders/00000000-0000-4000-8000-000000000000', { email: 'bob@example.com' });

    expect(foreign.statusCode).toBe(404);
    expect(foreign.statusCode).toBe(missing.statusCode);
    expect(foreign.json()).toEqual(missing.json());
  });

  it('400 for id, which is not UUID', async () => {
    const res = await get('/orders/abc', { email: 'alice@example.com' });
    expect(res.statusCode).toBe(400);
  });

  it('400 without email', async () => {
    const created = await createFor('alice@example.com');
    const res = await get(`/orders/${created.id}`);
    expect(res.statusCode).toBe(400);
  });
});


const pay = (id: string, email: string, outcome: string) =>
  app.inject({ method: 'POST', url: `/orders/${id}/payments`, payload: { email, outcome } });

const paymentStatusOf = async (id: string) =>
  (await prisma.order.findUniqueOrThrow({ where: { id } })).paymentStatus;

const completedCountOf = async (customerId: string) =>
  (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).completedOrdersCount;

describe('POST /orders/:id/payments', () => {
  it('a successful payment updates the client\'s statuses and counter', async () => {
    const order = await createFor('alice@example.com');
    const res = await pay(order.id, 'alice@example.com', 'success');

    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(res.json().order).toMatchObject({ status: 'confirmed', paymentStatus: 'paid' });
    expect(res.json().order.paidAt).not.toBeNull();
    expect(await completedCountOf('cus_alice')).toBe(1);
  });

  it('an unsuccessful attempt does not change the order, but it is recorded.', async () => {
    const order = await createFor('alice@example.com');
    const res = await pay(order.id, 'alice@example.com', 'failure');

    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
    expect(await paymentStatusOf(order.id)).toBe('pending');
    expect(await completedCountOf('cus_alice')).toBe(0);
    expect(await prisma.paymentAttempt.count({ where: { orderId: order.id, success: false } })).toBe(1);
  });

  it('after a failure, you can make a successful payment.', async () => {
    const order = await createFor('alice@example.com');
    await pay(order.id, 'alice@example.com', 'failure');
    const res = await pay(order.id, 'alice@example.com', 'success');
    expect(res.json().success).toBe(true);
    expect(await prisma.paymentAttempt.count({ where: { orderId: order.id } })).toBe(2);
  });

  it('409 for a repeat payment, the counter increments once', async () => {
    const order = await createFor('alice@example.com');
    await pay(order.id, 'alice@example.com', 'success');
    const second = await pay(order.id, 'alice@example.com', 'success');

    expect(second.statusCode).toBe(409);
    expect(await completedCountOf('cus_alice')).toBe(1);
  });

  it('two simultaneous payments: exactly one goes through', async () => {
    const order = await createFor('alice@example.com');
    const [a, b] = await Promise.all([
      pay(order.id, 'alice@example.com', 'success'),
      pay(order.id, 'alice@example.com', 'success'),
    ]);

    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await completedCountOf('cus_alice')).toBe(1);
    expect(await prisma.paymentAttempt.count({ where: { orderId: order.id, success: true } })).toBe(1);
  });

  it('409, if the deadline has passed but the worker hasn\'t finished the job yet', async () => {
    const order = await createFor('alice@example.com');
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await pay(order.id, 'alice@example.com', 'success');
    expect(res.statusCode).toBe(409);
    expect(await paymentStatusOf(order.id)).toBe('pending');
    expect(await completedCountOf('cus_alice')).toBe(0);
  });

  it('409 for an order in \'expired\' status', async () => {
    const order = await createFor('alice@example.com');
    await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'expired', status: 'cancelled' } });

    const res = await pay(order.id, 'alice@example.com', 'success');
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('expired');
  });

  it('404 for someone else\'s order; the order has not changed', async () => {
    const order = await createFor('alice@example.com');
    const res = await pay(order.id, 'bob@example.com', 'success');

    expect(res.statusCode).toBe(404);
    expect(await paymentStatusOf(order.id)).toBe('pending');
  });

  it.each([{ outcome: 'maybe' }, { outcome: 'success', extra: 1 }, {}])('400 onto an inappropriate body %j', async (body) => {
    const order = await createFor('alice@example.com');
    const res = await app.inject({
      method: 'POST',
      url: `/orders/${order.id}/payments`,
      payload: { email: 'alice@example.com', ...body },
    });
    expect(res.statusCode).toBe(400);
  });

  it('five simultaneous payments: exactly one goes through', async () => {
    const order = await createFor('alice@example.com');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => pay(order.id, 'alice@example.com', 'success')),
    );

    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(4);
    expect(await completedCountOf('cus_alice')).toBe(1);
  });
});


const refund = (id: string, email: string) =>
  app.inject({ method: 'POST', url: `/orders/${id}/refund`, payload: { email } });

const createPaid = async (email = 'alice@example.com', productId = 'prod_sofa') => {
  const order = await createFor(email, productId);
  await pay(order.id, email, 'success');
  return order;
};

describe('POST /orders/:id/refund', () => {
  it('A full refund changes the statuses and creates a record for the entire amount.', async () => {
    const order = await createPaid();
    const res = await refund(order.id, 'alice@example.com');

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'refunded', paymentStatus: 'refunded' });
    expect(res.json().refundedAt).not.toBeNull();

    const record = await prisma.refund.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(record.amount).toBe(res.json().total);
  });

  it('The client counter and the warehouse remain unchanged.', async () => {
    const order = await createPaid();
    const stockBefore = await stockOf('prod_sofa');
    await refund(order.id, 'alice@example.com');

    expect(await completedCountOf('cus_alice')).toBe(1);
    expect(await stockOf('prod_sofa')).toBe(stockBefore);
  });

  it('409 for an unpaid order', async () => {
    const order = await createFor('alice@example.com');
    const res = await refund(order.id, 'alice@example.com');
    expect(res.statusCode).toBe(409);
    expect(await prisma.refund.count()).toBe(0);
  });

  it('409 for an expired order', async () => {
    const order = await createFor('alice@example.com');
    await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: 'expired', status: 'cancelled' } });
    const res = await refund(order.id, 'alice@example.com');
    expect(res.statusCode).toBe(409);
  });

  it('409 for a repeat return, one entry', async () => {
    const order = await createPaid();
    await refund(order.id, 'alice@example.com');
    const second = await refund(order.id, 'alice@example.com');

    expect(second.statusCode).toBe(409);
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('Five simultaneous returns: exactly one goes through', async () => {
    const order = await createPaid();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => refund(order.id, 'alice@example.com')),
    );

    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(4);
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('A returned order cannot be paid for again.', async () => {
    const order = await createPaid();
    await refund(order.id, 'alice@example.com');
    const res = await pay(order.id, 'alice@example.com', 'success');
    expect(res.statusCode).toBe(409);
    expect(await completedCountOf('cus_alice')).toBe(1);
  });

  it('404 for someone else\'s order, the order remains paid for', async () => {
    const order = await createPaid();
    const res = await refund(order.id, 'bob@example.com');
    expect(res.statusCode).toBe(404);
    expect(await paymentStatusOf(order.id)).toBe('paid');
  });

  it('A failure during the creation of a return record rolls back the status change.', async () => {
    const order = await createPaid();
    // we simulate an "already existing" return: inserting a second one would violate the UNIQUE constraint
    await prisma.refund.create({ data: { orderId: order.id, amount: 1 } });

    const res = await refund(order.id, 'alice@example.com');
    expect(res.statusCode).toBe(500);
    expect(await paymentStatusOf(order.id)).toBe('paid');
  });

  it.each([{}, { email: 'not-an-email' }, { email: 'alice@example.com', amount: 1 }])(
    '400 onto an inappropriate body %j',
    async (body) => {
      const order = await createPaid();
      const res = await app.inject({ method: 'POST', url: `/orders/${order.id}/refund`, payload: body });
      expect(res.statusCode).toBe(400);
    },
  );
});


describe('outbox during payment', () => {
  it('a successful payment creates a record for an email', async () => {
    const order = await createFor('alice@example.com');
    await pay(order.id, 'alice@example.com', 'success');

    const rows = await prisma.outbox.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'order_confirmation', status: 'pending', attempts: 0 });

    const payload = rows[0].payload as { to: string; order: { id: string; total: number; paymentStatus: string } };
    expect(payload.to).toBe('alice@example.com');
    expect(payload.order).toMatchObject({ id: order.id, total: 59880, paymentStatus: 'paid' });
  });

  it('a failed payment does not generate a letter.', async () => {
    const order = await createFor('alice@example.com');
    await pay(order.id, 'alice@example.com', 'failure');
    expect(await prisma.outbox.count()).toBe(0);
  });

  it('a repeat payment does not generate a second email', async () => {
    const order = await createFor('alice@example.com');
    await pay(order.id, 'alice@example.com', 'success');
    await pay(order.id, 'alice@example.com', 'success');
    expect(await prisma.outbox.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('five simultaneous payments: letter one', async () => {
    const order = await createFor('alice@example.com');
    await Promise.all(Array.from({ length: 5 }, () => pay(order.id, 'alice@example.com', 'success')));
    expect(await prisma.outbox.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('an error during email recording triggers a payment reversal.', async () => {
    const order = await createFor('alice@example.com');
    // an existing record will violate a UNIQUE constraint during an insertion within a transaction
    await prisma.outbox.create({ data: { type: 'order_confirmation', orderId: order.id, payload: {} } });

    const res = await pay(order.id, 'alice@example.com', 'success');

    expect(res.statusCode).toBe(500);
    expect(await paymentStatusOf(order.id)).toBe('pending');
    expect(await completedCountOf('cus_alice')).toBe(0);
  });
});