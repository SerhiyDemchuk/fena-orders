import type {
  AppliedCoupon,
  Category,
  Currency,
  PricedLine,
} from '@/orders/domain/pricing.js';
import { HttpError } from '@/shared/errors.js';

export type ProductForOrder = {
  id: string;
  name: string;
  category: Category | null;
  priceGbpMinor: number | null;
  priceEurMinor: number | null;
};

export type OrderLine = PricedLine & { productId: string; name: string };

export type CouponRow = {
  code: string;
  expired: boolean;
  discountPercentage: number;
  category: Category | null;
};

function priceFor(product: ProductForOrder, currency: Currency): number | null {
  return currency === 'GBP' ? product.priceGbpMinor : product.priceEurMinor;
}

export function buildLines(
  items: { productId: string; quantity: number }[],
  products: Map<string, ProductForOrder>,
  currency: Currency,
): OrderLine[] {
  return items.map((item) => {
    const product = products.get(item.productId);
    if (!product) {
      throw new HttpError(422, `Product not found: ${item.productId}`);
    }

    const unitPrice = priceFor(product, currency);
    if (unitPrice === null) {
      throw new HttpError(422, `Product ${product.id} has no price in ${currency}`);
    }

    return {
      productId: product.id,
      name: product.name,
      unitPrice,
      quantity: item.quantity,
      category: product.category,
    };
  });
}

export function validateCoupon(
  coupon: CouponRow | undefined,
  lines: PricedLine[],
): AppliedCoupon {
  if (!coupon) {
    throw new HttpError(422, 'Coupon not found');
  }
  if (coupon.discountPercentage < 0 || coupon.discountPercentage > 100) {
    throw new Error(`Corrupt coupon data: ${coupon.code}`);
  }
  if (coupon.expired) {
    throw new HttpError(422, 'Coupon has expired');
  }
  if (coupon.category !== null && !lines.some((l) => l.category === coupon.category)) {
    throw new HttpError(422, `Coupon applies only to ${coupon.category}`);
  }
  return { discountPercentage: coupon.discountPercentage, category: coupon.category };
}