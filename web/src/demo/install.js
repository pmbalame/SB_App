// Offline demo (VITE_DEMO=true): every "/api/..." request is answered by the real API code running
// inside the app (backend.gen.js, built from functions/src by demo/build.mjs) instead of the network.
import backend from './backend.gen.js';

export const ACCOUNTS = backend.ACCOUNTS;
export { backend };

/** Routes the app's API calls to the in-app backend; other requests use the normal fetch. */
export async function installDemo() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const u = new URL(url, window.location.href);
    if (!u.pathname.startsWith('/api/')) return realFetch(input, init);
    const headers = init.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : { ...(init.headers || {}) };
    let body;
    if (init.body) { try { body = JSON.parse(init.body); } catch { body = {}; } }
    const r = await backend.handle({ method: init.method || 'GET', url: u.pathname + u.search, headers, body });
    return new Response(r.body, { status: r.status, headers: r.headers });
  };
  await backend.init();
}

/** Erases the demo data and reloads the app (it starts again with fresh sample data). */
export function resetDemo() {
  backend.reset();
  localStorage.removeItem('stayplus_demo_session');
  window.location.reload();
}
