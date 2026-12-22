import { useState } from 'react';
import { api } from '../../api';
import { addDays, fmtDate, todayStr } from '../../format';
import { useRealtime } from '../../realtime';
import { ErrorBox, StatusBadge, useLoad } from '../../components/ui';

/** Read-only list of the day's bookings so the counter can answer "a que horas é a minha marcação?". */
export default function CounterToday() {
  const [date, setDate] = useState(todayStr());
  const { data, error, reload } = useLoad(() => api(`/appointments?from=${date}&to=${addDays(date, 1)}`), [date]);
  useRealtime((e) => e === 'appointment' && reload());
  const list = (data || []).filter((a) => a.status !== 'cancelado');
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Marcações</h1>
        <div className="row">
          <button className="btn sm" onClick={() => setDate(addDays(date, -1))}>‹</button>
          <b>{fmtDate(date, { weekday: true })}</b>
          <button className="btn sm" onClick={() => setDate(addDays(date, 1))}>›</button>
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="card">
        {data && !list.length && <div className="empty">Sem marcações neste dia.</div>}
        {list.map((a) => (
          <div key={a.id} className="list-item">
            <div className="time-chip">{a.start_at.slice(11)}</div>
            <div className="grow"><b>{a.client_name}</b><div className="small muted">{a.service_name} · {a.professional_name} · {a.client_phone}</div></div>
            <StatusBadge status={a.status} />
          </div>
        ))}
      </div>
    </div>
  );
}
