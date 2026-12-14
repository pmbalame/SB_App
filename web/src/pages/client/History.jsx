import { useState } from 'react';
import { api } from '../../api';
import { fmtDateTime, money, nowStr } from '../../format';
import { ErrorBox, Field, Modal, Stars, StatusBadge, useLoad } from '../../components/ui';
import { useClientLive } from './Home';

export default function History() {
  const { data, error, reload } = useLoad(() => api('/appointments?order=desc'));
  useClientLive(reload);
  const [rating, setRating] = useState(null);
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
                <button className="btn sm" onClick={() => setRating({ a, value: 5, review: '' })}>Avaliar</button>
              )}
            </div>
          </div>
        ))}
      </div>
      {rating && <RateModal state={rating} setState={setRating} onDone={() => { setRating(null); reload(); }} />}
    </div>
  );
}

function RateModal({ state, setState, onDone }) {
  const [error, setError] = useState('');
  const save = async () => {
    try { await api(`/appointments/${state.a.id}/rate`, { method: 'POST', body: { rating: state.value, review: state.review } }); onDone(); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Avaliar serviço" onClose={() => setState(null)}>
      <div className="stack">
        <div>{state.a.service_name} com {state.a.professional_name}</div>
        <Stars value={state.value} onChange={(v) => setState({ ...state, value: v })} />
        <Field label="Comentário (opcional)">
          <textarea value={state.review} onChange={(e) => setState({ ...state, review: e.target.value })} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Enviar avaliação</button>
      </div>
    </Modal>
  );
}
