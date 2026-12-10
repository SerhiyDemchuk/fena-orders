import { prisma } from '@/db/prisma.js';
import { seedData } from '@/db/seed-data.js';

export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes('_test')) {
    throw new Error('resetDb is allowed only on a test database');
  }
  await prisma.$executeRawUnsafe(
    'TRUNCATE "OrderItem", "PaymentAttempt", "Refund", "Order", "Coupon", "Product", "Customer", "Outbox" RESTART IDENTITY CASCADE',
  );
  await seedData(prisma);
}