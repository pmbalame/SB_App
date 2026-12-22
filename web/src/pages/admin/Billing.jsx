import { useState } from 'react';
import { api } from '../../api';
import { fmtDate } from '../../format';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

const STATUS = { trial: 'Experiência gratuita', active: 'Ativo', unpaid: 'Pagamento pendente', overdue: 'Pagamento em atraso' };
const INVOICE = { open: 'Por pagar', paid: 'Paga', cancelled: 'Anulada' };

/** Formats a platform price (billing currency, e.g. USD). */
export const fee = (v, cur) => new Intl.NumberFormat('pt-PT', { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 0 }).format(v || 0);

/** Price line of a plan: implementation fee and/or yearly subscription. */
export function planPrice(p, cur) {
  const parts = [];
  if (p.setup_fee) parts.push(`${fee(p.setup_fee, cur)} implementação`);
  if (p.annual_fee) parts.push(`${fee(p.annual_fee, cur)} / ano`);
  return parts.join(' + ') || 'Gratuito';
}

/** Salon admin: current plan, plan comparison, upgrade request and invoices from the platform. */
export default function Billing() {
  const { data, error, reload } = useLoad(() => api('/billing'));
  const [ask, setAsk] = useState(null);
  if (!data) return <ErrorBox error={error} />;
  const { plan, plans, features, currency: cur } = data;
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
            {plan.paid_until && <> · pago até {fmtDate(plan.paid_until)}</>}
          </div>
        </div>
        {data.upgrade_request && <div className="small">⏳ Pedido de mudança para <b>{data.upgrade_request.plan_name}</b> enviado em {fmtDate(data.upgrade_request.at.slice(0, 10))}</div>}
      </div>

      <div className="plans">
        {Object.entries(plans).map(([key, p]) => (
          <div key={key} className={`card plan-card ${plan.base === key && plan.billing_status !== 'trial' ? 'current' : ''}`}>
            <h2 style={{ margin: 0 }}>{p.name}</h2>
            <div className="price gold-text">{planPrice(p, cur)}</div>
            <div className="small muted">{p.description}</div>
            <ul>
              {Object.entries(features).map(([f, label]) => <li key={f} className={p.features.includes(f) ? '' : 'off'}>{label}</li>)}
              <li>{p.limits.professionals ? `Até ${p.limits.professionals} profissionais` : 'Profissionais ilimitadas'}</li>
              <li>{p.limits.staff ? `Até ${p.limits.staff} acessos da equipa` : 'Acessos ilimitados'} + balcão</li>
            </ul>
            <div className="grow" />
            {plan.base === key && plan.billing_status !== 'trial'
              ? <button className="btn" disabled>Plano atual</button>
              : <button className="btn primary" onClick={() => setAsk({ plan: key, name: p.name, note: '' })}>Escolher {p.name}</button>}
          </div>
        ))}
      </div>

      <div className="card table-wrap">
        <h2>Faturas</h2>
        {!data.invoices.length && <div className="empty">Ainda não há faturas.</div>}
        {data.invoices.length > 0 && (
          <table>
            <thead><tr><th>N.º</th><th>Descrição</th><th>Valor</th><th>Vencimento</th><th>Estado</th></tr></thead>
            <tbody>
              {data.invoices.map((i) => (
                <tr key={i.id}><td>{i.number}</td><td>{i.description}</td><td>{fee(i.amount, i.currency)}</td><td>{fmtDate(i.due_date)}</td><td>{INVOICE[i.status]}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {(data.support_email || data.support_phone) && <p className="small muted">Pagamentos e dúvidas: {[data.support_phone, data.support_email].filter(Boolean).join(' · ')}</p>}
      </div>

      {ask && (
        <Modal title={`Mudar para ${ask.name}`} onClose={() => setAsk(null)}>
          <div className="stack">
            <p className="small">A equipa da plataforma recebe o pedido, envia a fatura e ativa o plano quando o pagamento for confirmado.</p>
            <Field label="Mensagem (opcional)"><textarea rows={3} value={ask.note} onChange={(e) => setAsk({ ...ask, note: e.target.value })} /></Field>
            <button className="btn primary" onClick={async () => { await api('/billing/upgrade', { method: 'POST', body: { plan: ask.plan, note: ask.note } }); setAsk(null); reload(); }}>Enviar pedido</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
