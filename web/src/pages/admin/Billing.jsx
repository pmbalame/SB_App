import { useState } from 'react';
import { api } from '../../api';
import { fmtDate } from '../../format';
import { ErrorBox, Modal, useLoad } from '../../components/ui';

const STATUS = {
  trial: 'Experiência gratuita', active: 'Ativo', unpaid: 'Pagamento pendente', overdue: 'Pagamento em atraso', exhausted: 'Marcações esgotadas',
};
const INVOICE = { open: 'Por pagar', paid: 'Paga', cancelled: 'Anulada' };
export const PERIODS = { weekly: { label: 'Semanal', unit: 'semana', per_year: 52 }, monthly: { label: 'Mensal', unit: 'mês', per_year: 12 }, annual: { label: 'Anual', unit: 'ano', per_year: 1 } };

/** Formats a platform price (billing currency, e.g. USD); keeps cents for small amounts. */
export const fee = (v, cur) => new Intl.NumberFormat('pt-PT', {
  style: 'currency', currency: cur || 'USD', minimumFractionDigits: v && v % 1 ? 2 : 0, maximumFractionDigits: 2,
}).format(v || 0);

/** Savings of a period compared with paying the shortest offered period for a year (e.g. "Poupe 30%"). */
export function saving(p, period) {
  const base = Object.keys(PERIODS).find((k) => p.prices?.[k] > 0);
  if (!base || base === period || !p.prices[period]) return 0;
  const year = (k) => p.prices[k] * PERIODS[k].per_year;
  return Math.round((1 - year(period) / year(base)) * 100);
}

/** Short price of a plan for a period (or its implementation fee / credit packs). */
export function planPrice(p, cur, period = 'annual') {
  if (p.billing === 'free') return 'Grátis';
  if (p.billing === 'setup') return `${fee(p.setup_fee, cur)} implementação`;
  if (p.billing === 'prepaid') {
    const c = p.credit_packs?.[0];
    return c ? `desde ${fee(c.price, cur)} / ${c.credits} marcações` : 'Pré-pago';
  }
  const k = p.prices?.[period] ? period : Object.keys(PERIODS).find((x) => p.prices?.[x] > 0);
  return k ? `${fee(p.prices[k], cur)} / ${PERIODS[k].unit}` : 'Gratuito';
}

/** Salon admin: current plan, plan comparison with payment period, prepaid credits and invoices. */
export default function Billing() {
  const { data, error, reload } = useLoad(() => api('/billing'));
  const [period, setPeriod] = useState(null);
  const [ask, setAsk] = useState(null);
  const [err, setErr] = useState('');
  if (!data) return <ErrorBox error={error} />;
  const { plan, plans, features, currency: cur } = data;
  const per = period || (plan.billing === 'subscription' ? plan.billing_period : 'annual');
  const current = (key) => plan.base === key && plan.billing_status !== 'trial';
  const prepaid = plans.prepaid;

  /** Sends the plan choice; paid choices get an invoice right away. */
  const choose = async (body) => {
    setErr('');
    try {
      await api('/billing/upgrade', { method: 'POST', body });
      setAsk(null); reload();
    } catch (e) { setErr(e.message); }
  };
  const topup = async (credits) => { setErr(''); try { await api('/billing/topup', { method: 'POST', body: { credits } }); setAsk(null); reload(); } catch (e) { setErr(e.message); } };
  const auto = async (credits) => { await api('/billing/auto-topup', { method: 'PUT', body: { credits } }); reload(); };
  const open = data.invoices.filter((i) => i.status === 'open');

  return (
    <div className="stack">
      <h1>Plano e faturação</h1>
      <div className="card gold row between">
        <div>
          <div className="small muted">Plano atual</div>
          <h2 style={{ margin: 0 }} className="gold-text">{plan.name}</h2>
          <div className="small">
            <span className={`badge ${plan.billing_status}`}>{STATUS[plan.billing_status]}</span>
            {plan.trial_ends && plan.billing_status === 'trial' && <> até {fmtDate(plan.trial_ends)}</>}
            {plan.billing === 'subscription' && plan.paid_until && <> · {PERIODS[plan.billing_period]?.label} · pago até {fmtDate(plan.paid_until)}</>}
          </div>
        </div>
        {plan.credits && (
          <div className="credit-meter">
            <b className={plan.credits.low ? 'danger-text' : 'gold-text'}>{plan.credits.balance}</b>
            <span className="small muted">marcações disponíveis</span>
          </div>
        )}
        {data.upgrade_request && <div className="small">⏳ Mudança para <b>{data.upgrade_request.plan_name}</b> pedida em {fmtDate(data.upgrade_request.at.slice(0, 10))} — ativa quando a fatura for paga.</div>}
      </div>
      {open.length > 0 && (
        <div className="card notice">
          <b>{open.length === 1 ? '1 fatura por pagar' : `${open.length} faturas por pagar`}</b> · {open.map((i) => `${i.description} (${fee(i.amount, i.currency)})`).join(' · ')}
          {(data.support_email || data.support_phone) && <div className="small muted">Para pagar (M-Pesa, e-Mola, transferência): {[data.support_phone, data.support_email].filter(Boolean).join(' · ')}</div>}
        </div>
      )}

      {plan.credits && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Marcações pré-pagas</h2>
          <p className="small muted" style={{ margin: 0 }}>
            Cada nova marcação usa 1 crédito. Quando restarem {data.credit_low} recebe um aviso; com 0 ainda pode fazer {data.credit_grace} marcações até carregar.
          </p>
          <div className="packs">
            {prepaid.credit_packs.map((c) => (
              <button key={c.credits} className="pack" onClick={() => topup(c.credits)}>
                <b>{c.credits}</b><span className="small">marcações</span><span className="gold-text">{fee(c.price, cur)}</span>
                <span className="small muted">{fee(c.price / c.credits, cur)} cada</span>
              </button>
            ))}
          </div>
          <label className="row small">
            Carregamento automático quando acabar:
            <select value={plan.credits.auto_topup || ''} onChange={(e) => auto(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Desligado</option>
              {prepaid.credit_packs.map((c) => <option key={c.credits} value={c.credits}>{c.credits} marcações ({fee(c.price, cur)})</option>)}
            </select>
          </label>
        </div>
      )}
      {err && <div className="error">{err}</div>}

      <div className="row between wrap">
        <h2 style={{ margin: 0 }}>Planos</h2>
        <div className="segmented" role="tablist" aria-label="Período de pagamento">
          {Object.entries(PERIODS).map(([k, p]) => {
            const best = Math.max(0, ...Object.values(plans).map((x) => saving(x, k)));
            return (
              <button key={k} role="tab" aria-selected={per === k} className={per === k ? 'on' : ''} onClick={() => setPeriod(k)}>
                {p.label}{best > 0 && <span className="save">-{best}%</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="plans">
        {Object.entries(plans).map(([key, p]) => {
          const offered = p.billing !== 'subscription' || p.prices[per] > 0;
          const s = p.billing === 'subscription' ? saving(p, per) : 0;
          return (
            <div key={key} className={`card plan-card ${current(key) ? 'current' : ''}`}>
              {s > 0 && <span className="ribbon">Poupe {s}%</span>}
              <h2 style={{ margin: 0 }}>{p.name}</h2>
              <div className="price gold-text">{planPrice(p, cur, per)}</div>
              {p.billing === 'subscription' && !p.prices[per] && <div className="small muted">Não disponível no período {PERIODS[per].label.toLowerCase()}</div>}
              {p.billing === 'free' && <div className="small muted">Com anúncios</div>}
              <div className="small muted">{p.description}</div>
              <ul>
                {Object.entries(features).map(([f, label]) => <li key={f} className={p.features.includes(f) ? '' : 'off'}>{label}</li>)}
                <li>{!p.limits.professionals ? 'Profissionais ilimitadas' : p.limits.professionals === 1 ? '1 profissional' : `Até ${p.limits.professionals} profissionais`}</li>
                <li>{!p.limits.staff ? 'Acessos ilimitados' : p.limits.staff === 1 ? '1 acesso da equipa' : `Até ${p.limits.staff} acessos da equipa`} + balcão</li>
              </ul>
              <div className="grow" />
              {current(key) && !(p.billing === 'subscription' && plan.billing_period !== per && p.prices[per])
                ? <button className="btn" disabled>Plano atual</button>
                : <button className="btn primary" disabled={!offered} onClick={() => setAsk({ key, p })}>
                  {current(key) ? `Passar a ${PERIODS[per].label.toLowerCase()}` : p.billing === 'free' ? 'Usar grátis' : `Escolher ${p.name}`}
                </button>}
            </div>
          );
        })}
      </div>

      <div className="card table-wrap">
        <h2>Faturas</h2>
        {!data.invoices.length && <div className="empty">Ainda não há faturas.</div>}
        {data.invoices.length > 0 && (
          <table>
            <thead><tr><th>N.º</th><th>Descrição</th><th>Valor</th><th>Vencimento</th><th>Estado</th></tr></thead>
            <tbody>
              {data.invoices.map((i) => (
                <tr key={i.id}><td>{i.number}</td><td>{i.description}{i.auto && <span className="small muted"> · automática</span>}</td><td>{fee(i.amount, i.currency)}</td><td>{fmtDate(i.due_date)}</td><td>{INVOICE[i.status]}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {(data.support_email || data.support_phone) && <p className="small muted">Pagamentos e dúvidas: {[data.support_phone, data.support_email].filter(Boolean).join(' · ')}</p>}
      </div>

      {ask && (
        <Modal title={`${ask.p.name}`} onClose={() => setAsk(null)}>
          <div className="stack">
            {ask.p.billing === 'free' && (
              <>
                <p className="small">O plano grátis mostra anúncios a si e às suas clientes e tem menos funcionalidades. A mudança é imediata.</p>
                <button className="btn primary" onClick={() => choose({ plan: ask.key })}>Mudar para {ask.p.name}</button>
              </>
            )}
            {ask.p.billing === 'subscription' && (
              <>
                <p className="small">É emitida uma fatura de <b>{fee(ask.p.prices[per], cur)}</b> ({PERIODS[per].label.toLowerCase()}). O plano fica ativo quando o pagamento for confirmado e renova a cada {PERIODS[per].unit}.</p>
                <button className="btn primary" onClick={() => choose({ plan: ask.key, period: per })}>Pedir fatura</button>
              </>
            )}
            {ask.p.billing === 'prepaid' && (
              <>
                <p className="small">Escolha o primeiro carregamento. Paga só as marcações que faz e carrega de novo quando acabarem.</p>
                <div className="packs">
                  {ask.p.credit_packs.map((c) => (
                    <button key={c.credits} className="pack" onClick={() => choose({ plan: ask.key, credits: c.credits })}>
                      <b>{c.credits}</b><span className="small">marcações</span><span className="gold-text">{fee(c.price, cur)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {ask.p.billing === 'setup' && (
              <>
                <p className="small">Implementação completa por <b>{fee(ask.p.setup_fee, cur)}</b>. A equipa Stay+ entra em contacto para combinar o domínio, a app e a migração.</p>
                <button className="btn primary" onClick={() => choose({ plan: ask.key })}>Pedir implementação</button>
              </>
            )}
            {err && <div className="error">{err}</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
