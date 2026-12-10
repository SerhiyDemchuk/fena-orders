import { prisma } from '../src/db/prisma.js';
import { seedData } from '../src/db/seed-data.js';

try {
  // Seed only an empty database so a restart never resets stock.
  if ((await prisma.customer.count()) > 0) {
    console.log('Database already seeded, skipping');
  } else {
    await seedData(prisma);
    console.log('Seed completed');
  }
} finally {
  await prisma.$disconnect();
}