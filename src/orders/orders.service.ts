import { prisma } from '../prisma.js';
import { HttpError } from '../errors.js';
import { toOrderDto } from './orders.dto.js';
import { calculateTotals } from './pricing.js';
import type { CreateOrderInput } from './orders.schemas.js';
import { buildLines, validateCoupon } from './order-rules.js';
import type { ListOrdersQuery } from './orders.schemas.js';

export const ORDER_TTL_MS = 10 * 60 * 1000;

export async function createOrder(input: CreateOrderInput) {
  const customer = await prisma.customer.findUnique({ where: { email: input.email } });
  if (!customer) throw new HttpError(404, 'Customer not found');

  const found = await prisma.product.findMany({
    where: { id: { in: input.items.map((i) => i.productId) } },
  });
  const products = new Map(found.map((p) => [p.id, p]));
  const lines = buildLines(input.items, products, customer.orderCurrency);

  let coupon;
  if (input.couponCode) {
    const row = await prisma.coupon.findUnique({
      where: { customerId_code: { customerId: customer.id, code: input.couponCode } },
    });
    coupon = validateCoupon(row ?? undefined, lines);
  }

  const totals = calculateTotals(lines, customer.deliveryCountry, coupon);

  const order = await prisma.$transaction(async (tx) => {
    // fixed locking order: two orders do not wait for each other in a circular fashion
    const ordered = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));

    for (const line of ordered) {
      const { count } = await tx.product.updateMany({
        where: {
          id: line.productId,
          OR: [{ inStock: { gte: line.quantity } }, { allowSellingWhenOutOfStock: true }],
        },
        data: { inStock: { decrement: line.quantity } },
      });
      if (count === 0) {
        throw new HttpError(409, `Not enough stock for ${line.name}`);
      }
    }

    return tx.order.create({
      data: {
        customerId: customer.id,
        currency: customer.orderCurrency,
        deliveryCountry: customer.deliveryCountry,
        couponCode: input.couponCode ?? null,
        ...totals,
        expiresAt: new Date(Date.now() + ORDER_TTL_MS),
        items: {
          create: lines.map((l) => ({
            productId: l.productId,
            name: l.name,
            unitPrice: l.unitPrice,
            quantity: l.quantity,
            category: l.category,
          })),
        },
      },
      include: { items: true },
    });
  });

  return toOrderDto(order);
}

export async function listOrders(
  email: string,
  { limit, paymentStatus }: Omit<ListOrdersQuery, 'email'>,
) {
  const customer = await prisma.customer.findUnique({ where: { email } });
  if (!customer) throw new HttpError(404, 'Customer not found');

  const orders = await prisma.order.findMany({
    // undefined means "no condition", so no filter when paymentStatus is absent
    // undefined означает «без условия», поэтому без paymentStatus фильтра нет
    where: { customerId: customer.id, paymentStatus },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
    include: orderInclude,
  });
  return orders.map(toOrderDto);
}

export async function getOrder(email: string, id: string) {
  const order = await prisma.order.findFirst({
    where: { id, customer: { email } },
    include: orderInclude,
  });
  if (!order) throw new HttpError(404, 'Order not found');
  return toOrderDto(order);
}

const orderInclude = { items: { orderBy: { id: 'asc' } } } as const;

function assertPayable(order: { paymentStatus: string; expiresAt: Date }) {
  if (order.paymentStatus === 'pending' && order.expiresAt > new Date()) return;

  // Overdue 'pending' item: the worker hasn't yet managed to transition it to 'expired'
  const reason = order.paymentStatus === 'pending' ? 'expired' : order.paymentStatus;
  throw new HttpError(409, `Order cannot be paid: payment status is ${reason}`);
}

export async function payOrder(email: string, id: string, outcome: 'success' | 'failure') {
  const order = await prisma.order.findFirst({
    where: { id, customer: { email } },
    include: orderInclude,
  });
  if (!order) throw new HttpError(404, 'Order not found');

  assertPayable(order);

  if (outcome === 'failure') {
    await prisma.paymentAttempt.create({ data: { orderId: id, success: false } });
    return { success: false, order: toOrderDto(order) };
  }

  const paid = await prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id, paymentStatus: 'pending', expiresAt: { gt: new Date() } },
      data: { paymentStatus: 'paid', status: 'confirmed', paidAt: new Date() },
    });
    if (count === 0) return null;

    await tx.customer.update({
      where: { id: order.customerId },
      data: { completedOrdersCount: { increment: 1 } },
    });
    await tx.paymentAttempt.create({ data: { orderId: id, success: true } });

    const fresh = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });

    await tx.outbox.create({
      data: {
        type: 'order_confirmation',
        orderId: id,
        // JSON.parse(JSON.stringify(...)) transforms Date to string: Prisma waits for empty JSON
        payload: JSON.parse(JSON.stringify({ to: email, order: toOrderDto(fresh) })),
      },
    });

    return fresh;
  });

  if (!paid) {
    // We’ve been beaten to it: let’s re-read and share the actual reason.
    const fresh = await prisma.order.findUniqueOrThrow({ where: { id } });
    assertPayable(fresh);
    throw new HttpError(409, 'Order state changed, please retry');
  }

  return { success: true, order: toOrderDto(paid) };
}

export async function refundOrder(email: string, id: string) {
  const order = await prisma.order.findFirst({
    where: { id, customer: { email } },
  });
  if (!order) throw new HttpError(404, 'Order not found');

  if (order.paymentStatus !== 'paid') {
    throw new HttpError(409, `Order cannot be refunded: payment status is ${order.paymentStatus}`);
  }

  const refunded = await prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id, paymentStatus: 'paid' },
      data: { paymentStatus: 'refunded', status: 'refunded', refundedAt: new Date() },
    });
    if (count === 0) return null;

    await tx.refund.create({ data: { orderId: id, amount: order.total } });

    return tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
  });

  if (!refunded) {
    throw new HttpError(409, 'Order state changed, please retry');
  }
  return toOrderDto(refunded);
}