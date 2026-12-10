import { prisma } from '@/db/prisma.js';

async function expireNextOrder(): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // The column stores UTC values without a time zone, so we compare it against now() in UTC.
    const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM "Order"
        WHERE "paymentStatus" = 'pending'
          AND "expiresAt" <= (now() AT TIME ZONE 'UTC')
        ORDER BY "expiresAt" LIMIT 1
      FOR
        UPDATE SKIP LOCKED`;

    const row = rows[0];
    if (!row) return false;

    const order = await tx.order.update({
      where: { id: row.id },
      data: { paymentStatus: 'expired', status: 'cancelled' },
      include: { items: true },
    });

    // the same order as in createOrder: this prevents deadlocks
    const items = [...order.items].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const item of items) {
      await tx.product.update({
        where: { id: item.productId },
        data: { inStock: { increment: item.quantity } },
      });
    }

    await tx.customer.update({
      where: { id: order.customerId },
      data: { abandonedOrdersCount: { increment: 1 } },
    });

    return true;
  });
}

export async function expireOrders(max = 100): Promise<number> {
  let expired = 0;
  while (expired < max && (await expireNextOrder())) expired++;
  return expired;
}