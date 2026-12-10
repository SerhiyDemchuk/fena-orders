type OrderRecord = {
  id: string;
  status: string;
  paymentStatus: string;
  currency: string;
  deliveryCountry: string;
  couponCode: string | null;
  subtotal: number;
  discount: number;
  vatRateBp: number;
  vat: number;
  total: number;
  createdAt: Date;
  expiresAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
  items: { productId: string; name: string; unitPrice: number; quantity: number }[];
};

export function toOrderDto(o: OrderRecord) {
  return {
    id: o.id,
    status: o.status,
    paymentStatus: o.paymentStatus,
    currency: o.currency,
    deliveryCountry: o.deliveryCountry,
    couponCode: o.couponCode,
    items: o.items.map((i) => ({
      productId: i.productId,
      name: i.name,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.unitPrice * i.quantity,
    })),
    subtotal: o.subtotal,
    discount: o.discount,
    vatRateBp: o.vatRateBp,
    vat: o.vat,
    total: o.total,
    createdAt: o.createdAt,
    expiresAt: o.expiresAt,
    paidAt: o.paidAt,
    refundedAt: o.refundedAt,
  };
}

export const orderInclude = { items: { orderBy: { id: 'asc' } } } as const;