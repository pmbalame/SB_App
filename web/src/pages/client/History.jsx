import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { fmtDateTime, money, nowStr } from '../../format';
import { ErrorBox, Stars, StatusBadge, useLoad } from '../../components/ui';
import { useClientLive } from './Home';
import AssessmentModal from './AssessmentModal';

/** Client's past services, totals and "Avaliar" buttons for completed, unrated services. */
export default function History() {
  const { data, error, reload } = useLoad(() => api('/appointments?order=desc'));
  useClientLive(reload);
  const [rating, setRating] = useState(null);
  const [params, setParams] = useSearchParams();
  // Opened from the "Como correu?" notification: /historico?avaliar=<appointment id>
  useEffect(() => {
    const id = params.get('avaliar');
    const a = id && data?.find((x) => x.id === id);
    if (a) { if (a.status === 'concluido' && !a.rating) setRating(a); setParams({}, { replace: true }); }
  }, [data, params, setParams]);
  const past = (data || []).filter((a) => a.status === 'concluido' || a.status === 'faltou' || a.status === 'cancelado' || a.end_at < nowStr());
  const done = past.filter((a) => a.status === 'concluido');
  const total = done.reduce((s, a) => s + a.price, 0);

  return (
    <div className="stack">
      <h1>O meu histórico</h1>
      <div className="grid kpis">
        <div className="card kpi"><div className="label">Visitas</div><div className="value">{done.length}</div></div>
        <div className="card kpi"><div className="label">Total investido</div><div className="value">{money(total)}</div></div>
        <div className="card kpi"><div className="label">Último serviço</div><div className="value" style={{ fontSize: '1rem' }}>{done[0]?.service_name || '—'}</div></div>
      </div>
      <div className="card">
        <ErrorBox error={error} />
        {data && !past.length && <div className="empty">Ainda não tem histórico.</div>}
        {past.map((a) => (
          <div className="list-item" key={a.id}>
            <div className="grow">
              <b>{a.service_name}</b>
              <div className="small muted">{fmtDateTime(a.start_at)} · {a.professional_name}</div>
              {a.rating ? <Stars value={a.rating} /> : null}
            </div>
            <div style={{ textAlign: 'right' }} className="stack">
              <div>{money(a.price)}</div>
              <StatusBadge status={a.status} />
              {a.status === 'concluido' && !a.rating && (
                <button className="btn sm" onClick={() => setRating(a)}>Avaliar</button>
              )}
            </div>
          </div>
        ))}
      </div>
      {rating && <AssessmentModal appt={rating} onClose={() => setRating(null)} onDone={() => { setRating(null); reload(); }} />}
    </div>
  );
}
