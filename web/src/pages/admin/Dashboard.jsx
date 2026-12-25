import { useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { addDays, fmtDate, fmtDateTime, money, nowStr, todayStr } from '../../format';
import { chime, notify } from '../../notify';
import { useRealtime } from '../../realtime';
import { ErrorBox, LiveIndicator, StatusBadge, useLoad } from '../../components/ui';
import { AppointmentModal } from './AppointmentModal';
import Ads from '../../components/Ads';

/** Live dashboard: today's revenue and queue, pending requests (confirm with one tap), birthdays. */
export default function Dashboard() {
  const { user } = useAuth();
  const stats = useLoad(() => api('/dashboard'));
  const today = useLoad(() => api(`/appointments?from=${todayStr()}&to=${addDays(todayStr(), 1)}`));
  const pending = useLoad(() => api(`/appointments?status=pendente&from=${nowStr()}`));
  const [open, setOpen] = useState(null);

  const reloadAll = () => { stats.reload(); today.reload(); pending.reload(); };
  useRealtime((event, p) => {
    if (event !== 'appointment') return;
    reloadAll();
    if (p.event === 'created' && p.appointment.channel === 'app') {
      chime();
      notify('Nova marcação', `${p.appointment.client_name} · ${p.appointment.service_name} · ${fmtDateTime(p.appointment.start_at)}`);
    } else if (p.event === 'updated' && p.appointment.status === 'cancelado') {
      notify('Marcação cancelada', `${p.appointment.client_name} · ${fmtDateTime(p.appointment.start_at)}`);
    }
  });

  const s = stats.data;
  const now = nowStr();
  const list = (today.data || []).filter((a) => a.status !== 'cancelado');
  const current = list.filter((a) => a.status === 'em_atendimento');
  const next = list.filter((a) => ['pendente', 'confirmado'].includes(a.status) && a.end_at >= now);
  const late = next.filter((a) => a.start_at < now);

  /** Confirms a pending client request. */
  const confirm = async (a) => { await api(`/appointments/${a.id}`, { method: 'PATCH', body: { status: 'confirmado' } }); };

  return (
    <div className="stack">
      <div className="row between">
        <div>
          <h1 style={{ marginBottom: 0 }}>Painel</h1>
          <div className="muted small">{fmtDate(todayStr(), { weekday: true })} · <LiveIndicator /></div>
        </div>
      </div>
      <ErrorBox error={stats.error || today.error} />
      <Ads placement="staff_dashboard" />

      {s && (
        <div className="grid kpis">
          <div className="card kpi gold"><div className="label">Faturação hoje</div><div className="value gold-text">{money(s.day.revenue)}</div><div className="sub">+ {money(s.day.expected)} previsto</div></div>
          <div className="card kpi"><div className="label">Marcações hoje</div><div className="value">{s.day.total}</div><div className="sub">{s.day.done} concluídas · {s.day.waiting} por atender</div></div>
          <div className="card kpi"><div className="label">Em atendimento</div><div className="value">{s.day.in_service}</div><div className="sub">{s.day.no_show} faltas hoje</div></div>
          <div className="card kpi"><div className="label">Por confirmar</div><div className="value" style={{ color: s.pending ? 'var(--gold-2)' : undefined }}>{s.pending}</div><div className="sub">pedidos de clientes</div></div>
          {user.role === 'admin' && <div className="card kpi"><div className="label">Faturação do mês</div><div className="value">{money(s.month.revenue)}</div><div className="sub">{s.month.done} serviços · {s.month.new_clients} clientes novos</div></div>}
        </div>
      )}

      {s?.birthdays?.length > 0 && (
        <div className="card gold small">🎂 Aniversário hoje: {s.birthdays.map((b) => `${b.name} (${b.phone})`).join(', ')}</div>
      )}

      <div className="grid two">
        <div className="card">
          <h2>Agora e a seguir</h2>
          {current.map((a) => <Row key={a.id} a={a} onClick={() => setOpen(a)} />)}
          {late.length > 0 && <div className="small" style={{ color: 'var(--danger)', margin: '.5rem 0' }}>⚠ {late.length} cliente(s) com atraso</div>}
          {next.slice(0, 8).map((a) => <Row key={a.id} a={a} onClick={() => setOpen(a)} />)}
          {today.data && !current.length && !next.length && <div className="empty">Sem mais marcações para hoje.</div>}
        </div>
        <div className="card">
          <h2>Pedidos por confirmar</h2>
          {pending.data && !pending.data.length && <div className="empty">Tudo confirmado ✓</div>}
          {(pending.data || []).slice(0, 10).map((a) => (
            <div className="list-item" key={a.id}>
              <div className="grow" style={{ cursor: 'pointer' }} onClick={() => setOpen(a)}>
                <b>{a.client_name}</b>
                <div className="small muted">{a.service_name} · {fmtDateTime(a.start_at)} · {a.professional_name}</div>
              </div>
              <button className="btn sm primary" onClick={() => confirm(a)}>Confirmar</button>
            </div>
          ))}
        </div>
      </div>
      {open && <AppointmentModal appt={open} onClose={() => setOpen(null)} onSaved={reloadAll} />}
    </div>
  );
}

/** One appointment line (time, professional color, client, service, status). */
function Row({ a, onClick }) {
  return (
    <div className="list-item" style={{ cursor: 'pointer' }} onClick={onClick}>
      <div className="time-chip">{a.start_at.slice(11, 16)}</div>
      <span className="dot" style={{ background: a.professional_color }} />
      <div className="grow">
        <b>{a.client_name}</b>
        <div className="small muted">{a.service_name} · {a.professional_name}</div>
      </div>
      <StatusBadge status={a.status} />
    </div>
  );
}
