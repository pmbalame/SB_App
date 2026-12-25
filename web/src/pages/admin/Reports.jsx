import { useState } from 'react';
import { api } from '../../api';
import { addDays, fmtDate, money, todayStr } from '../../format';
import { ErrorBox, UpgradeNotice, useLoad } from '../../components/ui';

const RANGES = [['7 dias', 6], ['30 dias', 29], ['90 dias', 89], ['12 meses', 364]];

/** Admin reports: revenue, discounts, walk-ins vs app, assessment results, reviews; CSV export. */
export default function Reports() {
  const [days, setDays] = useState(29);
  const from = addDays(todayStr(), -days);
  const { data, error } = useLoad(() => api(`/reports?from=${from}&to=${todayStr()}`), [from]);

  /** Downloads the period's appointments as a CSV file Excel can open. */
  const exportCsv = async () => {
    const rows = await api(`/appointments?from=${from}&to=${addDays(todayStr(), 1)}&limit=2000`);
    const head = ['Data', 'Hora', 'Cliente', 'Telefone', 'Serviço', 'Profissional', 'Estado', 'Preço base', 'Desconto', 'Valor', 'Pagamento', 'Origem', 'Avaliação'];
    const csv = [head, ...rows.map((a) => [a.start_at.slice(0, 10), a.start_at.slice(11), a.client_name, a.client_phone,
      a.service_name, a.professional_name, a.status, a.list_price ?? a.price, a.discount || 0, a.price, a.payment_method || '', a.channel === 'balcao' ? 'Balcão' : 'App', a.rating || ''])]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `marcacoes_${from}_${todayStr()}.csv` }).click();
  };

  const max = Math.max(1, ...(data?.by_day || []).map((d) => d.revenue));
  const maxSvc = Math.max(1, ...(data?.by_service || []).map((d) => d.revenue));
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Relatórios</h1>
        <div className="row">
          <div className="chips">{RANGES.map(([l, d]) => <button key={d} className={`chip ${days === d ? 'active' : ''}`} onClick={() => setDays(d)}>{l}</button>)}</div>
          <button className="btn sm" onClick={exportCsv}>Exportar Excel (CSV)</button>
        </div>
      </div>
      <ErrorBox error={error} />
      {data && (
        <>
          <div className="grid kpis">
            <div className="card kpi gold"><div className="label">Faturação</div><div className="value gold-text">{money(data.totals.revenue)}</div></div>
            <div className="card kpi"><div className="label">Serviços realizados</div><div className="value">{data.totals.done}</div></div>
            <div className="card kpi"><div className="label">Ticket médio</div><div className="value">{money(data.totals.done ? Math.round(data.totals.revenue / data.totals.done) : 0)}</div></div>
            <div className="card kpi"><div className="label">Clientes atendidos</div><div className="value">{data.totals.clients}</div></div>
            <div className="card kpi"><div className="label">Satisfação</div><div className="value">{data.totals.avg_rating ? `${data.totals.avg_rating} ★` : '—'}</div></div>
            <div className="card kpi"><div className="label">Faltas / cancel.</div><div className="value">{data.lost.no_show} / {data.lost.cancelled}</div></div>
            <div className="card kpi"><div className="label">Descontos dados</div><div className="value">{money(data.totals.discounts)}</div></div>
            <div className="card kpi"><div className="label">App / Balcão</div><div className="value">{data.totals.app_bookings} / {data.totals.walk_ins}</div></div>
          </div>
          <div className="card">
            <h2>Faturação diária</h2>
            <div className="bars">
              {data.by_day.map((d) => (
                <div key={d.day} className="bar" style={{ height: `${(d.revenue / max) * 100}%` }} data-tip={`${fmtDate(d.day)}: ${money(d.revenue)} (${d.n})`} />
              ))}
            </div>
            <div className="row between small muted"><span>{fmtDate(data.from)}</span><span>{fmtDate(data.to)}</span></div>
          </div>
          {data.limited && <UpgradeNotice feature="Relatórios completos">No seu plano vê os totais e a faturação diária. Os relatórios por serviço, profissional, pagamento, promoções e comentários estão no plano Profissional.</UpgradeNotice>}
          {!data.limited && <>
          <div className="grid two">
            <div className="card">
              <h2>Por serviço</h2>
              {data.by_service.map((s) => (
                <div key={s.name} style={{ marginBottom: '.6rem' }}>
                  <div className="row between small"><span>{s.name} <span className="muted">({s.n})</span></span><b>{money(s.revenue)}</b></div>
                  <div className="hbar-track"><div className="hbar" style={{ width: `${(s.revenue / maxSvc) * 100}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="stack">
              <div className="card">
                <h2>Por profissional</h2>
                <table><tbody>
                  {data.by_professional.map((p) => (
                    <tr key={p.name}><td><span className="dot" style={{ background: p.color }} /> {p.name}</td><td>{p.n}</td>
                      <td>{p.avg_rating ? `${p.avg_rating} ★` : '—'}</td><td style={{ textAlign: 'right' }}><b>{money(p.revenue)}</b></td></tr>
                  ))}
                </tbody></table>
              </div>
              {data.by_promotion.length > 0 && (
                <div className="card">
                  <h2>Promoções usadas</h2>
                  <table><tbody>
                    {data.by_promotion.map((p) => (
                      <tr key={p.name}><td>{p.name}</td><td>{p.n}</td><td style={{ textAlign: 'right' }}><b>{money(p.revenue)}</b></td></tr>
                    ))}
                  </tbody></table>
                </div>
              )}
              <div className="card">
                <h2>Por método de pagamento</h2>
                <table><tbody>
                  {data.by_payment.map((p) => (
                    <tr key={p.method}><td>{p.method}</td><td>{p.n}</td><td style={{ textAlign: 'right' }}><b>{money(p.revenue)}</b></td></tr>
                  ))}
                </tbody></table>
              </div>
            </div>
          </div>
          <div className="grid two">
            <div className="card">
              <h2>Avaliação das clientes</h2>
              {!data.assessment.some((q) => q.n) && <div className="empty">Ainda sem avaliações neste período.</div>}
              {data.assessment.filter((q) => q.n).map((q) => (
                <div key={q.id} style={{ marginBottom: '.6rem' }}>
                  <div className="row between small"><span>{q.label} <span className="muted">({q.n})</span></span><b>{q.avg} ★</b></div>
                  <div className="hbar-track"><div className="hbar" style={{ width: `${(q.avg / 5) * 100}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="card">
              <h2>Comentários recentes</h2>
              {!data.reviews.length && <div className="empty">Sem comentários.</div>}
              {data.reviews.map((r) => (
                <div key={r.id} className="list-item">
                  <div className="grow"><b>{r.client_name}</b> <span className="stars small">{'★'.repeat(r.rating)}</span>
                    <div className="small">“{r.review}”</div><div className="small muted">{r.service_name} · {fmtDate(r.date)}</div></div>
                </div>
              ))}
            </div>
          </div>
          </>}
        </>
      )}
    </div>
  );
}
