// Session context for salon users. Login goes through the API (phone + password), which returns a
// Firebase custom token; Firebase Auth then keeps the session (also across app restarts).
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onIdTokenChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { disablePush } from './push';
import { api } from './api';
import { firebase } from './firebase';
import { useTenant } from './tenant';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const { tenant, refresh } = useTenant();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Restores the session when Firebase reports a signed-in user; drops sessions of another salon.
  useEffect(() => {
    if (!tenant) return undefined;
    let unsub = () => {};
    firebase().then(({ auth }) => {
      unsub = onIdTokenChanged(auth, async (fbUser) => {
        if (!fbUser) { setUser(null); setLoading(false); return; }
        const { claims } = await fbUser.getIdTokenResult();
        if (claims.role !== 'superadmin' && claims.tid !== tenant.id) { await signOut(auth); return; }
        try { setUser(await api('/auth/me')); } catch { setUser(null); }
        setLoading(false);
      });
    }).catch(() => setLoading(false));
    const out = () => firebase().then(({ auth }) => signOut(auth));
    window.addEventListener('sb:logout', out);
    return () => { unsub(); window.removeEventListener('sb:logout', out); };
  }, [tenant]);

  /** Logs in ("login") or registers ("register") and signs in to Firebase with the returned token. */
  const login = async (path, body) => {
    const r = await api(`/auth/${path}`, { method: 'POST', body });
    const { auth } = await firebase();
    await signInWithCustomToken(auth, r.token);
    setUser(r.user);
  };
  /** Ends the session on this device. */
  /** Signs out; this device first stops receiving the user's push notifications. */
  const logout = async () => { await disablePush(); const { auth } = await firebase(); await signOut(auth); setUser(null); };
  /** Reloads the profile (e.g. after points change). */
  const refreshUser = useCallback(() => api('/auth/me').then(setUser), []);

  return (
    <Ctx.Provider value={{
      user, setUser, loading, login, logout, refreshUser,
      settings: tenant?.settings, refreshSettings: refresh,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
/** Admin or manager: sees dashboard, agenda and clients. */
export const isStaff = (u) => u && (u.role === 'admin' || u.role === 'manager');
