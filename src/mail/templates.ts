const SYMBOL: Record<string, string> = { GBP: '£', EUR: '€' };

// Minor units to display string, e.g. 49900 GBP -> £499.00
export function formatMoney(minor: number, currency: string): string {
  return `${SYMBOL[currency] ?? ''}${(minor / 100).toFixed(2)}`;
}

export type OrderConfirmationPayload = {
  to: string;
  order: {
    id: string;
    currency: string;
    items: { name: string; quantity: number; lineTotal: number }[];
    subtotal: number;
    discount: number;
    vatRateBp: number;
    vat: number;
    total: number;
  };
};

export function renderOrderConfirmation(p: OrderConfirmationPayload) {
  const o = p.order;
  const money = (n: number) => formatMoney(n, o.currency);

  const lines = [
    `Thank you for your order ${o.id}.`,
    '',
    ...o.items.map((i) => `${i.quantity} x ${i.name} - ${money(i.lineTotal)}`),
    '',
    `Subtotal: ${money(o.subtotal)}`,
    ...(o.discount > 0 ? [`Discount: -${money(o.discount)}`] : []),
    `VAT (${o.vatRateBp / 100}%): ${money(o.vat)}`,
    `Total: ${money(o.total)}`,
  ];

  return { subject: `Order confirmation ${o.id.slice(0, 8)}`, text: lines.join('\n') };
}