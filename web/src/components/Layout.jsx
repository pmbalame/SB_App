import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { hasFeature, logoOf, useTenant } from '../tenant';
import { LiveIndicator, PoweredBy } from './ui';
import Bell from './Bell';

/**
 * App frame: sidebar on desktop, top bar + bottom navigation on phones. Shows the salon's logo/name.
 * Items with a `feature` the salon's plan lacks show a lock (the page explains how to upgrade).
 */
export default function Layout({ items, subtitle }) {
  const { user, logout } = useAuth();
  const { tenant } = useTenant();
  const [more, setMore] = useState(false);
  const extra = items.filter((i) => i.desktopOnly);
  const lock = (it) => (it.feature && !hasFeature(tenant, it.feature) ? <span className="lock">🔒</span> : null);
  const brand = (
    <div className="brand">
      <img src={logoOf(tenant)} alt="" />
      <div><b className="gold-text">{tenant.name}</b><span>{subtitle}</span></div>
    </div>
  );
  return (
    <div className="shell">
      <aside className="sidebar">
        {brand}
        <nav className="nav">
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}><span className="ico">{it.icon}</span>{it.label}{lock(it)}</NavLink>
          ))}
        </nav>
        <div className="foot stack">
          <div className="row between"><LiveIndicator />{user.role !== 'counter' && <Bell />}</div>
          <div className="small"><b>{user.name}</b><div className="muted">{user.phone}</div></div>
          <button className="btn sm block" onClick={logout}>Terminar sessão</button>
          <PoweredBy by={tenant.powered_by} />
        </div>
      </aside>
      <div className="grow" style={{ minWidth: 0 }}>
        <header className="topbar">
          {brand}
          <div className="row">{user.role !== 'counter' && <Bell />}<LiveIndicator /><button className="btn sm ghost" onClick={logout}>Sair</button></div>
        </header>
        <main className="main"><Outlet /></main>
        <nav className="bottom-nav">
          {items.filter((i) => !i.desktopOnly).map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}><span className="ico">{it.icon}</span>{it.short || it.label}</NavLink>
          ))}
          {extra.length > 0 && <a href="#mais" onClick={(e) => { e.preventDefault(); setMore(!more); }}><span className="ico">⋯</span>Mais</a>}
        </nav>
        {more && (
          <div className="more-sheet" onClick={() => setMore(false)}>
            <nav className="card nav" onClick={(e) => e.stopPropagation()}>
              {extra.map((it) => (
                <NavLink key={it.to} to={it.to} onClick={() => setMore(false)}><span className="ico">{it.icon}</span>{it.label}{lock(it)}</NavLink>
              ))}
            </nav>
          </div>
        )}
      </div>
    </div>
  );
}
