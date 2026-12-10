import { prisma } from '@/db/prisma.js';
import { orderInclude, toOrderDto } from '@/orders/orders.dto.js';
import type { ListOrdersQuery } from '@/orders/orders.schemas.js';
import { HttpError } from '@/shared/errors.js';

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