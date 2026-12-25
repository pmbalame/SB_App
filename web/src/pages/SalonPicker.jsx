import { useEffect, useState } from 'react';
import { api } from '../api';
import { useTenant } from '../tenant';
import { slugify } from '../format';
import { ErrorBox, Field, PoweredBy } from '../components/ui';

/** Shown when no salon is known: enter the salon code, or register a new salon (if the platform allows). */
export default function SalonPicker() {
  const { select } = useTenant();
  const [platform, setPlatform] = useState(null);
  const [code, setCode] = useState('');
  const [mode, setMode] = useState('pick');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ salon_name: '', slug: '', owner_name: '', phone: '', email: '', password: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { api('/public/platform', { tenant: '' }).then(setPlatform).catch(() => setPlatform({})); }, []);

  /** Opens the salon with the typed code. */
  const pick = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    if (!(await select(slugify(code)))) setError('Não encontrámos nenhum salão com este código.');
    setBusy(false);
  };
  /** Creates a new salon (trial) and opens it. */
  const signup = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const r = await api('/public/signup', { method: 'POST', tenant: '', body: { ...f, slug: f.slug || slugify(f.salon_name) } });
      await select(r.tenant_id);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="auth-page">
      {mode === 'pick' ? (
        <form className="auth-box stack" onSubmit={pick}>
          <img src="/logo.svg" alt="" width="96" height="96" style={{ margin: '0 auto' }} />
          <h1 className="center gold-text">{platform?.app_name || 'Stay+ Salon'}</h1>
          <p className="muted center small">Indique o código do seu salão (está no cartão ou na mensagem que recebeu do salão).</p>
          <Field label="Código do salão"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ex.: meu-salao" required autoFocus /></Field>
          <ErrorBox error={error} />
          <button className="btn primary block" disabled={busy}>Continuar</button>
          {platform?.allow_self_signup && <button type="button" className="btn ghost block" onClick={() => setMode('signup')}>Registar o meu salão</button>}
          <PoweredBy by={{ name: platform?.company_name, url: platform?.company_url }} />
        </form>
      ) : (
        <form className="auth-box stack" onSubmit={signup}>
          <h1 className="center">Registar salão</h1>
          <p className="muted small center">Experimente grátis durante {platform?.trial_days || 30} dias.</p>
          <Field label="Nome do salão"><input value={f.salon_name} onChange={set('salon_name')} required /></Field>
          <Field label="Código (endereço) do salão"><input value={f.slug || slugify(f.salon_name)} onChange={set('slug')} /></Field>
          <Field label="O seu nome"><input value={f.owner_name} onChange={set('owner_name')} required /></Field>
          <Field label="Telefone (para entrar)"><input type="tel" value={f.phone} onChange={set('phone')} required /></Field>
          <Field label="Email"><input type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Palavra-passe"><input type="password" value={f.password} onChange={set('password')} minLength={6} required /></Field>
          <ErrorBox error={error} />
          <button className="btn primary block" disabled={busy}>{busy ? 'A criar…' : 'Criar salão'}</button>
          <button type="button" className="btn ghost block" onClick={() => setMode('pick')}>← Voltar</button>
          <PoweredBy by={{ name: platform?.company_name, url: platform?.company_url }} />
        </form>
      )}
    </div>
  );
}
