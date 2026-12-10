const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export type Product = {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: 'furniture' | 'electronics' | null;
  priceList: { gbpMinor?: number; eurMinor?: number };
};

export type Order = {
  id: string;
  status: string;
  paymentStatus: string;
  currency: 'GBP' | 'EUR';
  couponCode: string | null;
  items: { productId: string; name: string; unitPrice: number; quantity: number; lineTotal: number }[];
  subtotal: number;
  discount: number;
  vatRateBp: number;
  vat: number;
  total: number;
  createdAt: string;
  expiresAt: string;
  deliveryCountry: 'GB' | 'IE';
  paidAt: string | null;
  refundedAt: string | null;
};

// Mirrors HttpError on the backend: status + readable message.
export class ApiError extends Error {
  public status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  const res = await fetch(API_URL + path, {
    method: init.method ?? 'GET',
    // Content-Type only with a body: a GET without it needs no preflight.
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(init.body) : undefined,
  });

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  products: () => request<Product[]>('/products'),
  createOrder: (body: {
    email: string;
    items: { productId: string; quantity: number }[];
    couponCode?: string;
  }) => request<Order>('/orders', { method: 'POST', body }),
  orders: (email: string, paymentStatus?: string) => {
    const q = new URLSearchParams({ email });
    if (paymentStatus) q.set('paymentStatus', paymentStatus);
    return request<Order[]>(`/orders?${q}`);
  },
  order: (email: string, id: string) =>
    request<Order>(`/orders/${id}?${new URLSearchParams({ email })}`),
  pay: (id: string, email: string, outcome: 'success' | 'failure') =>
    request<{ success: boolean; order: Order }>(`/orders/${id}/payments`, {
      method: 'POST',
      body: { email, outcome },
    }),
  refund: (id: string, email: string) =>
    request<Order>(`/orders/${id}/refund`, { method: 'POST', body: { email } }),
};

// Minor units to display string
export function formatMoney(minor: number, currency: string): string {
  const symbol = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : '';
  return `${symbol}${(minor / 100).toFixed(2)}`;
}

// Remaining time as mm:ss, never negative.
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}