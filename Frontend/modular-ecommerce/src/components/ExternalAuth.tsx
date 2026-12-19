'use client';

import { useEffect, useState } from 'react';
import { externalRequest, providerNames, startExternal } from '@/src/lib/external-auth';

const button = 'min-h-11 rounded-xl border border-blue-400/40 px-4 py-2 text-sm text-white hover:bg-blue-900/40 disabled:opacity-60';

export function ExternalAuth({ returnTo, beforeRedirect, register }: {
  returnTo: string | null; beforeRedirect?: () => void; register?: boolean;
}) {
  const [providers, setProviders] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    externalRequest('providers', { signal: request.signal }).then(data => {
      if (!request.signal.aborted && Array.isArray(data.providers)) {
        setProviders(data.providers.filter((name: unknown) => typeof name === 'string' && Object.hasOwn(providerNames, name)));
      }
    }).catch(() => { /* Keep the local sign-in methods available. */ });
    return () => request.abort();
  }, []);
  if (!providers.length) return null;
  return <section aria-label="Külső bejelentkezés" className="my-4 space-y-2">
    {register && <p className="text-sm text-slate-200">A külső regisztráció vásárlói fiókot hoz létre.</p>}
    <div className="flex flex-wrap gap-2">
      {providers.map(provider => <button key={provider} type="button" className={button} disabled={busy !== null}
        onClick={() => {
          setBusy(provider);
          setError('');
          void startExternal(provider, returnTo, false, beforeRedirect).catch((failure: unknown) => {
            setError(failure instanceof Error ? failure.message : 'A külső hitelesítés nem indítható.');
            setBusy(null);
          });
        }}>{busy === provider ? 'Átirányítás…' : `Folytatás ${providerNames[provider]}-fiókkal`}</button>)}
    </div>
    {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
  </section>;
}

export function ExternalConnections({ returnTo }: { returnTo: string }) {
  const [available, setAvailable] = useState<string[]>([]);
  const [linked, setLinked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    const token = localStorage.getItem('token');
    if (!token) return;
    Promise.all([
      externalRequest('providers', { signal: request.signal }),
      externalRequest('connections', { signal: request.signal, headers: { Authorization: `Bearer ${token}` } }),
    ]).then(([providers, connections]) => {
      if (request.signal.aborted) return;
      setAvailable(Array.isArray(providers.providers) ? providers.providers : []);
      setLinked(Array.isArray(connections.connections) ? connections.connections : []);
    }).catch(() => { if (!request.signal.aborted) setError('A szolgáltatói kapcsolatok nem tölthetők be.'); });
    return () => request.abort();
  }, []);
  const providers = [...new Set([...available, ...linked])].filter(name => Object.hasOwn(providerNames, name));
  if (!providers.length && !error) return null;
  async function change(provider: string) {
    setBusy(true);
    setError('');
    try {
      if (!linked.includes(provider)) {
        await startExternal(provider, returnTo, true);
        return;
      }
      const token = localStorage.getItem('token');
      if (!token) throw new Error('Jelentkezz be újra.');
      await externalRequest(`connections/${provider}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      setLinked(previous => previous.filter(name => name !== provider));
      setBusy(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'A kapcsolat módosítása sikertelen.');
      setBusy(false);
    }
  }

  return <section aria-labelledby="external-connections" className="space-y-3 rounded-xl border border-blue-900/50 bg-[#001529] p-5 text-white">
    <h2 id="external-connections" className="font-semibold">Kapcsolt bejelentkezések</h2>
    <ul className="space-y-2">
      {providers.map(provider => <li key={provider} className="flex flex-wrap items-center justify-between gap-2">
        <span>{providerNames[provider]}{linked.includes(provider) && ' · Összekapcsolva'}</span>
        <button type="button" className={button} disabled={busy} onClick={() => void change(provider)}>
          {linked.includes(provider) ? `${providerNames[provider]} leválasztása` : `${providerNames[provider]} összekapcsolása`}
        </button>
      </li>)}
    </ul>
    {error && <div role="alert" className="text-sm text-red-200">
      <p>{error}</p>
      <a className="underline" href={`/login?returnTo=${encodeURIComponent(returnTo)}`}>Újbóli bejelentkezés</a>
    </div>}
  </section>;
}
