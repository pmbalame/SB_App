import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { fmtDate, fmtDuration, money, nowStr } from '../../format';
import { notify } from '../../notify';
import { useRealtime } from '../../realtime';
import { ErrorBox, StatusBadge, useLoad } from '../../components/ui';

export const STATUS_MSG = {
  confirmado: 'A sua marcação foi confirmada.',
  cancelado: 'A sua marcação foi cancelada.',
  concluido: 'Obrigado pela visita! Pode avaliar o serviço no histórico.',
  em_atendimento: 'O seu atendimento começou.',
};

export function useClientLive(reload) {
  const { refreshUser } = useAuth();
  useRealtime((event, p) => {
    if (event !== 'appointment') return;
    reload();
    if (p.event === 'updated' && p.appointment.status === 'concluido') refreshUser();
  });
}

export default function ClientHome() {
  const { user } = useAuth();
  const { data, error, reload } = useLoad(() => api('/appointments?status=pendente,confirmado,em_atendimento'));
  useClientLive(reload);
  const upcoming = (data || []).filter((a) => a.end_at >= nowStr());

  return (
    <div className="stack">
      <h1>Olá, <span className="gold-text">{user.name.split(' ')[0]}</span></h1>
      <div className="grid two">
        <div className="card gold">
          <div className="kpi"><div className="label">Pontos de fidelização</div></div>
          <div className="hero-points gold-text" style={{ margin: '.4rem 0' }}>{user.points}</div>
          <div className="small muted">Ganha pontos em cada serviço concluído. Pergunte no salão pelas recompensas.</div>
        </div>
        <div className="card">
          <h2>Cuide de si</h2>
          <p className="muted small">Marque o seu próximo tratamento em menos de um minuto.</p>
          <Link to="/marcar" className="btn primary">Fazer marcação</Link>
        </div>
      </div>

      <div className="card">
        <h2>Próximas marcações</h2>
        <ErrorBox error={error} />
        {data && !upcoming.length && <div className="empty">Não tem marcações agendadas.</div>}
        {upcoming.map((a) => <UpcomingItem key={a.id} a={a} onChange={reload} />)}
      </div>
    </div>
  );
}

function UpcomingItem({ a, onChange }) {
  const cancel = async () => {
    if (!confirm('Cancelar esta marcação?')) return;
    try { await api(`/appointments/${a.id}`, { method: 'PATCH', body: { status: 'cancelado' } }); onChange(); }
    catch (e) { notify('Não foi possível cancelar', e.message); }
  };
  return (
    <div className="list-item">
      <div className="time-chip">{a.start_at.slice(11, 16)}</div>
      <div className="grow">
        <b>{a.service_name}</b>
        <div className="small muted">{fmtDate(a.start_at, { weekday: true })} · {fmtDuration(a.duration_min)} · com {a.professional_name}</div>
        <div className="row" style={{ marginTop: 6, gap: '.5rem' }}>
          <b className="small">{money(a.price)}</b>
          <StatusBadge status={a.status} />
          {['pendente', 'confirmado'].includes(a.status) && <button className="btn sm danger ghost" onClick={cancel}>Cancelar</button>}
        </div>
      </div>
    </div>
  );
}
