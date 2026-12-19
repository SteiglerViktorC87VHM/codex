'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { externalRequest, takeExternal } from '@/src/lib/external-auth';
import { getLocalReturnPath } from '@/src/lib/local-return-path';

interface EmailStep {
  proof: string;
  ticket: string;
  original: string | null;
  sent: boolean;
}

const inputClass = 'mt-1 min-h-11 w-full rounded-lg border border-blue-400/40 bg-slate-950 p-2 text-white';
const buttonClass = 'min-h-11 rounded-lg bg-blue-700 px-4 font-medium disabled:opacity-60';

function finish(data: { returnTo?: string; access_token?: string }, original: string | null, link = false) {
  const destination = getLocalReturnPath(data.returnTo ?? null, location.origin) ?? original;
  if (link) {
    location.replace(destination ?? '/customer/profile');
    return;
  }
  if (typeof data.access_token !== 'string') throw new Error('A bejelentkezési munkamenet nem jött létre.');
  const role = jwtDecode<{ role: string }>(data.access_token).role;
  localStorage.setItem('token', data.access_token);
  location.replace(destination ?? (role === 'admin' ? '/admin' : role === 'store_owner' ? '/stores' : '/customer/dashboard'));
}

export default function ExternalCallback() {
  const { provider } = useParams<{ provider: string }>();
  const started = useRef(false);
  const [error, setError] = useState('');
  const [back, setBack] = useState('/login');
  const [step, setStep] = useState<EmailStep | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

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
    setBack(original ?? (pending.link ? '/customer/profile' : '/login'));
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
      if (!pending.link && typeof data.verification?.ticket === 'string') {
        setEmail(typeof data.verification.suggestedEmail === 'string' ? data.verification.suggestedEmail : '');
        setStep({ ticket: data.verification.ticket, proof: pending.proof, original, sent: false });
      } else finish(data, original, pending.link);
    }).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'A külső hitelesítés sikertelen.'));
  }, [provider]);

  async function submitEmail(event: React.FormEvent) {
    event.preventDefault();
    if (!step || busy) return;
    setError('');
    setBusy(true);
    try {
      const data = await externalRequest(`${provider}/email${step.sent ? '/verify' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: step.ticket, proof: step.proof, ...(step.sent ? { code } : { email: email.trim() }) }),
      });
      if (step.sent) finish(data, step.original);
      else setStep({ ...step, ticket: data.ticket, sent: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Az e-mail-cím ellenőrzése sikertelen.');
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-lg space-y-4 p-6 text-white">
    <h1 className="text-2xl font-bold">Külső hitelesítés</h1>
    {error && <p role="alert">{error}</p>}
    {step ? <form onSubmit={submitEmail} className="space-y-4">
      {step.sent ? <>
        <p role="status">A nyolcjegyű kódot elküldtük erre a címre: {email}.</p>
        <label className="block">Megerősítő kód
          <input className={inputClass} required autoComplete="one-time-code" inputMode="numeric"
            pattern="[0-9]{8}" maxLength={8} value={code} onChange={event => setCode(event.target.value)} />
        </label>
      </> : <label className="block">E-mail-cím megerősítése
        <input className={inputClass} type="email" autoComplete="email" required maxLength={254}
          value={email} onChange={event => setEmail(event.target.value)} />
      </label>}
      <button className={buttonClass} type="submit" disabled={busy}>{step.sent ? 'Megerősítés' : 'Kód küldése'}</button>
    </form> : !error && <p role="status">A hitelesítés befejezése…</p>}
    {(error || step) && <Link className="underline" href={back}>Vissza</Link>}
  </main>;
}
