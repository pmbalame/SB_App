import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { LiveIndicator } from './ui';

export default function Layout({ items, subtitle }) {
  const { user, logout } = useAuth();
  const brand = (
    <div className="brand">
      <img src="/logo-mark.png" alt="" />
      <div><b className="gold-text">Lina Romana</b><span>{subtitle}</span></div>
    </div>
  );
  return (
    <div className="shell">
      <aside className="sidebar">
        {brand}
        <nav className="nav">
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}><span className="ico">{it.icon}</span>{it.label}</NavLink>
          ))}
        </nav>
        <div className="foot stack">
          <LiveIndicator />
          <div className="small"><b>{user.name}</b><div className="muted">{user.phone}</div></div>
          <button className="btn sm block" onClick={logout}>Terminar sessão</button>
        </div>
      </aside>
      <div className="grow" style={{ minWidth: 0 }}>
        <header className="topbar">
          {brand}
          <div className="row"><LiveIndicator /><button className="btn sm ghost" onClick={logout}>Sair</button></div>
        </header>
        <main className="main"><Outlet /></main>
        <nav className="bottom-nav">
          {items.filter((i) => !i.desktopOnly).map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}><span className="ico">{it.icon}</span>{it.short || it.label}</NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
