import { API_URL } from './api-base';
import { getLocalReturnPath } from './local-return-path';

export const providerNames: Record<string, string> = { google: 'Google', microsoft: 'Microsoft', facebook: 'Facebook', apple: 'Apple' };
const storagePrefix = 'external-auth:';
const callbackState = /^[A-Za-z0-9_-]{43}$/;
const ttl = 600_000;

type Pending = { provider: string; proof: string; link: boolean; returnTo: string | null; expires: number };

export async function externalRequest(path: string, init?: RequestInit) {
  const response = await fetch(`${API_URL}/auth/external/${path}`, { ...init, cache: 'no-store' });
  if (response.status === 204) return {};
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.message === 'string' ? data.message : 'A külső hitelesítés sikertelen.');
  return data;
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

export async function startExternal(provider: string, returnTo: string | null, link = false, beforeRedirect?: () => void) {
  const proof = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof))));
  const token = link ? localStorage.getItem('token') : null;
  if (link && !token) throw new Error('Az összekapcsoláshoz jelentkezz be.');
  const localPath = getLocalReturnPath(returnTo, location.origin);
  const result = await externalRequest(`${provider}/${link ? 'link' : 'start'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ challenge, returnTo: localPath }),
  });
  const url = new URL(result.authorizationUrl);
  if (!callbackState.test(result.state) || url.protocol !== 'https:' || url.username || url.password) throw new Error('Érvénytelen átirányítás.');
  const pending: Pending = { provider, proof, link, returnTo: localPath, expires: Date.now() + ttl };
  // Only the current tab retains the secret. Expired attempts are removed when a new one starts.
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(storagePrefix)) continue;
    try {
      if (JSON.parse(sessionStorage.getItem(key) ?? 'null')?.expires > Date.now()) continue;
    } catch { /* Remove malformed entries. */ }
    sessionStorage.removeItem(key);
  }
  sessionStorage.setItem(storagePrefix + result.state, JSON.stringify(pending));
  beforeRedirect?.();
  location.assign(url.href);
}

export function takeExternal(provider: string, state: string | null): Pending | null {
  if (!state || !callbackState.test(state)) return null;
  const key = storagePrefix + state;
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Pending | null;
    if (!data || data.provider !== provider || data.expires < Date.now() || !callbackState.test(data.proof)) return null;
    sessionStorage.removeItem(key);
    return data;
  } catch { return null; }
}
