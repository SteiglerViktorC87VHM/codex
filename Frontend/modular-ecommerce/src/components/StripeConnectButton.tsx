'use client';
import { useRef, useState } from 'react';

export default function StripeConnectButton({ storeId }: { storeId: string }) {
  const busy = useRef(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const handleConnect = async () => {
    if (busy.current) return;
    busy.current = true;
    setIsLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('token');
      if (!token) throw new Error('Kérjük, jelentkezz be újra!');
      const api = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/$/, '');
      const response = await fetch(`${api}/stripe/connect?${new URLSearchParams({ storeId })}`, {
        method: 'GET', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401 || response.status === 403) throw new Error('Nincs Stripe csatlakoztatási jogosultságod. Jelentkezz be újra, vagy kérj hozzáférést.');
      if (response.status === 409) throw new Error('A csatlakoztatás nem indítható: ellenőrizd az aktív telepítést és a meglévő fiókkötést.');
      if (!response.ok) throw new Error('A Stripe csatlakoztatás nem sikerült. Próbáld újra.');
      const data = await response.json();
      const url = new URL(data.url);
      if (url.protocol !== 'https:' || url.host !== 'connect.stripe.com' || url.username || url.password) throw new Error('Érvénytelen Stripe átirányítás.');
      window.location.assign(url.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sikertelen Stripe csatlakoztatás.');
      busy.current = false;
      setIsLoading(false);
    }
  };
  return <div className="space-y-2 rounded-xl border border-blue-900/50 bg-[#000b1a] p-4">
    <p className="text-xs text-gray-400">A Stripe biztonságos oldalán csatlakoztathatod a fizetési fiókodat.</p>
    <button type="button" onClick={handleConnect} disabled={isLoading} className="w-full rounded-xl bg-[#635BFF] py-3 text-xs font-bold text-white disabled:opacity-50">
      {isLoading ? 'Készül az átirányítás…' : 'Csatlakozás a Stripe-hoz'}
    </button>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
  </div>;
}
