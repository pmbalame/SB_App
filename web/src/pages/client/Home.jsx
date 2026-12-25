import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { fmtDate, fmtDuration, money, nowStr } from '../../format';
import { notify } from '../../notify';
import { useRealtime } from '../../realtime';
import { useState } from 'react';
import { ErrorBox, StatusBadge, useLoad } from '../../components/ui';
import { useTenant } from '../../tenant';
import AssessmentModal from './AssessmentModal';
import Ads from '../../components/Ads';

export const STATUS_MSG = {
  confirmado: 'A sua marcação foi confirmada.',
  cancelado: 'A sua marcação foi cancelada.',
  concluido: 'Obrigado pela visita! Pode avaliar o serviço no histórico.',
  em_atendimento: 'O seu atendimento começou.',
};

/** Reloads the page data when one of my bookings changes (and my points after a completed service). */
export function useClientLive(reload) {
  const { refreshUser } = useAuth();
  useRealtime((event, p) => {
    if (event !== 'appointment') return;
    reload();
    if (p.event === 'updated' && p.appointment.status === 'concluido') refreshUser();
  });
}

/** Client home: points, upcoming bookings, current promotions and a reminder to assess the last service. */
export default function ClientHome() {
  const { user } = useAuth();
  const { tenant } = useTenant();
  const { data, error, reload } = useLoad(() => api('/appointments'));
  const promos = useLoad(() => api('/promotions'));
  const [rating, setRating] = useState(null);
  useClientLive(reload);
  const upcoming = (data || []).filter((a) => ['pendente', 'confirmado', 'em_atendimento'].includes(a.status) && a.end_at >= nowStr())
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
  const toRate = tenant.assessment?.enabled !== false
    && (data || []).filter((a) => a.status === 'concluido' && !a.rating).sort((a, b) => b.start_at.localeCompare(a.start_at))[0];

  return (
    <div className="stack">
      <h1>Olá, <span className="gold-text">{user.name.split(' ')[0]}</span></h1>
      <Ads placement="client_home" />
      <div className="grid two">
        <div className="card gold">
          <div className="kpi"><div className="label">Pontos de fidelização</div></div>
          <div className="hero-points gold-text" style={{ margin: '.4rem 0' }}>{user.points}</div>
          <div className="small muted">Ganha pontos em cada serviço concluído. Veja as recompensas em <Link to="/ofertas">Ofertas</Link>.</div>
        </div>
        <div className="card">
          <h2>Cuide de si</h2>
          <p className="muted small">Marque o seu próximo tratamento em menos de um minuto.</p>
          <Link to="/marcar" className="btn primary">Fazer marcação</Link>
        </div>
      </div>

      {toRate && (
        <div className="card gold row between">
          <div><b>Como correu o seu último serviço?</b><div className="small muted">{toRate.service_name} · {fmtDate(toRate.start_at)}</div></div>
          <button className="btn primary sm" onClick={() => setRating(toRate)}>Avaliar</button>
        </div>
      )}
      {promos.data?.length > 0 && (
        <Link to="/ofertas" className="card promo-banner">
          <b>% {promos.data[0].name}</b>
          <div className="small">{promos.data[0].description || 'Veja as promoções em curso.'}</div>
        </Link>
      )}

      <div className="card">
        <h2>Próximas marcações</h2>
        <ErrorBox error={error} />
        {data && !upcoming.length && <div className="empty">Não tem marcações agendadas.</div>}
        {upcoming.map((a) => <UpcomingItem key={a.id} a={a} onChange={reload} />)}
      </div>
      {rating && <AssessmentModal appt={rating} onClose={() => setRating(null)} onDone={() => { setRating(null); reload(); }} />}
    </div>
  );
}

/** One upcoming booking with a cancel button while it is still pending/confirmed. */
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
