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

/** System theme, used when nothing else is known (matches styles.css and the API defaults). */
export const SYSTEM_BRANDING = { primary_color: '#8a5cf0', accent_color: '#e45fb4', background_color: '#0f0e14', font: 'modern' };
/** Bundled system logo. */
export const SYSTEM_LOGO = '/logo.svg';

/** Text color readable on a background color: dark for light colors, white for dark ones. */
const onColor = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? '#1a1408' : '#fff';
};

/**
 * Applies a salon's colors, font, name and logo to the page (CSS variables, title, favicon, theme-color).
 * The API already merges system defaults with the salon's own overrides allowed by its plan.
 */
export function applyBranding(t) {
  const b = { ...SYSTEM_BRANDING, ...(t?.branding || {}) };
  const root = document.documentElement.style;
  root.setProperty('--gold', b.primary_color);
  root.setProperty('--gold-2', b.accent_color);
  root.setProperty('--on-gold', onColor(b.primary_color));
  root.setProperty('--bg', b.background_color);
  root.setProperty('--serif', b.font === 'classic' ? "'Cinzel', Georgia, serif" : "'Montserrat', system-ui, sans-serif");
  document.title = t?.name || 'Stay+ Salon';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', b.background_color);
  document.querySelector('link[rel=icon]')?.setAttribute('href', t ? logoOf({ ...t, branding: b }) : SYSTEM_LOGO);
  setCurrency(t?.settings?.currency);
}

/** Up to two initials of a salon name ("Salão Bela Vista" -> "BV", "Glamour" -> "GL"); skips filler words. */
export function initials(name = '') {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !/^(sal[aã]o|salon|de|da|do|das|dos|e|the|beauty|est[eé]tica|spa)$/i.test(w));
  const use = main.length ? main : words;
  const txt = use.length > 1 ? use[0][0] + use[1][0] : (use[0] || 'S').slice(0, 2);
  return txt.toUpperCase();
}

/**
 * Placeholder for the customer (salon) logo until the salon uploads its own:
 * a rounded badge with the salon's initials in its theme colors (SVG data URL).
 */
export function placeholderLogo(name, branding = {}) {
  const b = { ...SYSTEM_BRANDING, ...branding };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b.primary_color}"/><stop offset="1" stop-color="${b.accent_color}"/></linearGradient></defs>
<rect width="256" height="256" rx="64" fill="url(#g)"/>
<text x="128" y="128" dy=".35em" text-anchor="middle" font-family="Montserrat, Segoe UI, Roboto, Arial, sans-serif" font-size="104" font-weight="700" fill="#fff">${initials(name)}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Logo of a salon: its own (or the platform default), else the initials placeholder. */
export const logoOf = (t) => t?.branding?.logo || (t ? placeholderLogo(t.name, t.branding) : SYSTEM_LOGO);

/** True when the salon's plan includes a feature (logo, theme, promotions, gifts, assessment, reports, custom_domain...). */
export const hasFeature = (t, f) => !!t?.plan?.features?.includes(f);

export function TenantProvider({ children }) {
  const [tenant, setTenantState] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | none

  /** Loads a salon by slug and makes it current; returns the salon, or null when it doesn't exist. */
  const select = useCallback(async (slug) => {
    try {
      const t = await api(`/public/tenants/${encodeURIComponent(slug)}`, { tenant: '' });
      setApiTenant(t.id);
      localStorage.setItem(KEY, t.id);
      applyBranding(t);
      setTenantState(t);
      setStatus('ready');
      return t;
    } catch {
      return null;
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
