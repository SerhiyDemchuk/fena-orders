import { prisma } from '@/db/prisma.js';
import { buildLines, validateCoupon } from '@/orders/domain/order-rules.js';
import { calculateTotals } from '@/orders/domain/pricing.js';
import { toOrderDto } from '@/orders/orders.dto.js';
import type { CreateOrderInput } from '@/orders/orders.schemas.js';
import { HttpError } from '@/shared/errors.js';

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