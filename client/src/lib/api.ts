// Asks the TerraSafe backend first; if it is unavailable, calls the public API directly,
// so the app still works as a static site.
const API_BASE = (import.meta.env?.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const BACKEND_TIMEOUT_MS = 3000;

export async function apiFetch(directUrl: string, signal: AbortSignal): Promise<Response> {
  const { hostname, search } = new URL(directUrl);
  const route = hostname.startsWith('flood-api')
    ? 'flood'
    : hostname.startsWith('geocoding-api')
      ? 'geocoding'
      : 'forecast';

  try {
    const res = await fetch(`${API_BASE}/api/weather/${route}${search}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(BACKEND_TIMEOUT_MS)]),
    });
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) return res;
  } catch {
    // Backend unreachable: fall through to the direct request
  }
  return fetch(directUrl, { signal });
}
