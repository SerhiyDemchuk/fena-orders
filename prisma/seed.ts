import { prisma } from '../src/prisma.js';
import { seedData } from '../src/seed-data.js';

try {
  await seedData(prisma);
  console.log('Seed completed');
} finally {
  await prisma.$disconnect();
}