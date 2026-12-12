'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { API_URL } from '@/src/lib/api-base';

const inputStyle = 'min-h-10 rounded border border-current bg-transparent px-2 py-1';
const buttonStyle = 'min-h-11 rounded border border-current px-3 font-semibold disabled:opacity-50';

export function StoreCategoryLinks({ storeId, slug }: { storeId: string; slug: string }) {
  const [categories, setCategories] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/categories/store/${encodeURIComponent(storeId)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Categories are unavailable');
      const data: unknown = await response.json();
      const rows = Array.isArray(data) ? data.filter(row => row && typeof row === 'object' &&
        typeof row.id === 'string' && typeof row.name === 'string') : [];
      if (!controller.signal.aborted) setCategories(rows);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [storeId]);
  if (error) return <p role="alert">A kategóriák jelenleg nem érhetők el.</p>;
  if (!categories) return <p role="status">Kategóriák betöltése…</p>;
  if (!categories.length) return <p>A boltban még nincs kategória.</p>;
  return <ul data-builder-gap className="grid gap-3 sm:grid-cols-2">
    {categories.map(category => <li key={category.id}>
      <Link href={`/shop/${encodeURIComponent(slug)}/category/${encodeURIComponent(category.id)}`}
        className="block rounded border border-current p-3 underline">{category.name}</Link>
    </li>)}
  </ul>;
}

export function StoreNewsletter({ storeId, slug }: { storeId: string; slug: string }) {
  const [login, setLogin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const sync = () => {
      setLogin(localStorage.getItem('token'));
      setMessage('');
    };
    sync();
    const storage = (event: StorageEvent) => { if (event.key === 'token' || event.key === null) sync(); };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, []);

  async function setSubscription(enabled: boolean) {
    if (!login || busy || localStorage.getItem('token') !== login) return;
    setBusy(true);
    setMessage('');
    const authorization = { Authorization: `Bearer ${login}` };
    try {
      const purchased = await fetch(`${API_URL}/user/purchased-stores`, { headers: authorization, cache: 'no-store' });
      if (!purchased.ok) throw new Error('Jelentkezz be újra, majd ismételd meg a mentést.');
      const stores: unknown = await purchased.json();
      if (!Array.isArray(stores) || !stores.some(store => store && typeof store === 'object' && store.id === storeId)) {
        throw new Error('Ehhez a bolthoz korábbi, a fiókodhoz tartozó vásárlás szükséges.');
      }
      if (localStorage.getItem('token') !== login) return;
      const response = await fetch(`${API_URL}/user/preferences`, {
        method: 'PATCH', headers: { ...authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: { store_opt_outs: { [storeId]: !enabled } } }),
      });
      if (!response.ok) throw new Error('A beállítást nem sikerült menteni.');
      const state = await response.json() as { marketing_opt_out?: boolean };
      if (localStorage.getItem('token') !== login) return;
      setMessage(enabled
        ? state.marketing_opt_out ? 'A bolti feliratkozást mentettük. A globális marketingtiltás továbbra is aktív.' : 'A bolti feliratkozást mentettük.'
        : 'A bolti leiratkozást mentettük.');
    } catch (error) {
      if (localStorage.getItem('token') === login) setMessage(error instanceof Error ? error.message : 'A beállítást nem sikerült menteni.');
    } finally { setBusy(false); }
  }

  return <div className="space-y-2">
    {login ? <div className="flex flex-wrap gap-2">
      <button type="button" className={buttonStyle} disabled={busy} onClick={() => void setSubscription(true)}>Feliratkozás</button>
      <button type="button" className={buttonStyle} disabled={busy} onClick={() => void setSubscription(false)}>Leiratkozás</button>
    </div> : <Link className="underline" href={`/login?returnTo=${encodeURIComponent(`/shop/${slug}`)}`}>
      Jelentkezz be a bolti értesítések beállításához
    </Link>}
    {message && <p role="status">{message}</p>}
  </div>;
}

export function StoreContactForm({ storeId }: { storeId: string }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ message: string; error: boolean }>();
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setStatus(undefined);
    try {
      const response = await fetch(`${API_URL}/store/${encodeURIComponent(storeId)}/contact`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error(response.status === 429
        ? 'Túl sok üzenetet küldtél. Próbáld újra később.'
        : 'Az üzenet nem jutott el a bolthoz. Próbáld újra később.');
      form.reset();
      setStatus({ message: 'Az üzenetet elküldtük.', error: false });
    } catch (error) {
      setStatus({ message: error instanceof Error ? error.message : 'Az üzenet nem jutott el a bolthoz.', error: true });
    } finally { setBusy(false); }
  }

  return <form className="grid max-w-xl gap-2 text-left" onSubmit={send}>
    <label className="grid gap-1">Név<input className={inputStyle} name="name" required maxLength={100} /></label>
    <label className="grid gap-1">E-mail<input className={inputStyle} name="email" type="email" required maxLength={254} /></label>
    <label className="grid gap-1">Üzenet<textarea className={inputStyle} name="message" rows={4} required maxLength={2000} /></label>
    <p className="text-sm">A bolt a megadott e-mail-címet az üzenet megválaszolásához kapja meg.</p>
    <button className={buttonStyle} type="submit" disabled={busy}>{busy ? 'Küldés…' : 'Üzenet küldése'}</button>
    {status && <p role={status.error ? 'alert' : 'status'}>{status.message}</p>}
  </form>;
}
