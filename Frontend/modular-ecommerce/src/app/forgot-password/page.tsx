'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { API_URL } from '../../lib/api-base';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    const readFragment = () => {
      inFlight.current?.abort();
      inFlight.current = null;
      setLoading(false);
      setPassword('');
      setToken(new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
      setSent(false);
      setError('');
    };
    readFragment();
    window.addEventListener('hashchange', readFragment);
    return () => {
      window.removeEventListener('hashchange', readFragment);
      inFlight.current?.abort();
      inFlight.current = null;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    const controller = new AbortController();
    const fragment = window.location.hash;
    inFlight.current = controller;
    const isCurrent = () => inFlight.current === controller && window.location.hash === fragment;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/password-reset/${token ? 'confirm' : 'request'}`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(token ? { token, password } : { email }),
      });
      if (!isCurrent()) return;
      if (response.status === 429) {
        throw new Error('Túl sok próbálkozás. Próbáld újra később.');
      }
      if (!response.ok) {
        throw new Error(token && response.status === 400
          ? 'A hivatkozás érvénytelen, lejárt, vagy a jelszó formátuma hibás.'
          : 'A kérés átmenetileg nem teljesíthető. Próbáld újra később.');
      }
      if (token) window.history.replaceState(null, '', window.location.pathname);
      setPassword('');
      setSent(true);
    } catch (failure) {
      if (!isCurrent()) return;
      setError(failure instanceof Error && failure.name !== 'TypeError'
        ? failure.message : 'A szerver nem érhető el. Próbáld újra később.');
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#000b1a] text-white p-4">
      <div className="max-w-md w-full bg-[#001529] border border-blue-900/30 rounded-2xl shadow-2xl p-8 text-center">
        <h1 className="text-3xl font-black mb-4 text-blue-400 uppercase tracking-tight">Jelszó visszaállítása</h1>
        {sent ? (
          <p role="status" className="p-4 mb-6 rounded-xl bg-green-500/10 text-green-400">
            {token ? 'A jelszavad megváltozott.' : 'Ha az e-mail-címhez tartozik fiók, elküldjük a visszaállítási hivatkozást.'}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 mb-6">
            <label htmlFor="reset-field" className="block text-sm text-gray-300">{token ? 'Új jelszó' : 'E-mail-cím'}</label>
            {token ? (
              <input id="reset-field" type="password" required minLength={6} autoComplete="new-password" value={password}
                onChange={event => setPassword(event.target.value)}
                className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white" />
            ) : (
              <input id="reset-field" type="email" required autoComplete="email" value={email}
                onChange={event => setEmail(event.target.value)}
                className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white" />
            )}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button type="submit" disabled={loading} className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-60 py-3 rounded-xl font-bold">
              {loading ? 'Küldés…' : token ? 'Új jelszó mentése' : 'Hivatkozás kérése'}
            </button>
          </form>
        )}
        <Link href="/login" className="text-sm text-gray-300 hover:text-white">Vissza a bejelentkezéshez</Link>
      </div>
    </div>
  );
}
