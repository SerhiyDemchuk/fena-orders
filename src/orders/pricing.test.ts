import { calculateTotals, type PricedLine } from '@/orders/domain/pricing.js';
import { describe, expect, it } from 'vitest';

const sofa: PricedLine = { unitPrice: 49900, quantity: 1, category: 'furniture' };
const headphones: PricedLine = { unitPrice: 7999, quantity: 1, category: 'electronics' };

describe('calculateTotals', () => {
  it('GB: 20% VAT with no discount', () => {
    const t = calculateTotals([{ ...sofa, quantity: 2 }], 'GB');
    expect(t).toEqual({ subtotal: 99800, discount: 0, vatRateBp: 2000, vat: 19960, total: 119760 });
  });

  it('IE: 23% VAT, rounded up', () => {
    const t = calculateTotals([{ unitPrice: 8999, quantity: 1, category: 'electronics' }], 'IE');
    expect(t.vat).toBe(2070); // 2069,77
    expect(t.total).toBe(11069);
  });

  it('A non-categorized coupon applies to the entire order.', () => {
    const t = calculateTotals([sofa, headphones], 'GB', { discountPercentage: 10, category: null });
    expect(t.subtotal).toBe(57899);
    expect(t.discount).toBe(5790);
    expect(t.vat).toBe(10422); // tax on the amount after the discount
    expect(t.total).toBe(62531);
  });

  it('The category coupon applies only to eligible items.', () => {
    const t = calculateTotals([sofa, headphones], 'GB', { discountPercentage: 15, category: 'furniture' });
    expect(t.discount).toBe(7485); // 15% off the sofa only
    expect(t.total).toBe(60497);
  });

  it('A coupon for a category that contains no eligible items provides a zero discount.', () => {
    const t = calculateTotals([headphones], 'GB', { discountPercentage: 15, category: 'furniture' });
    expect(t.discount).toBe(0);
  });

  it('half is rounded up', () => {
    const t = calculateTotals([{ unitPrice: 5, quantity: 1, category: null }], 'GB', {
      discountPercentage: 10,
      category: null,
    });
    expect(t.discount).toBe(1); // 0,5 -> 1
  });

  it('The discount is rounded once per order, rather than line by line.', () => {
    const line: PricedLine = { unitPrice: 5, quantity: 1, category: null };
    const t = calculateTotals([line, line], 'GB', { discountPercentage: 10, category: null });
    expect(t.discount).toBe(1);
  });
});

describe('the country sets the rate; the currency is not involved', () => {
  const lines: PricedLine[] = [
    { unitPrice: 57900, quantity: 1, category: 'furniture' },   // sofa, EUR
    { unitPrice: 8999, quantity: 2, category: 'electronics' },  // headphones, EUR
  ];

  it('IE (Bob): VAT 23%', () => {
    const t = calculateTotals(lines, 'IE');
    expect(t).toEqual({ subtotal: 75898, discount: 0, vatRateBp: 2300, vat: 17457, total: 93355 });
  });

  it('GB (Carol, pays in EUR): VAT 20%', () => {
    const t = calculateTotals(lines, 'GB');
    expect(t).toEqual({ subtotal: 75898, discount: 0, vatRateBp: 2000, vat: 15180, total: 91078 });
  });
});

describe('edge cases', () => {
  it('100% coupon gives a zero total, never negative', () => {
    const t = calculateTotals([sofa], 'GB', { discountPercentage: 100, category: null });
    expect(t).toEqual({ subtotal: 49900, discount: 49900, vatRateBp: 2000, vat: 0, total: 0 });
  });

  it('category coupon never discounts more than eligible lines', () => {
    const t = calculateTotals([sofa, headphones], 'GB', { discountPercentage: 100, category: 'electronics' });
    expect(t.discount).toBe(7999);
    expect(t.discount).toBeLessThanOrEqual(t.subtotal);
  });

  it('1 penny: VAT rounds down to 0', () => {
    const t = calculateTotals([{ unitPrice: 1, quantity: 1, category: null }], 'GB');
    expect(t).toMatchObject({ subtotal: 1, vat: 0, total: 1 }); // 0.2 -> 0
  });

  it('3 pence: VAT rounds up to 1', () => {
    const t = calculateTotals([{ unitPrice: 3, quantity: 1, category: null }], 'GB');
    expect(t.vat).toBe(1); // 0.6 -> 1
  });

  it('2 pence: VAT rounds down to 0', () => {
    const t = calculateTotals([{ unitPrice: 2, quantity: 1, category: null }], 'GB');
    expect(t.vat).toBe(0); // 0.4 -> 0
  });

  it('total always equals subtotal - discount + vat', () => {
    for (const pct of [0, 1, 7, 33, 50, 99, 100]) {
      for (const country of ['GB', 'IE'] as const) {
        const t = calculateTotals([sofa, headphones, { unitPrice: 3, quantity: 7, category: null }], country, {
          discountPercentage: pct,
          category: null,
        });
        expect(t.total).toBe(t.subtotal - t.discount + t.vat);
        expect(t.total).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

