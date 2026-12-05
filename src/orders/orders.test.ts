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