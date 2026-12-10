import type { PrismaClient } from '../../generated/prisma/client.js';

const customers = [
  { id: 'cus_alice', name: 'Alice Smith', email: 'alice@example.com', deliveryCountry: 'GB', orderCurrency: 'GBP' },
  { id: 'cus_bob', name: 'Bob Murphy', email: 'bob@example.com', deliveryCountry: 'IE', orderCurrency: 'EUR' },
  { id: 'cus_carol', name: 'Carol Jones', email: 'carol@example.com', deliveryCountry: 'GB', orderCurrency: 'EUR' },
] as const;

const coupons = [
  { customerId: 'cus_alice', code: 'SAVE10', expired: false, discountPercentage: 10, category: null },
  { customerId: 'cus_alice', code: 'FURN15', expired: false, discountPercentage: 15, category: 'furniture' },
  { customerId: 'cus_alice', code: 'OLD20', expired: true, discountPercentage: 20, category: null },
  { customerId: 'cus_bob', code: 'SAVE10', expired: false, discountPercentage: 10, category: null },
] as const;

const products = [
  { id: 'prod_sofa', name: 'Sofa', shortDescription: 'Three-seat sofa', inStock: 5, allowSellingWhenOutOfStock: false, category: 'furniture', priceGbpMinor: 49900, priceEurMinor: 57900 },
  { id: 'prod_desk', name: 'Desk', shortDescription: 'Oak desk, last unit', inStock: 1, allowSellingWhenOutOfStock: false, category: 'furniture', priceGbpMinor: 19900, priceEurMinor: 22900 },
  { id: 'prod_headphones', name: 'Headphones', shortDescription: 'Wireless headphones', inStock: 20, allowSellingWhenOutOfStock: false, category: 'electronics', priceGbpMinor: 7999, priceEurMinor: 8999 },
  { id: 'prod_giftcard', name: 'Gift card', shortDescription: 'Digital gift card, GBP only', inStock: 100, allowSellingWhenOutOfStock: false, category: null, priceGbpMinor: 2500, priceEurMinor: null },
  { id: 'prod_lamp', name: 'Lamp', shortDescription: 'Pre-order lamp', inStock: 0, allowSellingWhenOutOfStock: true, category: 'furniture', priceGbpMinor: 4500, priceEurMinor: 5200 },
  { id: 'prod_monitor', name: 'Monitor', shortDescription: 'Out of stock monitor', inStock: 0, allowSellingWhenOutOfStock: false, category: 'electronics', priceGbpMinor: 15900, priceEurMinor: 18500 },
] as const;

export async function seedData(prisma: PrismaClient): Promise<void> {
  for (const c of customers) {
    await prisma.customer.upsert({ where: { id: c.id }, update: c, create: c });
  }
  for (const c of coupons) {
    await prisma.coupon.upsert({
      where: { customerId_code: { customerId: c.customerId, code: c.code } },
      update: c,
      create: c,
    });
  }
  for (const p of products) {
    await prisma.product.upsert({ where: { id: p.id }, update: p, create: p });
  }
}