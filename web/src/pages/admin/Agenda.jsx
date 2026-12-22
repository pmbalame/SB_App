import { useState } from 'react';
import { api } from '../../api';
import { addDays, fmtDate, money, STATUS, todayStr } from '../../format';
import { useRealtime } from '../../realtime';
import { ErrorBox, StatusBadge, useLoad } from '../../components/ui';
import { AppointmentModal } from './AppointmentModal';

/** Day agenda in one column per professional. Bookings come from clients (app) and the counter. */
export default function Agenda() {
  const [date, setDate] = useState(todayStr());
  const [hideCancelled, setHideCancelled] = useState(true);
  const appts = useLoad(() => api(`/appointments?from=${date}&to=${addDays(date, 1)}`), [date]);
  const pros = useLoad(() => api('/professionals'));
  const [open, setOpen] = useState(null);
  useRealtime((e, p) => {
    if (e === 'appointment' && p.appointment.start_at.slice(0, 10) === date) appts.reload();
    if (e === 'catalog') pros.reload();
  });

  const list = (appts.data || []).filter((a) => !hideCancelled || !['cancelado'].includes(a.status));
  const total = list.filter((a) => a.status === 'concluido').reduce((s, a) => s + a.price, 0);

  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Agenda</h1>
        <span className="small muted">Marcações feitas pelas clientes na app e pelo balcão</span>
      </div>
      <div className="row">
        <button className="btn sm" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 'auto' }} />
        <button className="btn sm" onClick={() => setDate(addDays(date, 1))}>›</button>
        <button className="btn sm ghost" onClick={() => setDate(todayStr())}>Hoje</button>
        <span className="muted small grow">{fmtDate(date, { weekday: true })} · {list.length} marcações · {money(total)} faturado</span>
        <label className="small row" style={{ gap: 6 }}>
          <input type="checkbox" checked={hideCancelled} onChange={(e) => setHideCancelled(e.target.checked)} /> Ocultar canceladas
        </label>
      </div>
      <ErrorBox error={appts.error} />
      <div className="agenda">
        {(pros.data || []).map((p) => {
          const items = list.filter((a) => a.professional_id === p.id);
          return (
            <div key={p.id} className="col card" style={{ padding: '.75rem' }}>
              <h3><span className="dot" style={{ background: p.color }} />{p.name} <span className="muted small">({items.length})</span></h3>
              {!items.length && <div className="small muted">Sem marcações</div>}
              {items.map((a) => (
                <div key={a.id} className={`appt ${a.status}`} style={{ borderLeftColor: p.color }} onClick={() => setOpen(a)}>
                  <div className="row between"><span className="t">{a.start_at.slice(11)}–{a.end_at.slice(11)}</span><StatusBadge status={a.status} /></div>
                  <div><b>{a.client_name}</b></div>
                  <div className="small muted">{a.service_name} · {money(a.price)}{a.channel === 'balcao' ? ' · balcão' : ''}</div>
                  {a.client_notes && <div className="small">💬 {a.client_notes}</div>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="small muted">Estados: {Object.values(STATUS).join(' → ')}</div>
      {open && <AppointmentModal appt={open} onClose={() => setOpen(null)} onSaved={appts.reload} />}
    </div>
  );
}
