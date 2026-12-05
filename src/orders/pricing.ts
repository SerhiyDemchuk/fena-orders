export type Currency = 'GBP' | 'EUR';
export type Country = 'GB' | 'IE';
export type Category = 'furniture' | 'electronics';

// VAT rates in basis points (1 bp = 0.01%): 2000 = 20%.
export const VAT_RATE_BP: Record<Country, number> = { GB: 2000, IE: 2300 };

export type PricedLine = {
  unitPrice: number; // minor units, without VAT
  quantity: number;
  category: Category | null;
};

export type AppliedCoupon = {
  discountPercentage: number;
  category: Category | null;
};

export type Totals = {
  subtotal: number;
  discount: number;
  vatRateBp: number;
  vat: number;
  total: number;
};

// round(a * b / d), half rounded up, integer arithmetic only
function mulDiv(a: number, b: number, d: number): number {
  return Math.floor((a * b + d / 2) / d);
}

export function calculateTotals(
  lines: PricedLine[],
  country: Country,
  coupon?: AppliedCoupon,
): Totals {
  const sum = (ls: PricedLine[]) =>
    ls.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);

  const subtotal = sum(lines);

  const eligible = coupon
    ? lines.filter((l) => coupon.category === null || l.category === coupon.category)
    : [];
  const discount = coupon ? mulDiv(sum(eligible), coupon.discountPercentage, 100) : 0;

  const netTotal = subtotal - discount;
  const vatRateBp = VAT_RATE_BP[country];
  const vat = mulDiv(netTotal, vatRateBp, 10000);

  return { subtotal, discount, vatRateBp, vat, total: netTotal + vat };
}