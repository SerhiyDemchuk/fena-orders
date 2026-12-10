import { useState } from 'react';
import ShopPage from './ShopPage.tsx';
import OrdersPage from './OrdersPage.tsx';

export default function App() {
  const [email, setEmail] = useState('alice@example.com');
  const [tab, setTab] = useState<'shop' | 'orders'>('shop');

  return (
    <main>
      <h1>Orders demo</h1>
      <nav className="tabs">
        <button onClick={() => setTab('shop')} disabled={tab === 'shop'}>Shop</button>
        <button onClick={() => setTab('orders')} disabled={tab === 'orders'}>My orders</button>
      </nav>
      <label className="email">
        Customer email
        <input value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {tab === 'shop' ? <ShopPage email={email} /> : <OrdersPage email={email} />}
    </main>
  );
}