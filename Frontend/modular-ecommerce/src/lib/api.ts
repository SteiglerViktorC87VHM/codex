import { API_URL } from "./api-base";
import { readApiResponse } from "./api-response";

export const fetchWithAuth = async (endpoint: string, options: RequestInit = {}) => {
  const token = localStorage.getItem('token');
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_URL}${endpoint}`, { ...options, headers });
  if (response.status === 401) {
    localStorage.removeItem('token');
    window.location.href = '/login';
  }
  return readApiResponse(response);
};

export async function signOut(): Promise<void> {
  const token = localStorage.getItem('token');
  localStorage.removeItem('token');
  if (!token) return;

  try {
    const response = await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok || response.status === 401) return;
  } catch {
    // Browser logout remains available when the service cannot be reached.
  }
  window.alert('A kijelentkezés ezen a böngészőn megtörtént. A szerver nem tudta megerősíteni a munkamenet visszavonását.');
}
