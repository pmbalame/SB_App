import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { fmtDateTime, money, PAYMENT_METHODS, STATUS, todayStr } from '../../format';
import { ErrorBox, Field, Modal, Stars, StatusBadge } from '../../components/ui';

/** Detalhe e ações rápidas sobre uma marcação existente. */
export function AppointmentModal({ appt, onClose, onSaved }) {
  const [f, setF] = useState({
    status: appt.status, price: appt.price, payment_method: appt.payment_method || '',
    internal_notes: appt.internal_notes || '', start_at: appt.start_at, professional_id: appt.professional_id || '',
  });
  const [pros, setPros] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/professionals').then(setPros); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (override = {}) => {
    setBusy(true); setError('');
    const body = { ...f, ...override };
    if (body.start_at === appt.start_at) delete body.start_at;
    if (Number(body.professional_id) === appt.professional_id) delete body.professional_id;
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
            <div className="muted small">{fmtDateTime(appt.start_at)} – {appt.end_at.slice(11)}</div>
          </div>
          <StatusBadge status={appt.status} />
        </div>
        <div className="card" style={{ padding: '.75rem' }}>
          <Link to={`/gestao/clientes/${appt.client_id}`} onClick={onClose}><b>{appt.client_name}</b></Link>
          <div className="small muted">{appt.client_phone}</div>
          {appt.client_notes && <div className="small" style={{ marginTop: 6 }}>💬 {appt.client_notes}</div>}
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
              {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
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

/** Nova marcação feita pela receção (cliente existente ou novo). */
export function NewAppointmentModal({ onClose, onSaved, defaultDate, defaultClient }) {
  const [services, setServices] = useState([]);
  const [pros, setPros] = useState([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [client, setClient] = useState(defaultClient || null);
  const [newClient, setNewClient] = useState(null);
  const [f, setF] = useState({ service_id: '', professional_id: '', date: defaultDate || todayStr(), time: '', price: '', internal_notes: '' });
  const [slots, setSlots] = useState([]);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { api('/services').then(setServices); api('/professionals').then(setPros); }, []);
  useEffect(() => {
    if (q.length < 2) return setFound([]);
    const t = setTimeout(() => api(`/clients?q=${encodeURIComponent(q)}`).then(setFound), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!f.service_id || !f.date) return;
    api(`/availability?date=${f.date}&service_id=${f.service_id}${f.professional_id ? `&professional_id=${f.professional_id}` : ''}`)
      .then(setSlots).catch(() => setSlots([]));
  }, [f.service_id, f.date, f.professional_id]);

  const service = services.find((s) => s.id === Number(f.service_id));
  const save = async () => {
    setError('');
    try {
      const appt = await api('/appointments', { method: 'POST', body: {
        client_id: client?.id, new_client: newClient, service_id: f.service_id, professional_id: f.professional_id || null,
        start_at: `${f.date}T${f.time}`, price: f.price === '' ? undefined : f.price, internal_notes: f.internal_notes,
      } });
      onSaved(appt); onClose();
    } catch (e) { setError(e.message); }
  };

  return (
    <Modal title="Nova marcação" onClose={onClose}>
      <div className="stack">
        {client ? (
          <div className="row between card" style={{ padding: '.6rem .8rem' }}>
            <div><b>{client.name}</b><div className="small muted">{client.phone}</div></div>
            {!defaultClient && <button className="btn sm ghost" onClick={() => setClient(null)}>Trocar</button>}
          </div>
        ) : newClient ? (
          <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Field label="Nome do novo cliente"><input value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} /></Field>
            <Field label="Telefone"><input value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} /></Field>
            <button className="btn sm ghost" onClick={() => setNewClient(null)}>← Procurar existente</button>
          </div>
        ) : (
          <Field label="Cliente">
            <input placeholder="Procurar por nome ou telefone…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            {found.slice(0, 6).map((c) => (
              <div key={c.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setClient(c)}>
                <b>{c.name}</b><span className="muted small">{c.phone}</span>
              </div>
            ))}
            <button type="button" className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setNewClient({ name: q, phone: '' })}>+ Cliente novo</button>
          </Field>
        )}
        <Field label="Serviço">
          <select value={f.service_id} onChange={(e) => setF({ ...f, service_id: e.target.value, time: '' })}>
            <option value="">Escolher…</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name} — {money(s.price)}</option>)}
          </select>
        </Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Profissional">
            <select value={f.professional_id} onChange={set('professional_id')}>
              <option value="">Qualquer disponível</option>
              {pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Dia"><input type="date" value={f.date} onChange={set('date')} /></Field>
          <Field label="Hora">
            <input type="time" value={f.time} onChange={set('time')} list="free-slots" />
            <datalist id="free-slots">{slots.map((s) => <option key={s.time} value={s.time} />)}</datalist>
          </Field>
          <Field label="Preço"><input type="number" placeholder={service ? String(service.price) : ''} value={f.price} onChange={set('price')} /></Field>
        </div>
        {f.service_id && (
          <div className="chips">
            {slots.slice(0, 24).map((s) => (
              <button key={s.time} className={`chip ${f.time === s.time ? 'active' : ''}`} onClick={() => setF({ ...f, time: s.time })}>{s.time}</button>
            ))}
            {!slots.length && <span className="small muted">Sem horários livres (pode indicar a hora manualmente).</span>}
          </div>
        )}
        <Field label="Notas internas"><textarea value={f.internal_notes} onChange={set('internal_notes')} /></Field>
        <ErrorBox error={error} />
        <button className="btn primary block" disabled={!(client || newClient) || !f.service_id || !f.time} onClick={save}>Criar marcação</button>
      </div>
    </Modal>
  );
}
