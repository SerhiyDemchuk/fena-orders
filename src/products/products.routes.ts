import { prisma } from '@/db/prisma.js';
import type { FastifyInstance } from 'fastify';

export async function productsRoutes(app: FastifyInstance) {
  app.get('/products', async () => {
    const products = await prisma.product.findMany({ orderBy: { id: 'asc' } });

    return products.map((p) => ({
      id: p.id,
      name: p.name,
      shortDescription: p.shortDescription,
      inStock: p.inStock,
      allowSellingWhenOutOfStock: p.allowSellingWhenOutOfStock,
      category: p.category,
      priceList: {
        ...(p.priceGbpMinor !== null && { gbpMinor: p.priceGbpMinor }),
        ...(p.priceEurMinor !== null && { eurMinor: p.priceEurMinor }),
      },
    }));
  });
}