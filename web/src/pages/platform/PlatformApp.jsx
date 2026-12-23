// SaaS owner console at /plataforma: salons (create, suspend, plan), plans & prices, invoices,
// system theme, domain mappings and platform-wide settings (app name, base domain, public URL, self-signup).
import { useEffect, useState } from 'react';
import { onIdTokenChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { api } from '../../api';
import { firebase } from '../../firebase';
import { fmtDate } from '../../format';
import { applyBranding, placeholderLogo } from '../../tenant';
import { fee, planPrice } from '../admin/Billing';
import { ErrorBox, Field, Modal, PoweredBy, resizeImage, Toasts, useLoad } from '../../components/ui';

const PLAN_OPTIONS = [['trial', 'Experiência'], ['basic', 'Básico'], ['professional', 'Profissional'], ['premium', 'Premium']];
const BILLING = { trial: 'Experiência', active: 'Em dia', unpaid: 'Por pagar', overdue: 'Em atraso' };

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

  useEffect(() => applyBranding(null), []); // the console always uses the system theme

  if (user === undefined) return <div className="auth-page"><div className="spinner" /></div>;
  if (!user) return <PlatformLogin onLogin={setUser} />;
  return (
    <div className="main" style={{ maxWidth: 1100, margin: '0 auto' }}>
      <Toasts />
      <div className="row between">
        <div><h1 style={{ margin: 0 }}>Plataforma</h1><PoweredBy /></div>
        <div className="row"><span className="small muted">{user.email}</span><button className="btn sm" onClick={logout}>Sair</button></div>
      </div>
      <div className="tabs" style={{ margin: '1rem 0' }}>
        {[['tenants', 'Salões'], ['plans', 'Planos'], ['invoices', 'Faturação'], ['theme', 'Tema do sistema'], ['domains', 'Domínios'], ['config', 'Configuração']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'tenants' && <Tenants />}
      {tab === 'plans' && <Plans />}
      {tab === 'invoices' && <Invoices />}
      {tab === 'theme' && <SystemTheme />}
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
        <PoweredBy />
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
  const requests = (data || []).filter((t) => t.upgrade_request);
  return (
    <div className="stack">
      <div className="row between"><span className="muted small">{data?.length || 0} salões</span><button className="btn primary" onClick={() => setCreating(true)}>+ Novo salão</button></div>
      <ErrorBox error={error} />
      {requests.length > 0 && (
        <div className="card gold stack">
          <h3>Pedidos de mudança de plano</h3>
          {requests.map((t) => (
            <div key={t.id} className="row between">
              <span><b>{t.name}</b> pede <b>{t.upgrade_request.plan_name}</b>{t.upgrade_request.note && <span className="small muted"> — “{t.upgrade_request.note}”</span>}</span>
              <span className="small muted">Emita a fatura em “Faturação”; ao registar o pagamento o plano fica ativo.</span>
            </div>
          ))}
        </div>
      )}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Salão</th><th>Código</th><th>Plano</th><th>Pagamento</th><th>Domínio</th><th>Criado</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(data || []).map((t) => (
              <tr key={t.id}>
                <td className="row" style={{ flexWrap: 'nowrap' }}><img src={t.logo || placeholderLogo(t.name)} alt="" width="28" height="28" style={{ borderRadius: 8, objectFit: 'cover' }} /><b>{t.name}</b></td>
                <td><a href={`/s/${t.id}`} target="_blank" rel="noreferrer">{t.id}</a></td>
                <td>
                  <select value={t.plan === 'pro' ? 'professional' : t.plan} onChange={(e) => setPlan(t, e.target.value)} style={{ width: 'auto' }}>
                    {PLAN_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  {t.plan === 'trial' && t.trial_ends && <div className="small muted">até {fmtDate(t.trial_ends)}</div>}
                </td>
                <td><span className={`badge ${t.billing_status}`}>{BILLING[t.billing_status]}</span>{t.paid_until && <div className="small muted">até {fmtDate(t.paid_until)}</div>}</td>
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
          <Field label="Plano"><select value={f.plan} onChange={set('plan')}>{PLAN_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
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
      <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Field label="Empresa (Powered by …)"><input value={v.company_name} onChange={set('company_name')} /></Field>
        <Field label="Site da empresa"><input value={v.company_url} onChange={set('company_url')} placeholder="https://" /></Field>
      </div>
      <Field label="Endereço público da aplicação (ex.: https://stayplus-salon.web.app)"><input value={v.app_url} onChange={set('app_url')} /></Field>
      <Field label="Domínio base para subdomínios (ex.: stayplus.co.mz → salao.stayplus.co.mz)"><input value={v.base_domain} onChange={set('base_domain')} /></Field>
      <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Field label="Email de suporte / pagamentos"><input value={v.support_email} onChange={set('support_email')} /></Field>
        <Field label="Telefone de suporte / pagamentos"><input value={v.support_phone} onChange={set('support_phone')} /></Field>
      </div>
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

/** Saves a partial platform config (shared by the Plans and Theme tabs). */
const saveConfig = (patch) => api('/platform/config', { method: 'PUT', body: patch });

/** Plan catalog: prices (implementation fee / yearly fee), features and limits of each plan. */
function Plans() {
  const { data, error } = useLoad(() => api('/platform/config'));
  const [plans, setPlans] = useState(null);
  const [cur, setCur] = useState(null);
  const [msg, setMsg] = useState('');
  if (!data) return <ErrorBox error={error} />;
  const p = plans || data.plans;
  const currency = cur ?? data.billing_currency;
  const upd = (k, patch) => { setPlans({ ...p, [k]: { ...p[k], ...patch } }); setMsg(''); };
  const toggle = (k, f) => upd(k, { features: p[k].features.includes(f) ? p[k].features.filter((x) => x !== f) : [...p[k].features, f] });
  const save = async () => { try { await saveConfig({ plans: p, billing_currency: currency }); setMsg('Planos guardados. Os salões veem as alterações dentro de 1 minuto.'); } catch (e) { setMsg(e.message); } };
  return (
    <div className="stack">
      <div className="row"><Field label="Moeda de faturação"><input value={currency} onChange={(e) => setCur(e.target.value.toUpperCase())} maxLength={3} style={{ width: 90 }} /></Field>
        <p className="small muted grow">Valor 0 = sem essa cobrança. Limites 0 = ilimitado. Salões em “Experiência” têm as funcionalidades do Profissional até ao fim do período e depois passam ao Básico.</p></div>
      <div className="plans">
        {Object.entries(p).map(([k, plan]) => (
          <div key={k} className="card plan-card">
            <Field label="Nome"><input value={plan.name} onChange={(e) => upd(k, { name: e.target.value })} /></Field>
            <Field label="Descrição"><textarea rows={2} value={plan.description} onChange={(e) => upd(k, { description: e.target.value })} /></Field>
            <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="Implementação"><input type="number" min="0" value={plan.setup_fee} onChange={(e) => upd(k, { setup_fee: e.target.value })} /></Field>
              <Field label="Anuidade"><input type="number" min="0" value={plan.annual_fee} onChange={(e) => upd(k, { annual_fee: e.target.value })} /></Field>
              <Field label="Máx. profissionais"><input type="number" min="0" value={plan.limits.professionals} onChange={(e) => upd(k, { limits: { ...plan.limits, professionals: e.target.value } })} /></Field>
              <Field label="Máx. acessos equipa"><input type="number" min="0" value={plan.limits.staff} onChange={(e) => upd(k, { limits: { ...plan.limits, staff: e.target.value } })} /></Field>
            </div>
            <div className="price gold-text small">{planPrice({ ...plan, setup_fee: +plan.setup_fee, annual_fee: +plan.annual_fee }, currency)}</div>
            {Object.entries(data.features).map(([f, label]) => (
              <label key={f} className="row small"><input type="checkbox" checked={plan.features.includes(f)} onChange={() => toggle(k, f)} /> {label}</label>
            ))}
          </div>
        ))}
      </div>
      {msg && <div className="small">{msg}</div>}
      <button className="btn primary" onClick={save}>Guardar planos</button>
    </div>
  );
}

/** Invoices: issue (implementation or yearly), record payment (activates the plan) or cancel. */
function Invoices() {
  const inv = useLoad(() => api('/platform/invoices'));
  const tenants = useLoad(() => api('/platform/tenants'));
  const cfg = useLoad(() => api('/platform/config'));
  const [f, setF] = useState(null);
  const [pay, setPay] = useState(null);
  const [error, setError] = useState('');
  const plans = cfg.data?.plans || {};
  /** Suggested amount for the chosen plan and kind (can be edited). */
  const suggested = (x) => (plans[x.plan] ? (x.kind === 'setup' ? plans[x.plan].setup_fee : plans[x.plan].annual_fee) : '');
  const create = async () => {
    setError('');
    try { await api('/platform/invoices', { method: 'POST', body: f }); setF(null); inv.reload(); } catch (e) { setError(e.message); }
  };
  const markPaid = async () => {
    try { await api(`/platform/invoices/${pay.id}`, { method: 'PUT', body: { status: 'paid', payment_method: pay.method, payment_ref: pay.ref } }); setPay(null); inv.reload(); tenants.reload(); }
    catch (e) { setError(e.message); }
  };
  const cancel = async (i) => { if (confirm(`Anular a fatura ${i.number}?`)) { await api(`/platform/invoices/${i.id}`, { method: 'PUT', body: { status: 'cancelled' } }); inv.reload(); } };
  const open = (inv.data || []).filter((i) => i.status === 'open').reduce((s, i) => s + i.amount, 0);
  const year = new Date().getFullYear().toString();
  const paidYear = (inv.data || []).filter((i) => i.status === 'paid' && i.paid_at?.startsWith(year)).reduce((s, i) => s + i.amount, 0);
  const cur = cfg.data?.billing_currency;
  return (
    <div className="stack">
      <div className="grid kpis">
        <div className="card kpi gold"><div className="label">Recebido em {year}</div><div className="value gold-text">{fee(paidYear, cur)}</div></div>
        <div className="card kpi"><div className="label">Por receber</div><div className="value">{fee(open, cur)}</div></div>
        <div className="card kpi"><div className="label">Salões em atraso</div><div className="value">{(tenants.data || []).filter((t) => ['unpaid', 'overdue'].includes(t.billing_status)).length}</div></div>
      </div>
      <div className="row between"><h2 style={{ margin: 0 }}>Faturas</h2><button className="btn primary" onClick={() => setF({ tenant_id: '', plan: 'professional', kind: 'annual', amount: '', due_date: '' })}>+ Nova fatura</button></div>
      <ErrorBox error={error || inv.error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>N.º</th><th>Salão</th><th>Descrição</th><th>Valor</th><th>Vence</th><th>Estado</th><th /></tr></thead>
          <tbody>{(inv.data || []).map((i) => (
            <tr key={i.id}>
              <td>{i.number}</td><td>{i.tenant_name}</td><td className="small">{i.description}</td><td>{fee(i.amount, i.currency)}</td><td className="small">{fmtDate(i.due_date)}</td>
              <td>{i.status === 'paid' ? <span className="badge active">Paga {i.payment_method && `(${i.payment_method})`}</span> : i.status === 'open' ? <span className="badge unpaid">Por pagar</span> : <span className="muted">Anulada</span>}</td>
              <td className="row" style={{ flexWrap: 'nowrap' }}>{i.status === 'open' && <><button className="btn sm primary" onClick={() => setPay({ ...i, method: 'Transferência', ref: '' })}>Registar pagamento</button><button className="btn sm ghost danger" onClick={() => cancel(i)}>Anular</button></>}</td>
            </tr>
          ))}</tbody>
        </table>
        {inv.data && !inv.data.length && <div className="empty">Ainda não há faturas.</div>}
      </div>
      {f && (
        <Modal title="Nova fatura" onClose={() => setF(null)}>
          <div className="stack">
            <Field label="Salão"><select value={f.tenant_id} onChange={(e) => setF({ ...f, tenant_id: e.target.value })}>
              <option value="">Escolha…</option>{(tenants.data || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="Plano"><select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value, amount: '' })}>{Object.entries(plans).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></Field>
              <Field label="Tipo"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, amount: '' })}><option value="annual">Anuidade (1 ano)</option><option value="setup">Implementação</option></select></Field>
              <Field label={`Valor (${cur})`}><input type="number" min="0" placeholder={String(suggested(f))} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
              <Field label="Vencimento"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
            </div>
            <p className="small muted">Vazio = preço do plano ({fee(suggested(f), cur)}). Ao registar o pagamento, o salão passa a este plano; a anuidade prolonga o acesso por 1 ano.</p>
            <ErrorBox error={error} />
            <button className="btn primary" disabled={!f.tenant_id} onClick={create}>Emitir fatura</button>
          </div>
        </Modal>
      )}
      {pay && (
        <Modal title={`Pagamento da fatura ${pay.number}`} onClose={() => setPay(null)}>
          <div className="stack">
            <div><b>{pay.tenant_name}</b> · {fee(pay.amount, pay.currency)}</div>
            <Field label="Meio de pagamento"><select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>{['Transferência', 'M-Pesa', 'e-Mola', 'Cartão', 'Numerário', 'PayPal'].map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Referência"><input value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></Field>
            <button className="btn primary" onClick={markPaid}>Confirmar pagamento</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** System default logo and theme: used by every salon that hasn't customized its own. */
function SystemTheme() {
  const { data, error } = useLoad(() => api('/platform/config'));
  const [b, setB] = useState(null);
  const [msg, setMsg] = useState('');
  if (!data) return <ErrorBox error={error} />;
  const v = b || data.branding;
  const upd = (patch) => { const n = { ...v, ...patch }; setB(n); setMsg(''); applyBranding({ branding: n }); };
  const pick = async (e) => { const file = e.target.files?.[0]; if (file) upd({ logo: await resizeImage(file, 256) }); };
  const save = async () => { try { await saveConfig({ branding: v }); setMsg('Tema do sistema guardado. Aplica-se a todos os salões sem tema próprio.'); } catch (e) { setMsg(e.message); } };
  return (
    <div className="card stack" style={{ maxWidth: 640 }}>
      <p className="small muted">Cores e tipo de letra que todos os salões usam até personalizarem (o plano Básico usa sempre estas cores).</p>
      <div className="row">
        {v.logo ? <img src={v.logo} alt="" className="logo-box" /> : <img src={placeholderLogo('Salão Exemplo', v)} alt="" className="logo-box" />}
        <div className="stack">
          <label className="btn">Logótipo por omissão…<input type="file" accept="image/*" hidden onChange={pick} /></label>
          {v.logo && <button className="btn ghost sm" onClick={() => upd({ logo: '' })}>Sem logótipo por omissão</button>}
          <span className="small muted">Sem logótipo por omissão, cada salão sem logótipo mostra as suas iniciais (exemplo ao lado).</span>
        </div>
      </div>
      <Field label="Frase por omissão"><input value={v.tagline} onChange={(e) => upd({ tagline: e.target.value })} /></Field>
      <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Field label="Cor principal"><input type="color" value={v.primary_color} onChange={(e) => upd({ primary_color: e.target.value })} style={{ height: 44 }} /></Field>
        <Field label="Cor de destaque"><input type="color" value={v.accent_color} onChange={(e) => upd({ accent_color: e.target.value })} style={{ height: 44 }} /></Field>
        <Field label="Fundo"><input type="color" value={v.background_color} onChange={(e) => upd({ background_color: e.target.value })} style={{ height: 44 }} /></Field>
      </div>
      <Field label="Tipo de letra dos títulos"><select value={v.font} onChange={(e) => upd({ font: e.target.value })}><option value="modern">Moderno (Montserrat)</option><option value="classic">Clássico (Cinzel)</option></select></Field>
      {msg && <div className="small">{msg}</div>}
      <button className="btn primary" onClick={save}>Guardar tema do sistema</button>
    </div>
  );
}
