import { prisma } from '@/db/prisma.js';
import { orderInclude, toOrderDto } from '@/orders/orders.dto.js';
import { HttpError } from '@/shared/errors.js';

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