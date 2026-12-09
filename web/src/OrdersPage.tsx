import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatMoney, formatRemaining, type Order } from './api';

// Current time, updated every second (drives the countdown).
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Network error');

function StatusBadge({ value }: { value: string }) {
  return <span className={`badge badge-${value}`}>{value}</span>;
}

function OrderDetails({ email, id }: { email: string; id: string }) {
  const queryClient = useQueryClient();
  const now = useNow();
  const [notice, setNotice] = useState<string | null>(null);

  // Polling: the worker may expire the order while the page is open.
  const query = useQuery({
    queryKey: ['order', email, id],
    queryFn: () => api.order(email, id),
    refetchInterval: 5000,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['orders'] });
    queryClient.invalidateQueries({ queryKey: ['order'] });
  };

  const pay = useMutation({
    mutationFn: (outcome: 'success' | 'failure') => api.pay(id, email, outcome),
    onSuccess: (res) => {
      setNotice(res.success ? 'Payment successful' : 'Payment failed. You can try again.');
      refreshAll();
    },
    onError: () => {
      // The state probably changed on the server: reload it.
      setNotice(null);
      refreshAll();
    },
  });

  const refund = useMutation({
    mutationFn: () => api.refund(id, email),
    onSuccess: () => {
      setNotice('Refund processed');
      refreshAll();
    },
    onError: () => {
      setNotice(null);
      refreshAll();
    },
  });

  if (query.isPending) return <p>Loading...</p>;
  if (query.error) return <p className="error">{errorText(query.error)}</p>;

  const o: Order = query.data;
  const remaining = new Date(o.expiresAt).getTime() - now;
  const busy = pay.isPending || refund.isPending;
  const mutationError = pay.error ?? refund.error;

  return (
    <div className="card">
      <strong>Order {o.id}</strong>
      <span>
        Order: <StatusBadge value={o.status} /> Payment: <StatusBadge value={o.paymentStatus} />
      </span>

      {o.paymentStatus === 'pending' && (
        <span className="muted">
          {remaining > 0
            ? `Pay within ${formatRemaining(remaining)}`
            : 'Time is up, waiting for the system to expire the order'}
        </span>
      )}

      {o.items.map((i) => (
        <span key={i.productId}>
          {i.quantity} x {i.name} @ {formatMoney(i.unitPrice, o.currency)} = {formatMoney(i.lineTotal, o.currency)}
        </span>
      ))}
      <span>Subtotal: {formatMoney(o.subtotal, o.currency)}</span>
      {o.discount > 0 && (
        <span>Discount ({o.couponCode}): -{formatMoney(o.discount, o.currency)}</span>
      )}
      <span>VAT {o.deliveryCountry} ({o.vatRateBp / 100}%): {formatMoney(o.vat, o.currency)}</span>
      <strong>Total: {formatMoney(o.total, o.currency)}</strong>

      <div className="row">
        {o.paymentStatus === 'pending' && (
          <>
            <button disabled={busy} onClick={() => pay.mutate('success')}>Pay (success)</button>
            <button disabled={busy} onClick={() => pay.mutate('failure')}>Simulate failed payment</button>
          </>
        )}
        {o.paymentStatus === 'paid' && (
          <button disabled={busy} onClick={() => refund.mutate()}>Request full refund</button>
        )}
      </div>

      {notice && <p className="notice">{notice}</p>}
      {mutationError && <p className="error">{errorText(mutationError)}</p>}
    </div>
  );
}

export default function OrdersPage({ email }: { email: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const orders = useQuery({
    queryKey: ['orders', email, filter],
    queryFn: () => api.orders(email, filter || undefined),
    refetchInterval: 5000,
  });

  return (
    <div>
      <h2>My orders</h2>
      <label className="email">
        Payment status
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All</option>
          <option value="pending">pending</option>
          <option value="paid">paid</option>
          <option value="expired">expired</option>
          <option value="refunded">refunded</option>
        </select>
      </label>

      {orders.isPending && <p>Loading...</p>}
      {orders.error && <p className="error">{errorText(orders.error)}</p>}
      {orders.data?.length === 0 && <p className="muted">No orders yet.</p>}

      <div className="list">
        {orders.data?.map((o) => (
          <button
            key={o.id}
            className={`list-item ${o.id === selected ? 'active' : ''}`}
            onClick={() => setSelected(o.id)}
          >
            <span>{new Date(o.createdAt).toLocaleString()}</span>
            <span>{formatMoney(o.total, o.currency)}</span>
            <StatusBadge value={o.paymentStatus} />
          </button>
        ))}
      </div>

      {selected && <OrderDetails email={email} id={selected} />}
    </div>
  );
}