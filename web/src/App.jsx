import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { isStaff, useAuth } from './auth';
import { connectRealtime, disconnectRealtime } from './realtime';
import { askNotificationPermission, notify } from './notify';
import { useRealtime } from './realtime';
import { fmtDateTime } from './format';
import { STATUS_MSG } from './pages/client/Home';
import Layout from './components/Layout';
import { Toasts } from './components/ui';
import Login from './pages/Login';
import ClientHome from './pages/client/Home';
import Book from './pages/client/Book';
import History from './pages/client/History';
import Profile from './pages/client/Profile';
import Dashboard from './pages/admin/Dashboard';
import Agenda from './pages/admin/Agenda';
import Clients from './pages/admin/Clients';
import ClientDetail from './pages/admin/ClientDetail';
import Services from './pages/admin/Services';
import Professionals from './pages/admin/Professionals';
import Reports from './pages/admin/Reports';
import Team from './pages/admin/Team';
import Settings from './pages/admin/Settings';

const CLIENT_NAV = [
  { to: '/', label: 'Início', icon: '◈', end: true },
  { to: '/marcar', label: 'Marcar', icon: '✚' },
  { to: '/historico', label: 'Histórico', icon: '❖' },
  { to: '/perfil', label: 'Perfil', icon: '◉' },
];
const STAFF_NAV = [
  { to: '/gestao', label: 'Painel', icon: '◈', end: true },
  { to: '/gestao/agenda', label: 'Agenda', icon: '▦' },
  { to: '/gestao/clientes', label: 'Clientes', icon: '◉' },
];
const ADMIN_NAV = [
  ...STAFF_NAV,
  { to: '/gestao/relatorios', label: 'Relatórios', icon: '▲', short: 'Relat.' },
  { to: '/gestao/servicos', label: 'Serviços', icon: '✦' },
  { to: '/gestao/profissionais', label: 'Profissionais', icon: '❀', short: 'Equipa' },
  { to: '/gestao/utilizadores', label: 'Acessos', icon: '⚿', desktopOnly: true },
  { to: '/gestao/definicoes', label: 'Definições', icon: '⚙', desktopOnly: true },
];

export default function App() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (user) { connectRealtime(); askNotificationPermission(); }
    else disconnectRealtime();
  }, [user]);

  if (loading) return <div className="auth-page"><img src="/logo-mark.png" alt="" width="90" style={{ borderRadius: '50%' }} /></div>;
  if (!user) return <Login />;

  return (
    <>
      <Toasts />
      {isStaff(user) ? (
        <Routes>
          <Route path="/gestao" element={<Layout items={user.role === 'admin' ? ADMIN_NAV : STAFF_NAV} subtitle="GESTÃO" />}>
            <Route index element={<Dashboard />} />
            <Route path="agenda" element={<Agenda />} />
            <Route path="clientes" element={<Clients />} />
            <Route path="clientes/:id" element={<ClientDetail />} />
            {user.role === 'admin' && (
              <>
                <Route path="relatorios" element={<Reports />} />
                <Route path="servicos" element={<Services />} />
                <Route path="profissionais" element={<Professionals />} />
                <Route path="utilizadores" element={<Team />} />
                <Route path="definicoes" element={<Settings />} />
              </>
            )}
          </Route>
          <Route path="*" element={<Navigate to="/gestao" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route element={<><ClientNotifier /><Layout items={CLIENT_NAV} subtitle="ESTÉTICA" /></>}>
            <Route index element={<ClientHome />} />
            <Route path="marcar" element={<Book />} />
            <Route path="historico" element={<History />} />
            <Route path="perfil" element={<Profile />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </>
  );
}

/** Avisa a cliente quando o salão altera o estado de uma marcação sua. */
function ClientNotifier() {
  const { user } = useAuth();
  useRealtime((event, p) => {
    if (event !== 'appointment' || p.event !== 'updated') return;
    const a = p.appointment;
    if (a.client_id !== user.id || !STATUS_MSG[a.status]) return;
    notify(STATUS_MSG[a.status], `${a.service_name} · ${fmtDateTime(a.start_at)}`);
  });
  return null;
}
