// HTTP client for the API. Adds the salon ("X-Tenant") and the Firebase ID token to every call.
// Web: same origin (Firebase Hosting rewrites /api to the function). Android: VITE_API_URL.
import { firebase } from './firebase';

export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let tenantId = null;
/** Sets the salon used by subsequent API calls. */
export const setApiTenant = (t) => { tenantId = t; };
export const getApiTenant = () => tenantId;

/** Current user's ID token (refreshed automatically by Firebase), or null when signed out. */
async function idToken() {
  const { auth } = await firebase();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

/** Calls the API and returns the parsed JSON, throwing an Error with the server's message on failure. */
export async function api(path, { method = 'GET', body, tenant } = {}) {
  const token = await idToken().catch(() => null);
  const t = tenant ?? tenantId;
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(t ? { 'X-Tenant': t } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Sem ligação ao servidor. Verifique a internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) window.dispatchEvent(new Event('sb:logout'));
  if (!res.ok) throw new Error(data.error || 'Ocorreu um erro.');
  return data;
}

/** Downloads a file from the API (e.g. a CSV export) with the user's session and saves it. */
export async function download(path, filename) {
  const token = await idToken().catch(() => null);
  const res = await fetch(`${API_URL}/api${path}`, { headers: { ...(tenantId ? { 'X-Tenant': tenantId } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Ocorreu um erro.');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Public address of the data API (for Power BI, Excel, DHIS2, Primavera). */
export const apiBase = () => `${API_URL || window.location.origin}/api/v1`;
