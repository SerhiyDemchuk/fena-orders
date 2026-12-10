import {
  buildLines,
  type ProductForOrder,
  validateCoupon,
} from '@/orders/domain/order-rules.js';
import { createOrderSchema } from '@/orders/orders.schemas.js';
import { HttpError } from '@/shared/errors.js';
import { describe, expect, it } from 'vitest';

const sofa: ProductForOrder = {
  id: 'prod_sofa', name: 'Sofa', category: 'furniture', priceGbpMinor: 49900, priceEurMinor: 57900,
};
const gift: ProductForOrder = {
  id: 'prod_giftcard', name: 'Gift card', category: null, priceGbpMinor: 2500, priceEurMinor: null,
};
const products = new Map([sofa, gift].map((p) => [p.id, p]));

function statusOf(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    return (err as HttpError).status;
  }
  return undefined;
}

describe('createOrderSchema', () => {
  const base = { email: ' Alice@Example.com ', items: [{ productId: 'prod_sofa', quantity: 1 }] };

  it('normalize email and coupon`s code', () => {
    const r = createOrderSchema.parse({ ...base, couponCode: ' save10 ' });
    expect(r.email).toBe('alice@example.com');
    expect(r.couponCode).toBe('SAVE10');
  });

  it.each([0, -1, 1.5, 101])('decline amount %s', (quantity) => {
    const r = createOrderSchema.safeParse({ ...base, items: [{ productId: 'prod_sofa', quantity }] });
    expect(r.success).toBe(false);
  });

  it('decline an empty order', () => {
    expect(createOrderSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });

  it('decline products` duplications', () => {
    const items = [{ productId: 'prod_sofa', quantity: 1 }, { productId: 'prod_sofa', quantity: 2 }];
    expect(createOrderSchema.safeParse({ ...base, items }).success).toBe(false);
  });

  it('decline extra fields', () => {
    expect(createOrderSchema.safeParse({ ...base, total: 1 }).success).toBe(false);
  });
});

describe('buildLines', () => {
  it('takes price in customer`s currency', () => {
    const gbp = buildLines([{ productId: 'prod_sofa', quantity: 2 }], products, 'GBP');
    const eur = buildLines([{ productId: 'prod_sofa', quantity: 2 }], products, 'EUR');
    expect(gbp[0].unitPrice).toBe(49900);
    expect(eur[0].unitPrice).toBe(57900);
  });

  it('422, if no price in customer`s currency', () => {
    expect(statusOf(() => buildLines([{ productId: 'prod_giftcard', quantity: 1 }], products, 'EUR'))).toBe(422);
  });

  it('422 for an unknown product', () => {
    expect(statusOf(() => buildLines([{ productId: 'nope', quantity: 1 }], products, 'GBP'))).toBe(422);
  });
});

describe('validateCoupon', () => {
  const lines = [{ unitPrice: 100, quantity: 1, category: 'furniture' as const }];
  const ok = { code: 'SAVE10', expired: false, discountPercentage: 10, category: null };

  it('accepts a valid coupon', () => {
    expect(validateCoupon(ok, lines)).toEqual({ discountPercentage: 10, category: null });
  });

  it('422, if coupon doesn`t have client', () => {
    expect(statusOf(() => validateCoupon(undefined, lines))).toBe(422);
  });

  it('422 for an expired coupon', () => {
    expect(statusOf(() => validateCoupon({ ...ok, expired: true }, lines))).toBe(422);
  });

  it('422, if the order does not contain items from the required category', () => {
    const electronics = { ...ok, category: 'electronics' as const };
    expect(statusOf(() => validateCoupon(electronics, lines))).toBe(422);
  });

  it('accepts a coupon for a category, provided the item is available', () => {
    const furniture = { ...ok, category: 'furniture' as const };
    expect(validateCoupon(furniture, lines).category).toBe('furniture');
  });
});