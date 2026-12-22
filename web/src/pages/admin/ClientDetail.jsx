import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { fmtDate, fmtDateTime, money } from '../../format';
import { useRealtime } from '../../realtime';
import { ErrorBox, Field, Stars, StatusBadge, useLoad } from '../../components/ui';
import { AppointmentModal } from './AppointmentModal';

/** Client card: totals, notes, loyalty rewards exchange and the full service history. */
export default function ClientDetail() {
  const { id } = useParams();
  const client = useLoad(() => api(`/clients/${id}`), [id]);
  const history = useLoad(() => api(`/appointments?client_id=${id}&order=desc`), [id]);
  const [open, setOpen] = useState(null);
  const rewards = useLoad(() => api('/rewards'));
  const [reward, setReward] = useState('');
  const [notes, setNotes] = useState(null);
  const [msg, setMsg] = useState('');
  useRealtime((e, p) => {
    if (e === 'appointment' && p.appointment.client_id === id) { client.reload(); history.reload(); }
  });

  const c = client.data;
  if (client.error) return <ErrorBox error={client.error} />;
  if (!c) return null;
  /** Saves the internal notes. */
  const saveNotes = async () => {
    await api(`/clients/${id}`, { method: 'PUT', body: { internal_notes: notes } });
    setMsg('Notas guardadas.'); client.reload(); setNotes(null);
  };

  /** Exchanges the client's points for the chosen reward. */
  const redeem = async () => {
    const r = rewards.data.find((x) => x.id === reward);
    if (!confirm(`Trocar ${r.points_cost} pontos por "${r.name}"?`)) return;
    try { await api(`/clients/${id}/redeem`, { method: 'POST', body: { reward_id: reward } }); setMsg(`Recompensa "${r.name}" registada.`); setReward(''); client.reload(); }
    catch (e) { setMsg(e.message); }
  };

  return (
    <div className="stack">
      <Link to="/gestao/clientes" className="small">← Clientes</Link>
      <div className="row between">
        <div>
          <h1 style={{ marginBottom: 0 }}>{c.name}</h1>
          <div className="muted">{c.phone}{c.email ? ` · ${c.email}` : ''}{c.birthdate ? ` · 🎂 ${fmtDate(c.birthdate)}` : ''}</div>
          <div className="small muted">Cliente desde {fmtDate(c.created_at)} · {c.has_account ? 'Usa a app' : 'Ainda sem conta na app'}</div>
        </div>
      </div>
      <div className="grid kpis">
        <div className="card kpi"><div className="label">Visitas</div><div className="value">{c.stats.visits}</div></div>
        <div className="card kpi gold"><div className="label">Total gasto</div><div className="value gold-text">{money(c.stats.total_spent)}</div></div>
        <div className="card kpi"><div className="label">Pontos</div><div className="value">{c.points}</div></div>
        <div className="card kpi"><div className="label">Serviço preferido</div><div className="value" style={{ fontSize: '1rem' }}>{c.favorite_service || '—'}</div></div>
        <div className="card kpi"><div className="label">Faltas / cancel.</div><div className="value">{c.stats.no_shows} / {c.stats.cancellations}</div></div>
        <div className="card kpi"><div className="label">Avaliação média</div><div className="value">{c.stats.avg_rating ? `${c.stats.avg_rating} ★` : '—'}</div></div>
      </div>
      <div className="card stack">
        <Field label="Notas internas (alergias, preferências, observações)">
          <textarea value={notes ?? c.internal_notes ?? ''} onChange={(e) => { setNotes(e.target.value); setMsg(''); }} />
        </Field>
        <div className="row">
          <button className="btn sm" disabled={notes === null} onClick={saveNotes}>Guardar notas</button>
          {msg && <span className="small" style={{ color: 'var(--ok)' }}>{msg}</span>}
        </div>
      </div>
      <div className="card stack">
        <h3>Trocar pontos por recompensa ({c.points} pontos)</h3>
        <div className="row">
          <select value={reward} onChange={(e) => setReward(e.target.value)} style={{ width: 'auto' }}>
            <option value="">Escolher recompensa…</option>
            {(rewards.data || []).map((r) => <option key={r.id} value={r.id} disabled={r.points_cost > c.points}>{r.name} — {r.points_cost} pts</option>)}
          </select>
          <button className="btn sm primary" disabled={!reward} onClick={redeem}>Trocar</button>
        </div>
      </div>
      <div className="card table-wrap">
        <h2>Histórico completo</h2>
        <table>
          <thead><tr><th>Data</th><th>Serviço</th><th>Profissional</th><th>Valor</th><th>Pagamento</th><th>Estado</th><th>Avaliação</th><th>Origem</th></tr></thead>
          <tbody>
            {(history.data || []).map((a) => (
              <tr key={a.id} className="click" onClick={() => setOpen(a)}>
                <td>{fmtDateTime(a.start_at)}</td><td>{a.service_name}</td><td>{a.professional_name}</td>
                <td>{money(a.price)}</td><td>{a.payment_method || '—'}</td><td><StatusBadge status={a.status} /></td>
                <td>{a.rating ? <Stars value={a.rating} /> : '—'}</td><td className="small muted">{a.channel === 'balcao' ? 'Balcão' : 'App'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {history.data && !history.data.length && <div className="empty">Sem histórico.</div>}
      </div>
      {open && <AppointmentModal appt={open} onClose={() => setOpen(null)} onSaved={() => { history.reload(); client.reload(); }} />}
    </div>
  );
}
