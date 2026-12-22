// Salon (tenant) context: works out which salon the visitor uses and applies its branding.
// Resolution order: /s/<slug> link > custom domain / subdomain > last used > VITE_TENANT (Android build).
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { api, setApiTenant } from './api';
import { setCurrency } from './format';

const Ctx = createContext(null);
const KEY = 'sb_tenant';

/** True when the host name can never be a salon domain (local dev, the Android WebView). */
const genericHost = () => Capacitor.isNativePlatform() || ['localhost', '127.0.0.1'].includes(location.hostname);

/** Applies a salon's colors, name and logo to the page (CSS variables, title, favicon, theme-color). */
export function applyBranding(t) {
  const b = t?.branding || {};
  const root = document.documentElement.style;
  const gold = b.primary_color || '#c9a54c';
  const gold2 = b.accent_color || '#f0d78c';
  root.setProperty('--gold', gold);
  root.setProperty('--gold-2', gold2);
  root.setProperty('--gold-grad', `linear-gradient(135deg, ${gold} 0%, ${gold2} 45%, ${gold} 70%, ${gold} 100%)`);
  if (b.background_color) root.setProperty('--bg', b.background_color);
  document.title = t?.name || 'SB App';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', b.background_color || '#0b0b0b');
  if (b.logo) document.querySelector('link[rel=icon]')?.setAttribute('href', b.logo);
  setCurrency(t?.settings?.currency);
}

/** Logo URL of a salon (falls back to the bundled default logo). */
export const logoOf = (t) => t?.branding?.logo || '/logo-mark.png';

export function TenantProvider({ children }) {
  const [tenant, setTenantState] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | none

  /** Loads a salon by slug and makes it current; returns false when it doesn't exist. */
  const select = useCallback(async (slug) => {
    try {
      const t = await api(`/public/tenants/${encodeURIComponent(slug)}`, { tenant: '' });
      setApiTenant(t.id);
      localStorage.setItem(KEY, t.id);
      applyBranding(t);
      setTenantState(t);
      setStatus('ready');
      return true;
    } catch {
      return false;
    }
  }, []);

  /** Re-reads the current salon (after the admin changes settings/branding). */
  const refresh = useCallback(() => tenant && select(tenant.id), [tenant, select]);

  /** Forgets the salon so the picker is shown again. */
  const clear = useCallback(() => { localStorage.removeItem(KEY); setTenantState(null); setStatus('none'); }, []);

  useEffect(() => {
    (async () => {
      const m = location.pathname.match(/^\/s\/([a-z0-9-]+)/);
      if (m && (await select(m[1]))) { history.replaceState(null, '', '/'); return; }
      if (!genericHost()) {
        try {
          const t = await api(`/public/resolve?host=${encodeURIComponent(location.hostname)}`, { tenant: '' });
          if (await select(t.id)) return;
        } catch { /* not a salon domain */ }
      }
      const saved = localStorage.getItem(KEY) || import.meta.env.VITE_TENANT;
      if (saved && (await select(saved))) return;
      setStatus('none');
    })();
  }, [select]);

  return <Ctx.Provider value={{ tenant, status, select, refresh, clear }}>{children}</Ctx.Provider>;
}

export const useTenant = () => useContext(Ctx);
