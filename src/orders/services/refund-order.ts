import { prisma } from '@/db/prisma.js';
import { orderInclude, toOrderDto } from '@/orders/orders.dto.js';
import { HttpError } from '@/shared/errors.js';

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