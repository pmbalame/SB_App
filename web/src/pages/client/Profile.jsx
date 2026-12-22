import { useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { ErrorBox, Field, PoweredBy } from '../../components/ui';
import { useTenant } from '../../tenant';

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
    <form className="stack" onSubmit={save} style={{ maxWidth: 520 }}>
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
      <PoweredBy by={tenant.powered_by} />
    </form>
  );
}
