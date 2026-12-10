import { buildApp } from '@/app.js';
import { prisma } from '@/db/prisma.js';
import { resetDb } from '@/test-helpers.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { expireOrders } from './expire-orders.js';

const app = buildApp();

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const create = async (email: string, productId = 'prod_sofa', quantity = 1) => {
  const res = await app.inject({
    method: 'POST',
    url: '/orders',
    payload: { email, items: [{ productId, quantity }] },
  });
  return res.json() as { id: string };
};

const makeOverdue = (id: string) =>
  prisma.order.update(
    { where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });

const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow(
  { where: { id } })).inStock;
const abandonedOf = async (id: string) =>
  (await prisma.customer.findUniqueOrThrow(
    { where: { id } })).abandonedOrdersCount;

describe('expireOrders', () => {
  it('overdue order: statuses, warehouse and counter', async () => {
    const order = await create('alice@example.com');
    expect(await stockOf('prod_sofa')).toBe(4);
    await makeOverdue(order.id);

    expect(await expireOrders()).toBe(1);

    const saved = await prisma.order.findUniqueOrThrow(
      { where: { id: order.id } });
    expect(saved)
      .toMatchObject({ paymentStatus: 'expired', status: 'cancelled' });
    expect(await stockOf('prod_sofa')).toBe(5);
    expect(await abandonedOf('cus_alice')).toBe(1);
  });

  it('does not touch an order for which the deadline has not yet passed',
    async () => {
      const order = await create('alice@example.com');
      expect(await expireOrders()).toBe(0);
      expect((await prisma.order.findUniqueOrThrow(
        { where: { id: order.id } })).paymentStatus).toBe('pending');
      expect(await stockOf('prod_sofa')).toBe(4);
    });

  it('does not touch a paid order, even if the deadline has technically passed',
    async () => {
      const order = await create('alice@example.com');
      await app.inject({
        method: 'POST', url: `/orders/${ order.id }/payments`,
        payload: { email: 'alice@example.com', outcome: 'success' },
      });
      await makeOverdue(order.id);

      expect(await expireOrders()).toBe(0);
      expect((await prisma.order.findUniqueOrThrow(
        { where: { id: order.id } })).paymentStatus).toBe('paid');
      expect(await abandonedOf('cus_alice')).toBe(0);
    });

  it('restarting does nothing', async () => {
    const order = await create('alice@example.com');
    await makeOverdue(order.id);
    await expireOrders();

    expect(await expireOrders()).toBe(0);
    expect(await abandonedOf('cus_alice')).toBe(1);
    expect(await stockOf('prod_sofa')).toBe(5);
  });

  it('pre-order: the remaining quantity reverts to its original value',
    async () => {
      const order = await create('alice@example.com', 'prod_lamp', 2);
      expect(await stockOf('prod_lamp')).toBe(-2);
      await makeOverdue(order.id);

      await expireOrders();
      expect(await stockOf('prod_lamp')).toBe(0);
    });

  it('An expired order cannot be paid for.', async () => {
    const order = await create('alice@example.com');
    await makeOverdue(order.id);
    await expireOrders();

    const res = await app.inject({
      method: 'POST', url: `/orders/${ order.id }/payments`,
      payload: { email: 'alice@example.com', outcome: 'success' },
    });
    expect(res.statusCode).toBe(409);
    expect((await prisma.customer.findUniqueOrThrow(
      { where: { id: 'cus_alice' } })).completedOrdersCount).toBe(0);
  });

  it('two workers simultaneously: each order expires exactly once',
    async () => {
      const orders = [];
      for (let i = 0; i < 4; i++) orders.push(
        await create('alice@example.com'));
      expect(await stockOf('prod_sofa')).toBe(1);
      for (const o of orders) await makeOverdue(o.id);

      const [a, b] = await Promise.all([expireOrders(), expireOrders()]);

      expect(a + b).toBe(4);
      expect(await abandonedOf('cus_alice')).toBe(4);
      expect(await stockOf('prod_sofa')).toBe(5);
    });

  it('A failure in the middle of processing rolls everything back.',
    async () => {
      const order = await create('alice@example.com');
      await makeOverdue(order.id);

      await prisma.$executeRawUnsafe(
        'ALTER TABLE "Customer" ADD CONSTRAINT test_no_abandoned CHECK ("abandonedOrdersCount" = 0)',
      );
      try {
        await expect(expireOrders()).rejects.toThrow();
      } finally {
        await prisma.$executeRawUnsafe(
          'ALTER TABLE "Customer" DROP CONSTRAINT test_no_abandoned');
      }

      expect((await prisma.order.findUniqueOrThrow(
        { where: { id: order.id } })).paymentStatus).toBe('pending');
      expect(await stockOf('prod_sofa')).toBe(4);
    });

  it('three workers and ten orders: each expires exactly once', async () => {
    const orders = [];
    for (let i = 0; i < 10; i++) orders.push(
      await create('alice@example.com', 'prod_giftcard'));
    expect(await stockOf('prod_giftcard')).toBe(90);
    for (const o of orders) await makeOverdue(o.id);

    const results = await Promise.all(
      [expireOrders(), expireOrders(), expireOrders()]);

    expect(results.reduce((sum, n) => sum + n, 0)).toBe(10);
    expect(await abandonedOf('cus_alice')).toBe(10);
    expect(await stockOf('prod_giftcard')).toBe(100);
  });
});