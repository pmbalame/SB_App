import { lazy, Suspense, useState } from 'react';
import { useAuth } from '../auth';
import { logoOf, useTenant } from '../tenant';
import { ErrorBox, Field, PoweredBy } from '../components/ui';
import Ads from '../components/Ads';

// Offline demo build only (the import is dropped from normal builds).
const DemoPanel = import.meta.env.VITE_DEMO === 'true' ? lazy(() => import('../demo/DemoPanel')) : null;

/** Salon login / client registration screen, branded with the salon's logo and name. */
export default function Login() {
  const { login } = useAuth();
  const { tenant, clear } = useTenant();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', phone: '', email: '', password: '', birthdate: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  /** Sends the form to /auth/login or /auth/register. */
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(mode === 'login' ? 'login' : 'register', f); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="auth-page">
      <form className="auth-box stack" onSubmit={submit}>
        <img className="logo" src={logoOf(tenant)} alt={tenant.name} />
        <h1 className="center gold-text" style={{ marginBottom: 0 }}>{tenant.name}</h1>
        <div className="tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Entrar</button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Criar conta</button>
        </div>
        {mode === 'register' && <Field label="Nome completo"><input value={f.name} onChange={set('name')} required autoComplete="name" /></Field>}
        <Field label={mode === 'login' ? 'Telefone (ou utilizador)' : 'Telefone'}>
          <input type={mode === 'login' ? 'text' : 'tel'} value={f.phone} onChange={set('phone')} required placeholder="84 123 4567" autoComplete="username" />
        </Field>
        {mode === 'register' && (
          <>
            <Field label="Email (opcional)"><input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field>
            <Field label="Data de nascimento (opcional)"><input type="date" value={f.birthdate} onChange={set('birthdate')} /></Field>
          </>
        )}
        <Field label="Palavra-passe">
          <input type="password" value={f.password} onChange={set('password')} required minLength={mode === 'register' ? 6 : undefined}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn primary block" disabled={busy}>{busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
        {mode === 'register' && (
          <p className="small muted center">Já foi atendida no salão? Use o mesmo número de telefone para ver todo o seu histórico.</p>
        )}
        {!import.meta.env.VITE_LOCK_TENANT && (
          <button type="button" className="btn ghost sm block" onClick={clear}>Outro salão?</button>
        )}
        {DemoPanel && mode === 'login' && <Suspense fallback={null}><DemoPanel onPick={(phone, password) => setF({ ...f, phone, password })} /></Suspense>}
        <Ads placement="login" />
        <PoweredBy by={tenant.powered_by} />
      </form>
    </div>
  );
}
