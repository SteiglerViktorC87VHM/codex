'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { externalRequest, takeExternal } from '@/src/lib/external-auth';
import { getLocalReturnPath } from '@/src/lib/local-return-path';

export default function ExternalCallback() {
  const { provider } = useParams<{ provider: string }>();
  const started = useRef(false);
  const [error, setError] = useState('');
  const [back, setBack] = useState('/login');
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(location.search);
    const state = params.get('state');
    const pending = takeExternal(provider, state);
    history.replaceState(null, '', location.pathname);
    if (!pending) {
      setError('A külső hitelesítési munkamenet lejárt vagy érvénytelen.');
      return;
    }
    const original = getLocalReturnPath(pending.returnTo, location.origin);
    const retry = original ?? (pending.link ? '/customer/profile' : '/login');
    setBack(retry);
    if (params.has('error') || !params.get('code')) {
      setError('A külső hitelesítés megszakadt. Újra megpróbálhatod.');
      return;
    }
    const token = pending.link ? localStorage.getItem('token') : null;
    if (pending.link && !token) {
      setError('A fiók összekapcsolásához jelentkezz be újra.');
      return;
    }
    void externalRequest(`${provider}/${pending.link ? 'link/' : ''}complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ state, proof: pending.proof, code: params.get('code') }),
    }).then(data => {
      const destination = getLocalReturnPath(data.returnTo, location.origin) ?? original;
      if (pending.link) {
        location.replace(destination ?? '/customer/profile');
        return;
      }
      const role = jwtDecode<{ role: string }>(data.access_token).role;
      localStorage.setItem('token', data.access_token);
      location.replace(destination ?? (role === 'admin' ? '/admin' : role === 'store_owner' ? '/stores' : '/customer/dashboard'));
    }).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'A külső hitelesítés sikertelen.'));
  }, [provider]);

  return <main className="mx-auto max-w-lg space-y-4 p-6 text-white">
    <h1 className="text-2xl font-bold">Külső hitelesítés</h1>
    {error ? <><p role="alert">{error}</p><Link className="underline" href={back}>Vissza</Link></>
      : <p role="status">A hitelesítés befejezése…</p>}
  </main>;
}
