export async function readApiResponse(response: Response) {
  if (!response.ok) {
    const fallback = response.status === 401 ? 'A munkamenet lejárt.' : `A művelet sikertelen (${response.status}).`;
    const data: unknown = await response.json().catch(() => null);
    if (data && typeof data === 'object' && 'message' in data) throw data;
    throw new Error(fallback);
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') return {};
  return response.json();
}
