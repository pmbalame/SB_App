import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { ErrorBox, Field, PoweredBy } from '../../components/ui';
import { useTenant } from '../../tenant';
import { enablePush, pushPermission } from '../../push';

/** Client profile: personal data and password change. */
export default function Profile() {
  const { user, setUser, logout } = useAuth();
  const { tenant } = useTenant();
  const [f, setF] = useState({ name: user.name, email: user.email || '', birthdate: user.birthdate || '', current_password: '', new_password: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setError('');
    try {
      setUser(await api('/auth/me', { method: 'PUT', body: f }));
      setF({ ...f, current_password: '', new_password: '' });
      setMsg('Dados guardados.');
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="stack" style={{ maxWidth: 520 }}>
    <form className="stack" onSubmit={save}>
      <h1>O meu perfil</h1>
      <div className="card stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Telefone"><input value={user.phone} disabled /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Data de nascimento"><input type="date" value={f.birthdate} onChange={set('birthdate')} /></Field>
      </div>
      <div className="card stack">
        <h3>Alterar palavra-passe</h3>
        <Field label="Palavra-passe atual"><input type="password" value={f.current_password} onChange={set('current_password')} autoComplete="current-password" /></Field>
        <Field label="Nova palavra-passe"><input type="password" value={f.new_password} onChange={set('new_password')} autoComplete="new-password" /></Field>
      </div>
      <ErrorBox error={error} />
      {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
      <div className="row">
        <button className="btn primary">Guardar</button>
        <button type="button" className="btn ghost" onClick={logout}>Terminar sessão</button>
      </div>
    </form>
    <NotificationPrefs />
    <PoweredBy by={tenant.powered_by} />
    </div>
  );
}

/** Notification settings of this client: push on this device, reminders, salon promotions. */
function NotificationPrefs() {
  const { user, setUser } = useAuth();
  const [perm, setPerm] = useState('unsupported');
  const prefs = user.notify_prefs || { push: true, promos: true, reminders: true };
  useEffect(() => { pushPermission().then(setPerm); }, []);
  /** Saves one preference. */
  const toggle = async (k) => {
    const r = await api('/notifications/prefs', { method: 'PUT', body: { [k]: !prefs[k] } });
    setUser({ ...user, notify_prefs: r });
  };
  return (
    <div className="card stack">
      <h2>Notificações</h2>
      {perm === 'prompt' && <button type="button" className="btn primary" onClick={async () => setPerm(await enablePush())}>Ativar notificações neste telemóvel</button>}
      {perm === 'granted' && <div className="small" style={{ color: 'var(--ok)' }}>✓ Notificações ativas neste dispositivo</div>}
      {perm === 'denied' && <div className="small muted">Bloqueadas nas definições do telemóvel/navegador. Ative-as aí para receber avisos.</div>}
      {perm === 'unsupported' && <div className="small muted">Este navegador não recebe notificações. Instale a app para as receber.</div>}
      <label className="row small"><input type="checkbox" checked={prefs.reminders !== false} onChange={() => toggle('reminders')} /> Lembretes antes das marcações</label>
      <label className="row small"><input type="checkbox" checked={prefs.promos !== false} onChange={() => toggle('promos')} /> Promoções e novidades do salão</label>
      <label className="row small"><input type="checkbox" checked={prefs.push !== false} onChange={() => toggle('push')} /> Avisos no telemóvel</label>
      <span className="small muted">Desligado, os avisos ficam só na caixa de alertas 🔔.</span>
    </div>
  );
}
