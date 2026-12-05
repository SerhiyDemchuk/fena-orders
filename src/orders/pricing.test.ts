import { describe, it, expect } from 'vitest';
import { calculateTotals, type PricedLine } from './pricing.js';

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