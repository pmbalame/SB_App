// Na app Android (Capacitor) o endereço do servidor vem de VITE_API_URL; na web usa o mesmo domínio.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let token = localStorage.getItem('lr_token');
export const getToken = () => token;
export function setToken(t) {
  token = t;
  if (t) localStorage.setItem('lr_token', t);
  else localStorage.removeItem('lr_token');
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Sem ligação ao servidor. Verifique a internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    setToken(null);
    window.dispatchEvent(new Event('lr:logout'));
  }
  if (!res.ok) throw new Error(data.error || 'Ocorreu um erro.');
  return data;
}
