// SaaS owner console at /plataforma: salons (create, suspend, plan), domain mappings and
// platform-wide settings (app name, base domain, public URL, self-signup).
import { useEffect, useState } from 'react';
import { onIdTokenChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { api } from '../../api';
import { firebase } from '../../firebase';
import { fmtDate } from '../../format';
import { ErrorBox, Field, Modal, Toasts, useLoad } from '../../components/ui';

export default function PlatformApp() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [tab, setTab] = useState('tenants');

  // Restores a super-admin session (other sessions are ignored here).
  useEffect(() => {
    let unsub = () => {};
    firebase().then(({ auth }) => {
      unsub = onIdTokenChanged(auth, async (u) => {
        const claims = u ? (await u.getIdTokenResult()).claims : {};
        setUser(claims.role === 'superadmin' ? await api('/platform/me').catch(() => null) : null);
      });
    });
    return () => unsub();
  }, []);
  const logout = async () => { const { auth } = await firebase(); await signOut(auth); };

  if (user === undefined) return <div className="auth-page"><div className="spinner" /></div>;
  if (!user) return <PlatformLogin onLogin={setUser} />;
  return (
    <div className="main" style={{ maxWidth: 1100, margin: '0 auto' }}>
      <Toasts />
      <div className="row between">
        <h1 style={{ margin: 0 }}>Plataforma</h1>
        <div className="row"><span className="small muted">{user.email}</span><button className="btn sm" onClick={logout}>Sair</button></div>
      </div>
      <div className="tabs" style={{ margin: '1rem 0' }}>
        {[['tenants', 'Salões'], ['domains', 'Domínios'], ['config', 'Configuração']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'tenants' && <Tenants />}
      {tab === 'domains' && <Domains />}
      {tab === 'config' && <Config />}
    </div>
  );
}

/** Super-admin login (email + password). */
function PlatformLogin({ onLogin }) {
  const [f, setF] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setError('');
    try {
      const r = await api('/platform/login', { method: 'POST', body: f, tenant: '' });
      const { auth } = await firebase();
      await signInWithCustomToken(auth, r.token);
      onLogin(r.user);
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="auth-page">
      <form className="auth-box stack" onSubmit={submit}>
        <h1 className="center">Administração da plataforma</h1>
        <Field label="Email"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
        <Field label="Palavra-passe"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Field>
        <ErrorBox error={error} />
        <button className="btn primary block">Entrar</button>
      </form>
    </div>
  );
}

/** Salon list with status/plan controls and a "new salon" form. */
function Tenants() {
  const { data, error, reload } = useLoad(() => api('/platform/tenants'));
  const [creating, setCreating] = useState(false);
  const setStatus = async (t, status) => { await api(`/platform/tenants/${t.id}`, { method: 'PUT', body: { status } }); reload(); };
  const setPlan = async (t, plan) => { await api(`/platform/tenants/${t.id}`, { method: 'PUT', body: { plan } }); reload(); };
  return (
    <div className="stack">
      <div className="row between"><span className="muted small">{data?.length || 0} salões</span><button className="btn primary" onClick={() => setCreating(true)}>+ Novo salão</button></div>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Salão</th><th>Código</th><th>Plano</th><th>Domínio</th><th>Criado</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(data || []).map((t) => (
              <tr key={t.id}>
                <td className="row" style={{ flexWrap: 'nowrap' }}>{t.logo && <img src={t.logo} alt="" width="28" height="28" style={{ borderRadius: '50%' }} />}<b>{t.name}</b></td>
                <td><a href={`/s/${t.id}`} target="_blank" rel="noreferrer">{t.id}</a></td>
                <td>
                  <select value={t.plan} onChange={(e) => setPlan(t, e.target.value)} style={{ width: 'auto' }}>
                    {['trial', 'basic', 'pro'].map((p) => <option key={p}>{p}</option>)}
                  </select>
                  {t.plan === 'trial' && t.trial_ends && <div className="small muted">até {fmtDate(t.trial_ends)}</div>}
                </td>
                <td className="small">{t.custom_domain ? `${t.custom_domain} ${t.domain_verified ? '✓' : '(pedido)'}` : '—'}</td>
                <td className="small">{t.created_at ? fmtDate(t.created_at) : ''}</td>
                <td>{t.status === 'suspended' ? <span style={{ color: 'var(--danger)' }}>Suspenso</span> : 'Ativo'}</td>
                <td>{t.status === 'suspended'
                  ? <button className="btn sm" onClick={() => setStatus(t, 'active')}>Reativar</button>
                  : <button className="btn sm ghost danger" onClick={() => confirm(`Suspender ${t.name}?`) && setStatus(t, 'suspended')}>Suspender</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">Abrir o código de um salão entra como suporte (administração) nesse salão.</p>
      {creating && <NewTenant onClose={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
    </div>
  );
}

/** Creates a salon with its owner account and the walk-in counter account. */
function NewTenant({ onClose, onSaved }) {
  const [f, setF] = useState({ name: '', slug: '', plan: 'trial', currency: '', owner: { name: '', phone: '', email: '', password: '' }, counter_password: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setO = (k) => (e) => setF({ ...f, owner: { ...f.owner, [k]: e.target.value } });
  const save = async () => { try { await api('/platform/tenants', { method: 'POST', body: f }); onSaved(); } catch (e) { setError(e.message); } };
  return (
    <Modal title="Novo salão" onClose={onClose}>
      <div className="stack">
        <Field label="Nome do salão"><input value={f.name} onChange={set('name')} /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Código (opcional)"><input value={f.slug} onChange={set('slug')} placeholder="gerado do nome" /></Field>
          <Field label="Plano"><select value={f.plan} onChange={set('plan')}>{['trial', 'basic', 'pro'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        </div>
        <h3>Administração do salão</h3>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Nome"><input value={f.owner.name} onChange={setO('name')} /></Field>
          <Field label="Telefone (login)"><input value={f.owner.phone} onChange={setO('phone')} /></Field>
          <Field label="Email"><input value={f.owner.email} onChange={setO('email')} /></Field>
          <Field label="Palavra-passe"><input type="password" value={f.owner.password} onChange={setO('password')} /></Field>
        </div>
        <Field label="Palavra-passe do balcão (utilizador “balcao”; vazio = igual à da administração)">
          <input type="password" value={f.counter_password} onChange={set('counter_password')} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Criar salão</button>
      </div>
    </Modal>
  );
}

/** Custom domain mappings (host -> salon) and pending requests from salons. */
function Domains() {
  const domains = useLoad(() => api('/platform/domains'));
  const tenants = useLoad(() => api('/platform/tenants'));
  const [f, setF] = useState({ host: '', tenant_id: '' });
  const [error, setError] = useState('');
  const pending = (tenants.data || []).filter((t) => t.custom_domain && !t.domain_verified);
  const add = async (body) => {
    setError('');
    try { await api('/platform/domains', { method: 'POST', body }); setF({ host: '', tenant_id: '' }); domains.reload(); tenants.reload(); }
    catch (e) { setError(e.message); }
  };
  const remove = async (h) => { if (confirm(`Remover ${h}?`)) { await api(`/platform/domains/${h}`, { method: 'DELETE' }); domains.reload(); tenants.reload(); } };
  return (
    <div className="stack">
      {pending.length > 0 && (
        <div className="card gold stack">
          <h3>Pedidos de domínio</h3>
          {pending.map((t) => (
            <div key={t.id} className="row between">
              <span><b>{t.custom_domain}</b> → {t.name}</span>
              <button className="btn sm primary" onClick={() => add({ host: t.custom_domain, tenant_id: t.id })}>Ativar</button>
            </div>
          ))}
        </div>
      )}
      <div className="card stack">
        <h3>Associar domínio</h3>
        <div className="row">
          <input placeholder="www.salao.co.mz" value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} style={{ flex: 2 }} />
          <select value={f.tenant_id} onChange={(e) => setF({ ...f, tenant_id: e.target.value })} style={{ flex: 1 }}>
            <option value="">Salão…</option>
            {(tenants.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button className="btn primary" disabled={!f.host || !f.tenant_id} onClick={() => add(f)}>Associar</button>
        </div>
        <ErrorBox error={error} />
        <p className="small muted">Depois de associar, adicione o mesmo domínio em Firebase Console → Hosting → “Adicionar domínio personalizado” e peça ao salão para criar os registos DNS indicados. O certificado HTTPS é emitido automaticamente.</p>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Domínio</th><th>Salão</th><th /></tr></thead>
          <tbody>{(domains.data || []).map((d) => (
            <tr key={d.id}><td>{d.id}</td><td>{d.tenant_id}</td><td><button className="btn sm ghost danger" onClick={() => remove(d.id)}>Remover</button></td></tr>
          ))}</tbody>
        </table>
        {domains.data && !domains.data.length && <div className="empty">Nenhum domínio associado.</div>}
      </div>
    </div>
  );
}

/** Platform-wide configuration: name, base domain for subdomains, public URL, signup policy and defaults. */
function Config() {
  const { data, error } = useLoad(() => api('/platform/config'));
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const v = f || data;
  if (!v) return <ErrorBox error={error} />;
  const set = (k) => (e) => { setF({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setMsg(''); };
  const save = async () => { try { setF(await api('/platform/config', { method: 'PUT', body: v })); setMsg('Guardado.'); } catch (e) { setMsg(e.message); } };
  return (
    <div className="card stack" style={{ maxWidth: 640 }}>
      <Field label="Nome da aplicação"><input value={v.app_name} onChange={set('app_name')} /></Field>
      <Field label="Endereço público da aplicação (ex.: https://sbapp.web.app)"><input value={v.app_url} onChange={set('app_url')} /></Field>
      <Field label="Domínio base para subdomínios (ex.: sbapp.co.mz → salao.sbapp.co.mz)"><input value={v.base_domain} onChange={set('base_domain')} /></Field>
      <Field label="Email de suporte"><input value={v.support_email} onChange={set('support_email')} /></Field>
      <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Field label="Moeda por omissão"><input value={v.default_currency} onChange={set('default_currency')} /></Field>
        <Field label="Fuso horário por omissão"><input value={v.default_timezone} onChange={set('default_timezone')} /></Field>
        <Field label="Dias de experiência"><input type="number" value={v.trial_days} onChange={set('trial_days')} /></Field>
      </div>
      <label className="row small"><input type="checkbox" checked={!!v.allow_self_signup} onChange={set('allow_self_signup')} /> Permitir que novos salões se registem sozinhos</label>
      {msg && <div className="small">{msg}</div>}
      <button className="btn primary" onClick={save}>Guardar</button>
    </div>
  );
}
