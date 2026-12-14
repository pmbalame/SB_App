import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import { setCurrency } from './format';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const refreshSettings = useCallback(() =>
    api('/settings').then((s) => { setCurrency(s.currency); setSettings(s); }).catch(() => {}), []);

  useEffect(() => {
    refreshSettings();
    if (getToken()) api('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setLoading(false));
    const out = () => setUser(null);
    window.addEventListener('lr:logout', out);
    return () => window.removeEventListener('lr:logout', out);
  }, [refreshSettings]);

  const login = async (path, body) => {
    const r = await api(`/auth/${path}`, { method: 'POST', body });
    setToken(r.token);
    setUser(r.user);
  };
  const logout = () => { setToken(null); setUser(null); };
  const refreshUser = () => api('/auth/me').then(setUser);

  return (
    <Ctx.Provider value={{ user, setUser, settings, refreshSettings, loading, login, logout, refreshUser }}>
      {children}
    </Ctx.Provider>
  );
}
export const useAuth = () => useContext(Ctx);
export const isStaff = (u) => u && (u.role === 'admin' || u.role === 'staff');
