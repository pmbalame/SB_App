import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { fmtDateTime, GIFT_METHOD, money, PAYMENT_METHODS, STATUS } from '../../format';
import { ErrorBox, Field, Modal, Stars, StatusBadge } from '../../components/ui';

/**
 * Appointment details and staff actions: quick status buttons (confirm, start, complete, no-show),
 * price, payment method (gift card code when "Vale-oferta"), reschedule and internal notes.
 */
export function AppointmentModal({ appt, onClose, onSaved }) {
  const { settings } = useAuth();
  const methods = settings?.payment_methods?.length ? settings.payment_methods : PAYMENT_METHODS;
  const [f, setF] = useState({
    status: appt.status, price: appt.price, payment_method: appt.payment_method || '', gift_card_code: appt.gift_card_code || '',
    internal_notes: appt.internal_notes || '', start_at: appt.start_at, professional_id: appt.professional_id || '',
  });
  const [pros, setPros] = useState([]);
  const [gift, setGift] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/professionals').then(setPros); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  /** Checks a gift card's balance before using it. */
  const checkGift = async () => {
    setGift(null);
    try { setGift(await api(`/gift-cards/${encodeURIComponent(f.gift_card_code.trim())}`)); } catch (e) { setGift({ error: e.message }); }
  };

  /** Sends only the fields that changed (plus `override`, e.g. a quick status). */
  const save = async (override = {}) => {
    setBusy(true); setError('');
    const body = { ...f, ...override };
    if (body.start_at === appt.start_at) delete body.start_at;
    if (body.professional_id === appt.professional_id) delete body.professional_id;
    if (Number(body.price) === appt.price) delete body.price;
    try { onSaved(await api(`/appointments/${appt.id}`, { method: 'PATCH', body })); onClose(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const quick = {
    pendente: [['confirmado', 'Confirmar'], ['cancelado', 'Cancelar']],
    confirmado: [['em_atendimento', 'Iniciar atendimento'], ['faltou', 'Faltou']],
    em_atendimento: [['concluido', 'Concluir']],
  }[appt.status] || [];

  return (
    <Modal title="Marcação" onClose={onClose}>
      <div className="stack">
        <div className="row between">
          <div>
            <b style={{ fontSize: '1.1rem' }}>{appt.service_name}</b>
            <div className="muted small">{fmtDateTime(appt.start_at)} – {appt.end_at.slice(11)} · {appt.channel === 'balcao' ? 'marcado no balcão' : 'marcado na app'}</div>
          </div>
          <StatusBadge status={appt.status} />
        </div>
        <div className="card" style={{ padding: '.75rem' }}>
          <Link to={`/gestao/clientes/${appt.client_id}`} onClick={onClose}><b>{appt.client_name}</b></Link>
          <div className="small muted">{appt.client_phone}</div>
          {appt.client_notes && <div className="small" style={{ marginTop: 6 }}>💬 {appt.client_notes}</div>}
          {appt.discount > 0 && <div className="small promo-tag">% {appt.promotion_name}: -{money(appt.discount)} (preço base {money(appt.list_price)})</div>}
          {appt.rating && <div className="small"><Stars value={appt.rating} /> {appt.review}</div>}
        </div>

        {quick.length > 0 && (
          <div className="row">
            {quick.map(([s, label]) => (
              <button key={s} className={`btn ${s === 'cancelado' || s === 'faltou' ? 'danger' : 'primary'}`} disabled={busy}
                onClick={() => (s === 'concluido' && !f.payment_method ? setError('Indique o método de pagamento antes de concluir.') : save({ status: s }))}>
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Preço"><input type="number" value={f.price} onChange={set('price')} /></Field>
          <Field label="Pagamento">
            <select value={f.payment_method} onChange={set('payment_method')}>
              <option value="">—</option>
              {methods.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          {f.payment_method === GIFT_METHOD && (
            <Field label="Código do vale-oferta">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input value={f.gift_card_code} onChange={(e) => { setF({ ...f, gift_card_code: e.target.value.toUpperCase() }); setGift(null); }} />
                <button type="button" className="btn sm" onClick={checkGift}>Ver saldo</button>
              </div>
              {gift && <span className="small" style={{ color: gift.error ? 'var(--danger)' : 'var(--ok)' }}>{gift.error || `Saldo: ${money(gift.balance)} · ${gift.status === 'active' ? 'ativo' : gift.status}`}</span>}
            </Field>
          )}
          <Field label="Data e hora"><input type="datetime-local" value={f.start_at} onChange={set('start_at')} /></Field>
          <Field label="Profissional">
            <select value={f.professional_id} onChange={set('professional_id')}>
              {pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Estado">
          <select value={f.status} onChange={set('status')}>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Notas internas (só a equipa vê)"><textarea value={f.internal_notes} onChange={set('internal_notes')} /></Field>
        <ErrorBox error={error} />
        <button className="btn primary block" disabled={busy} onClick={() => save()}>Guardar alterações</button>
      </div>
    </Modal>
  );
}
