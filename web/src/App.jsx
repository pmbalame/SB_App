// Salon app: picks the navigation and routes for the signed-in role.
//   client  -> book, history, offers, profile
//   counter -> walk-in booking ("Balcão") and today's list
//   manager -> dashboard, agenda, clients, gift cards (no booking)
//   admin   -> everything, incl. reports, prices, promotions, branding, assessment, team, settings/domain
import { useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { enablePush, resumePush } from './push';
import { Capacitor } from '@capacitor/core';
import { isStaff, useAuth } from './auth';
import { useTenant, logoOf } from './tenant';
import { connectRealtime, disconnectRealtime, useRealtime } from './realtime';
import { notify } from './notify';
import { fmtDateTime } from './format';
import { STATUS_MSG } from './pages/client/Home';
import Layout from './components/Layout';
import { Toasts } from './components/ui';
import Login from './pages/Login';
import ClientHome from './pages/client/Home';
import Book from './pages/client/Book';
import History from './pages/client/History';
import Offers from './pages/client/Offers';
import Profile from './pages/client/Profile';
import CounterBook from './pages/counter/CounterBook';
import CounterToday from './pages/counter/CounterToday';
import Dashboard from './pages/admin/Dashboard';
import Agenda from './pages/admin/Agenda';
import Clients from './pages/admin/Clients';
import ClientDetail from './pages/admin/ClientDetail';
import Services from './pages/admin/Services';
import Professionals from './pages/admin/Professionals';
import Reports from './pages/admin/Reports';
import Team from './pages/admin/Team';
import Settings from './pages/admin/Settings';
import Promotions from './pages/admin/Promotions';
import Gifts from './pages/admin/Gifts';
import Branding from './pages/admin/Branding';
import Assessment from './pages/admin/Assessment';
import Billing from './pages/admin/Billing';
import Integrations from './pages/admin/Integrations';
import { hasFeature } from './tenant';
import { UpgradeNotice } from './components/ui';

const CLIENT_NAV = [
  { to: '/', label: 'Início', icon: '◈', end: true },
  { to: '/marcar', label: 'Marcar', icon: '✚' },
  { to: '/ofertas', label: 'Ofertas', icon: '❦' },
  { to: '/historico', label: 'Histórico', icon: '❖' },
  { to: '/perfil', label: 'Perfil', icon: '◉' },
];
const COUNTER_NAV = [
  { to: '/balcao', label: 'Nova marcação', short: 'Marcar', icon: '✚', end: true },
  { to: '/balcao/hoje', label: 'Marcações de hoje', short: 'Hoje', icon: '▦' },
];
const MANAGER_NAV = [
  { to: '/gestao', label: 'Painel', icon: '◈', end: true },
  { to: '/gestao/agenda', label: 'Agenda', icon: '▦' },
  { to: '/gestao/clientes', label: 'Clientes', icon: '◉' },
  { to: '/gestao/vales', label: 'Vales e prémios', short: 'Vales', icon: '❦', feature: 'gifts' },
];
const ADMIN_NAV = [
  ...MANAGER_NAV,
  { to: '/gestao/relatorios', label: 'Relatórios', icon: '▲', short: 'Relat.' },
  { to: '/gestao/servicos', label: 'Serviços e preços', short: 'Preços', icon: '✦' },
  { to: '/gestao/promocoes', label: 'Promoções', icon: '%', desktopOnly: true, feature: 'promotions' },
  { to: '/gestao/profissionais', label: 'Profissionais', icon: '❀', desktopOnly: true },
  { to: '/gestao/avaliacao', label: 'Avaliação', icon: '★', desktopOnly: true, feature: 'assessment' },
  { to: '/gestao/marca', label: 'Logótipo e cores', icon: '◐', desktopOnly: true },
  { to: '/gestao/utilizadores', label: 'Acessos', icon: '⚿', desktopOnly: true },
  { to: '/gestao/definicoes', label: 'Definições', icon: '⚙', desktopOnly: true },
  { to: '/gestao/integracoes', label: 'Integrações', icon: '⇄', desktopOnly: true, feature: 'api' },
  { to: '/gestao/plano', label: 'Plano e faturação', icon: '◆', desktopOnly: true },
];

/** Renders a page only when the salon's plan includes the feature; otherwise an upgrade notice. */
function Gate({ feature, label, children }) {
  const { tenant } = useTenant();
  return hasFeature(tenant, feature) ? children : <div className="stack" style={{ maxWidth: 640 }}><h1>{label}</h1><UpgradeNotice feature={label} /></div>;
}

export default function App() {
  const { user, loading } = useAuth();
  const { tenant, refresh } = useTenant();

  useEffect(() => {
    if (user) {
      connectRealtime(tenant.id, user);
      // Phones: ask once for notification permission and register for push. Browsers: only when the
      // user taps "Ativar notificações" (bell/profile), because browsers block prompts without a tap.
      if (user.role !== 'counter') (Capacitor.isNativePlatform() ? enablePush() : resumePush()).catch(() => {});
    }
    else disconnectRealtime();
    return disconnectRealtime;
  }, [user, tenant.id]);
  // Branding/settings changed by the salon admin -> reload them on every device.
  useRealtime((event) => event === 'tenant' && refresh());

  if (loading) return <div className="auth-page"><img src={logoOf(tenant)} alt="" width="90" style={{ borderRadius: '50%' }} /></div>;
  if (!user) return <Login />;

  return (
    <>
      <Toasts />
      <PushNavigator />
      {user.role === 'counter' ? (
        <Routes>
          <Route path="/balcao" element={<Layout items={COUNTER_NAV} subtitle="BALCÃO" />}>
            <Route index element={<CounterBook />} />
            <Route path="hoje" element={<CounterToday />} />
          </Route>
          <Route path="*" element={<Navigate to="/balcao" replace />} />
        </Routes>
      ) : isStaff(user) ? (
        <Routes>
          <Route path="/gestao" element={<Layout items={user.role === 'admin' ? ADMIN_NAV : MANAGER_NAV} subtitle="GESTÃO" />}>
            <Route index element={<Dashboard />} />
            <Route path="agenda" element={<Agenda />} />
            <Route path="clientes" element={<Clients />} />
            <Route path="clientes/:id" element={<ClientDetail />} />
            <Route path="vales" element={<Gate feature="gifts" label="Vales-oferta e recompensas"><Gifts /></Gate>} />
            {user.role === 'admin' && (
              <>
                <Route path="relatorios" element={<Reports />} />
                <Route path="servicos" element={<Services />} />
                <Route path="promocoes" element={<Gate feature="promotions" label="Promoções"><Promotions /></Gate>} />
                <Route path="profissionais" element={<Professionals />} />
                <Route path="avaliacao" element={<Gate feature="assessment" label="Questionário de avaliação"><Assessment /></Gate>} />
                <Route path="marca" element={<Branding />} />
                <Route path="utilizadores" element={<Team />} />
                <Route path="definicoes" element={<Settings />} />
                <Route path="integracoes" element={<Gate feature="api" label="Integrações"><Integrations /></Gate>} />
                <Route path="plano" element={<Billing />} />
              </>
            )}
          </Route>
          <Route path="*" element={<Navigate to="/gestao" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route element={<><ClientNotifier /><Layout items={CLIENT_NAV} subtitle={tenant.branding.tagline || 'SALÃO DE BELEZA'} /></>}>
            <Route index element={<ClientHome />} />
            <Route path="marcar" element={<Book />} />
            <Route path="ofertas" element={<Offers />} />
            <Route path="historico" element={<History />} />
            <Route path="perfil" element={<Profile />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </>
  );
}

/** Opens the screen a tapped push notification points to (event sent by push.js / the service worker). */
function PushNavigator() {
  const navigate = useNavigate();
  useEffect(() => {
    const f = (e) => navigate(e.detail);
    window.addEventListener('sb:navigate', f);
    return () => window.removeEventListener('sb:navigate', f);
  }, [navigate]);
  return null;
}

/** Tells the client when the salon changes the status of one of their bookings. */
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
