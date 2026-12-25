// SaaS owner console at /plataforma: salons (create, suspend, plan), plans & prices, invoices,
// system theme, domain mappings, ads, platform API keys and settings (app name, base domain, public URL, self-signup).
import { useEffect, useState } from 'react';
import { onIdTokenChanged, signInWithCustomToken, signOut } from 'firebase/auth';
import { api, apiBase } from '../../api';
import { firebase } from '../../firebase';
import { fmtDate } from '../../format';
import { applyBranding, placeholderLogo } from '../../tenant';
import { fee, planPrice, saving, PERIODS } from '../admin/Billing';
import { ErrorBox, Field, Modal, PoweredBy, resizeImage, Toasts, useLoad } from '../../components/ui';

const PLAN_OPTIONS = [['trial', 'Experiência'], ['free', 'Grátis (anúncios)'], ['basic', 'Básico'], ['professional', 'Profissional'], ['prepaid', 'Pré-pago'], ['premium', 'Premium']];
const BILLING = { trial: 'Experiência', active: 'Em dia', unpaid: 'Por pagar', overdue: 'Em atraso', exhausted: 'Sem créditos' };
const KINDS = { weekly: 'Semanal (7 dias)', monthly: 'Mensal (1 mês)', annual: 'Anual (1 ano)', setup: 'Implementação', credits: 'Marcações pré-pagas' };
const BILLING_MODE = { free: 'Grátis com anúncios', subscription: 'Assinatura (semanal / mensal / anual)', prepaid: 'Pré-pago por marcação', setup: 'Implementação única' };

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
        {[['tenants', 'Salões'], ['plans', 'Planos'], ['invoices', 'Faturação'], ['ads', 'Anúncios'], ['api', 'API'], ['theme', 'Tema do sistema'], ['domains', 'Domínios'], ['config', 'Configuração']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'tenants' && <Tenants />}
      {tab === 'plans' && <Plans />}
      {tab === 'invoices' && <Invoices />}
      {tab === 'ads' && <AdsAdmin />}
      {tab === 'api' && <PlatformApi />}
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
  /** Manual credit adjustment (gift, correction); negative numbers remove credits. */
  const addCredits = async (t) => {
    const n = parseInt(prompt(`Marcações a adicionar a ${t.name} (negativo para retirar):`, '50'), 10);
    if (n) { await api(`/platform/tenants/${t.id}`, { method: 'PUT', body: { credits_add: n } }); reload(); }
  };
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
              <span className="small muted">{t.upgrade_request.invoice_id ? 'Fatura já emitida — registe o pagamento em “Faturação”.' : 'Emita a fatura em “Faturação”; ao registar o pagamento o plano fica ativo.'}</span>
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
                <td>
                  <span className={`badge ${t.billing_status}`}>{BILLING[t.billing_status]}</span>
                  {t.credits ? <div className="small muted">{t.credits.balance} marcações <button className="btn sm ghost" onClick={() => addCredits(t)}>±</button></div>
                    : t.paid_until && <div className="small muted">{PERIODS[t.billing_period]?.label} · até {fmtDate(t.paid_until)}</div>}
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
  const [extra, setExtra] = useState({});
  const [msg, setMsg] = useState('');
  if (!data) return <ErrorBox error={error} />;
  const p = plans || data.plans;
  const x = { billing_currency: data.billing_currency, credit_low: data.credit_low, credit_grace: data.credit_grace, ...extra };
  const upd = (k, patch) => { setPlans({ ...p, [k]: { ...p[k], ...patch } }); setMsg(''); };
  const toggle = (k, f) => upd(k, { features: p[k].features.includes(f) ? p[k].features.filter((y) => y !== f) : [...p[k].features, f] });
  const num = (plan) => ({ ...plan, setup_fee: +plan.setup_fee, prices: Object.fromEntries(Object.entries(plan.prices).map(([a, b]) => [a, +b])) });
  const save = async () => { try { await saveConfig({ plans: p, ...x }); setMsg('Planos guardados. Os salões veem as alterações dentro de 1 minuto.'); } catch (e) { setMsg(e.message); } };
  return (
    <div className="stack">
      <div className="row wrap">
        <Field label="Moeda de faturação"><input value={x.billing_currency} onChange={(e) => setExtra({ ...extra, billing_currency: e.target.value.toUpperCase() })} maxLength={3} style={{ width: 90 }} /></Field>
        <Field label="Aviso de créditos baixos"><input type="number" min="0" value={x.credit_low} onChange={(e) => setExtra({ ...extra, credit_low: e.target.value })} style={{ width: 110 }} /></Field>
        <Field label="Tolerância abaixo de 0"><input type="number" min="0" value={x.credit_grace} onChange={(e) => setExtra({ ...extra, credit_grace: e.target.value })} style={{ width: 110 }} /></Field>
        <p className="small muted grow">Preço 0 = período não disponível. Limites 0 = ilimitado. “Experiência” dá as funcionalidades do Profissional até ao fim do período e depois passa ao plano Grátis. Sem “Sem anúncios”, o plano mostra anúncios.</p>
      </div>
      <div className="plans">
        {Object.entries(p).map(([k, plan]) => (
          <div key={k} className="card plan-card">
            <div className="small muted">{BILLING_MODE[plan.billing]}</div>
            <Field label="Nome"><input value={plan.name} onChange={(e) => upd(k, { name: e.target.value })} /></Field>
            <Field label="Descrição"><textarea rows={2} value={plan.description} onChange={(e) => upd(k, { description: e.target.value })} /></Field>
            <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
              {plan.billing === 'setup' && <Field label="Implementação"><input type="number" min="0" value={plan.setup_fee} onChange={(e) => upd(k, { setup_fee: e.target.value })} /></Field>}
              {plan.billing === 'subscription' && Object.entries(PERIODS).map(([pk, pl]) => (
                <Field key={pk} label={`${pl.label}${saving(num(plan), pk) > 0 ? ` (-${saving(num(plan), pk)}%)` : ''}`}>
                  <input type="number" min="0" step="0.01" value={plan.prices[pk]} onChange={(e) => upd(k, { prices: { ...plan.prices, [pk]: e.target.value } })} />
                </Field>
              ))}
              <Field label="Máx. profissionais"><input type="number" min="0" value={plan.limits.professionals} onChange={(e) => upd(k, { limits: { ...plan.limits, professionals: e.target.value } })} /></Field>
              <Field label="Máx. acessos equipa"><input type="number" min="0" value={plan.limits.staff} onChange={(e) => upd(k, { limits: { ...plan.limits, staff: e.target.value } })} /></Field>
            </div>
            {plan.billing === 'prepaid' && (
              <div className="stack" style={{ gap: '.3rem' }}>
                <b className="small">Pacotes (marcações → preço)</b>
                {plan.credit_packs.map((c, i) => (
                  <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
                    <input type="number" min="1" value={c.credits} onChange={(e) => upd(k, { credit_packs: plan.credit_packs.map((y, j) => (j === i ? { ...y, credits: e.target.value } : y)) })} />
                    <input type="number" min="0" step="0.01" value={c.price} onChange={(e) => upd(k, { credit_packs: plan.credit_packs.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)) })} />
                    <button className="btn sm ghost danger" onClick={() => upd(k, { credit_packs: plan.credit_packs.filter((_, j) => j !== i) })}>×</button>
                  </div>
                ))}
                <button className="btn sm" onClick={() => upd(k, { credit_packs: [...plan.credit_packs, { credits: 1000, price: 70 }] })}>+ Pacote</button>
              </div>
            )}
            <div className="price gold-text small">{planPrice(num(plan), x.billing_currency, 'monthly')}</div>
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

/** Invoices: issue (period, implementation or credits), record payment (activates the plan / adds credits) or cancel. */
function Invoices() {
  const inv = useLoad(() => api('/platform/invoices'));
  const tenants = useLoad(() => api('/platform/tenants'));
  const cfg = useLoad(() => api('/platform/config'));
  const [f, setF] = useState(null);
  const [pay, setPay] = useState(null);
  const [error, setError] = useState('');
  const plans = cfg.data?.plans || {};
  /** Suggested amount for the chosen plan and kind (can be edited). */
  const suggested = (x) => {
    const p = plans[x.plan];
    if (!p) return '';
    if (x.kind === 'setup') return p.setup_fee;
    if (x.kind === 'credits') return p.credit_packs?.find((c) => c.credits === Number(x.credits))?.price ?? '';
    return p.prices?.[x.kind] ?? '';
  };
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
              <td>{i.number}</td><td>{i.tenant_name}</td><td className="small">{i.description}{i.auto && ' · automática'}</td><td>{fee(i.amount, i.currency)}</td><td className="small">{fmtDate(i.due_date)}</td>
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
              <Field label="Tipo"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, amount: '' })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              {f.kind === 'credits' && <Field label="Marcações"><input type="number" min="1" list="packs" value={f.credits || ''} onChange={(e) => setF({ ...f, credits: e.target.value })} /><datalist id="packs">{(plans[f.plan]?.credit_packs || []).map((c) => <option key={c.credits} value={c.credits} />)}</datalist></Field>}
              <Field label={`Valor (${cur})`}><input type="number" min="0" placeholder={String(suggested(f))} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
              <Field label="Vencimento"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
            </div>
            <p className="small muted">Vazio = preço do plano ({suggested(f) === '' ? '—' : fee(suggested(f), cur)}). Ao registar o pagamento, o salão passa a este plano; um período prolonga o acesso (semana, mês ou ano) e as marcações são somadas ao saldo.</p>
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

/** Ad campaigns shown to free-plan salons; views and clicks per campaign and per salon. */
function AdsAdmin() {
  const { data, error, reload } = useLoad(() => api('/platform/ads'));
  const tenants = useLoad(() => api('/platform/tenants'));
  const [f, setF] = useState(null);
  const [err, setErr] = useState('');
  const PLACES = { client_home: 'Início da cliente', staff_dashboard: 'Painel da equipa', login: 'Ecrã de entrada' };
  const blank = { title: '', body: '', link: '', cta: 'Saber mais', advertiser: '', image: '', placements: ['client_home'], starts_on: '', ends_on: '', active: true };
  const save = async () => {
    setErr('');
    try { await api(f.id ? `/platform/ads/${f.id}` : '/platform/ads', { method: f.id ? 'PUT' : 'POST', body: f }); setF(null); reload(); } catch (e) { setErr(e.message); }
  };
  const del = async (a) => { if (confirm(`Apagar o anúncio "${a.title}"?`)) { await api(`/platform/ads/${a.id}`, { method: 'DELETE' }); reload(); } };
  const name = (id) => tenants.data?.find((t) => t.id === id)?.name || id;
  return (
    <div className="stack">
      <div className="row between">
        <p className="small muted grow" style={{ margin: 0 }}>Os anúncios aparecem só aos salões sem “Sem anúncios” no plano (o plano Grátis) e às suas clientes. Contam-se visualizações e cliques para faturar os anunciantes.</p>
        <button className="btn primary" onClick={() => setF(blank)}>+ Novo anúncio</button>
      </div>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Anúncio</th><th>Onde</th><th>Período</th><th>Vistas</th><th>Cliques</th><th>CTR</th><th /></tr></thead>
          <tbody>{(data || []).map((a) => (
            <tr key={a.id}>
              <td><b>{a.title}</b>{!a.active && <span className="muted small"> (pausado)</span>}<div className="small muted">{a.advertiser}</div></td>
              <td className="small">{a.placements.map((x) => PLACES[x]).join(', ')}</td>
              <td className="small">{a.starts_on ? fmtDate(a.starts_on) : '—'} → {a.ends_on ? fmtDate(a.ends_on) : '—'}</td>
              <td>{a.views || 0}</td><td>{a.clicks || 0}</td><td>{a.views ? `${Math.round(((a.clicks || 0) / a.views) * 1000) / 10}%` : '—'}</td>
              <td className="row" style={{ flexWrap: 'nowrap' }}>
                <button className="btn sm" onClick={() => setF(a)}>Editar</button>
                <button className="btn sm ghost danger" onClick={() => del(a)}>Apagar</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {data && !data.length && <div className="empty">Ainda não há anúncios.</div>}
      </div>
      {f && (
        <Modal title={f.id ? 'Editar anúncio' : 'Novo anúncio'} onClose={() => setF(null)}>
          <div className="stack">
            <Field label="Título"><input maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Texto"><textarea rows={2} maxLength={200} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="Anunciante"><input value={f.advertiser} onChange={(e) => setF({ ...f, advertiser: e.target.value })} /></Field>
              <Field label="Botão"><input maxLength={24} value={f.cta} onChange={(e) => setF({ ...f, cta: e.target.value })} /></Field>
              <Field label="Link (https://…)"><input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
              <Field label="Imagem"><input type="file" accept="image/*" onChange={async (e) => e.target.files[0] && setF({ ...f, image: await resizeImage(e.target.files[0], 256) })} /></Field>
              <Field label="Início"><input type="date" value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} /></Field>
              <Field label="Fim"><input type="date" value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
            </div>
            <div className="row wrap small">{Object.entries(PLACES).map(([k, l]) => (
              <label key={k} className="row"><input type="checkbox" checked={f.placements.includes(k)} onChange={() => setF({ ...f, placements: f.placements.includes(k) ? f.placements.filter((y) => y !== k) : [...f.placements, k] })} /> {l}</label>
            ))}</div>
            <label className="row small"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo</label>
            {f.by_tenant && <div className="small muted">Por salão: {Object.entries(f.by_tenant).map(([t, v]) => `${name(t)} ${v.views || 0}/${v.clicks || 0}`).join(' · ')}</div>}
            <ErrorBox error={err} />
            <button className="btn primary" onClick={save}>Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Platform API keys: Stay+ Power BI / reporting across every salon. */
function PlatformApi() {
  const { data, error, reload } = useLoad(() => api('/platform/api-keys'));
  const [name, setName] = useState('Power BI Stay+');
  const [key, setKey] = useState('');
  const create = async () => { const k = await api('/platform/api-keys', { method: 'POST', body: { name } }); setKey(k.key); reload(); };
  const revoke = async (k) => { if (confirm(`Revogar "${k.name}"?`)) { await api(`/platform/api-keys/${k.id}`, { method: 'DELETE' }); reload(); } };
  const m = (path) => `let\n  Fonte = Json.Document(Web.Contents("${apiBase()}", [RelativePath = "${path}", Headers = [#"X-Api-Key" = "${key || 'COLE_AQUI_A_CHAVE'}"]])),\n  Tabela = Table.FromRecords(Fonte[data])\nin\n  Tabela`;
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Chaves da plataforma</h2>
        <p className="small muted" style={{ margin: 0 }}>Dão acesso de leitura aos dados de todos os salões: <code>/v1/platform/salons</code>, <code>/v1/platform/invoices</code> e <code>/v1/platform/usage</code> (JSON ou <code>?format=csv</code>). Cada salão cria as suas próprias chaves em “Integrações”.</p>
        <ErrorBox error={error} />
        {(data || []).map((k) => (
          <div key={k.id} className="list-item"><div className="grow"><b>{k.name}</b><div className="small muted">{k.prefix}… · {fmtDate(k.created_at.slice(0, 10))}{k.last_used_at && ` · usada ${fmtDate(k.last_used_at.slice(0, 10))}`}</div></div>
            <button className="btn sm ghost danger" onClick={() => revoke(k)}>Revogar</button></div>
        ))}
        {key ? <div className="key-reveal stack"><b>Copie a chave agora — não volta a ser mostrada.</b><pre className="code-box">{key}</pre></div>
          : <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} /><button className="btn primary" onClick={create}>Criar chave</button></div>}
      </div>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Power BI</h2>
        <p className="small muted" style={{ margin: 0 }}>Obter dados → Consulta em branco → Editor avançado; credenciais “Anónimo”. Uma consulta por tabela:</p>
        {['platform/salons', 'platform/invoices', 'platform/usage'].map((t) => <pre key={t} className="code-box">{m(t)}</pre>)}
      </div>
    </div>
  );
}
