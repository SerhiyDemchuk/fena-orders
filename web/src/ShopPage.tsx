import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError, formatMoney, type Order, type Product } from './api';

const isAvailable = (p: Product) => p.inStock > 0 || p.allowSellingWhenOutOfStock;

export default function ShopPage({ email }: { email: string }) {
  const [couponCode, setCouponCode] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [created, setCreated] = useState<Order | null>(null);

  const products = useQuery({ queryKey: ['products'], queryFn: api.products });

  const createOrder = useMutation({
    mutationFn: api.createOrder,
    onSuccess: (order) => {
      setCreated(order);
      setCart({});
      // Stock changed on the server, so reload the product list.
      products.refetch();
    },
  });

  const setQty = (id: string, qty: number) =>
    setCart((c) => {
      const next = { ...c };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(qty, 100);
      return next;
    });

  const items = Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity }));

  const submit = () => {
    setCreated(null);
    createOrder.mutate({
      email,
      items,
      ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
    });
  };

  return (
    <div>
      <h2>Products</h2>
      {products.isPending && <p>Loading...</p>}
      {products.error && <p className="error">Could not load products: {products.error.message}</p>}

      <div className="grid">
        {products.data?.map((p) => (
          <div key={p.id} className="card">
            <strong>{p.name}</strong>
            <span className="muted">{p.shortDescription}</span>
            <span>
              GBP {p.priceList.gbpMinor !== undefined ? formatMoney(p.priceList.gbpMinor, 'GBP') : 'n/a'}
              {' / '}
              EUR {p.priceList.eurMinor !== undefined ? formatMoney(p.priceList.eurMinor, 'EUR') : 'n/a'}
            </span>
            <span className="muted">
              {p.inStock > 0 ? `${p.inStock} in stock` : p.allowSellingWhenOutOfStock ? 'Pre-order' : 'Out of stock'}
            </span>
            <input
              type="number"
              min={0}
              max={100}
              value={cart[p.id] ?? 0}
              disabled={!isAvailable(p)}
              onChange={(e) => setQty(p.id, Number(e.target.value))}
              aria-label={`Quantity of ${p.name}`}
            />
          </div>
        ))}
      </div>

      <h2>Checkout</h2>
      <div className="form">
        <label>
          Coupon (optional)
          <input value={couponCode} onChange={(e) => setCouponCode(e.target.value)} />
        </label>
        <button disabled={items.length === 0 || createOrder.isPending} onClick={submit}>
          {createOrder.isPending ? 'Creating...' : `Create order (${items.length} item${items.length === 1 ? '' : 's'})`}
        </button>
        {createOrder.error && (
          <p className="error">
            {createOrder.error instanceof ApiError ? createOrder.error.message : 'Network error'}
          </p>
        )}
      </div>

      {created && (
        <div className="card success">
          <strong>Order created</strong>
          <span className="muted">{created.id}</span>
          {created.items.map((i) => (
            <span key={i.productId}>
              {i.quantity} x {i.name}: {formatMoney(i.lineTotal, created.currency)}
            </span>
          ))}
          <span>Subtotal: {formatMoney(created.subtotal, created.currency)}</span>
          {created.discount > 0 && <span>Discount: -{formatMoney(created.discount, created.currency)}</span>}
          <span>VAT ({created.vatRateBp / 100}%): {formatMoney(created.vat, created.currency)}</span>
          <strong>Total: {formatMoney(created.total, created.currency)}</strong>
        </div>
      )}
    </div>
  );
}