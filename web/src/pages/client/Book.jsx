import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { addDays, dayNum, fmtDate, fmtDuration, money, monthShort, todayStr, weekdayShort } from '../../format';
import { notify } from '../../notify';
import { useRealtime } from '../../realtime';
import { ErrorBox, Field, useLoad } from '../../components/ui';

export default function Book() {
  const nav = useNavigate();
  const { settings } = useAuth();
  const services = useLoad(() => api('/services'));
  const pros = useLoad(() => api('/professionals'));
  const [step, setStep] = useState(0);
  const [service, setService] = useState(null);
  const [proId, setProId] = useState('');
  const [date, setDate] = useState(null);
  const [time, setTime] = useState(null);
  const [notes, setNotes] = useState('');
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const days = useMemo(() => {
    const closed = settings?.closed_weekdays || [];
    const out = [];
    for (let i = 0; out.length < 21 && i < 40; i++) {
      const d = addDays(todayStr(), i);
      if (!closed.includes(new Date(`${d}T12:00`).getDay())) out.push(d);
    }
    return out;
  }, [settings]);

  const loadSlots = () => {
    if (!service || !date) return;
    setSlots(null);
    api(`/availability?date=${date}&service_id=${service.id}${proId ? `&professional_id=${proId}` : ''}`)
      .then(setSlots).catch((e) => setError(e.message));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadSlots, [service, date, proId]);
  // Se outra pessoa ocupar um horário, a lista atualiza-se sozinha.
  useRealtime((e) => e === 'appointment' && step === 2 && loadSlots());

  const byCategory = useMemo(() => {
    const m = {};
    (services.data || []).forEach((s) => { (m[s.category || 'Outros'] ||= []).push(s); });
    return m;
  }, [services.data]);

  const confirm = async () => {
    setBusy(true); setError('');
    try {
      await api('/appointments', { method: 'POST', body: {
        service_id: service.id, professional_id: proId || null, start_at: `${date}T${time}`, client_notes: notes,
      } });
      notify('Pedido de marcação enviado', `${service.name} · ${fmtDate(date)} às ${time}. O salão vai confirmar.`);
      nav('/');
    } catch (e) { setError(e.message); loadSlots(); setTime(null); } finally { setBusy(false); }
  };

  const proName = (id) => pros.data?.find((p) => p.id === Number(id))?.name;

  return (
    <div className="stack">
      <h1>Nova marcação</h1>
      <div className="steps">{[0, 1, 2, 3].map((i) => <div key={i} className={i <= step ? 'on' : ''} />)}</div>
      <ErrorBox error={error || services.error} />

      {step === 0 && (
        <>
          <h2>1. Escolha o serviço</h2>
          {Object.entries(byCategory).map(([cat, list]) => (
            <div key={cat} className="stack">
              <h3 className="muted">{cat}</h3>
              <div className="grid two">
                {list.map((s) => (
                  <div key={s.id} className={`card service-card ${service?.id === s.id ? 'active' : ''}`}
                    onClick={() => { setService(s); setStep(1); }}>
                    <div className="row between"><b>{s.name}</b><span className="gold-text"><b>{money(s.price)}</b></span></div>
                    <div className="small muted">{fmtDuration(s.duration_min)}{s.description ? ` · ${s.description}` : ''}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {step === 1 && (
        <>
          <h2>2. Com quem?</h2>
          <div className="chips">
            <button className={`chip ${proId === '' ? 'active' : ''}`} onClick={() => { setProId(''); setStep(2); }}>Sem preferência</button>
            {(pros.data || []).map((p) => (
              <button key={p.id} className={`chip ${String(proId) === String(p.id) ? 'active' : ''}`}
                onClick={() => { setProId(p.id); setStep(2); }}>
                {p.name}{p.specialty ? <span className="muted small"> · {p.specialty}</span> : null}
              </button>
            ))}
          </div>
          <div><button className="btn ghost sm" onClick={() => setStep(0)}>← Voltar</button></div>
        </>
      )}

      {step === 2 && (
        <>
          <h2>3. Dia e hora</h2>
          <div className="chips" style={{ flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 4 }}>
            {days.map((d) => (
              <button key={d} className={`chip ${date === d ? 'active' : ''}`} style={{ minWidth: 64, textAlign: 'center' }}
                onClick={() => { setDate(d); setTime(null); }}>
                <div className="small">{weekdayShort(d)}</div><b>{dayNum(d)}</b><div className="small">{monthShort(d)}</div>
              </button>
            ))}
          </div>
          {date && (
            <div className="card">
              {!slots ? <div className="muted">A procurar horários…</div>
                : !slots.length ? <div className="empty">Sem horários livres neste dia. Experimente outro dia.</div>
                : <div className="chips">{slots.map((s) => (
                  <button key={s.time} className={`chip ${time === s.time ? 'active' : ''}`} onClick={() => setTime(s.time)}>{s.time}</button>
                ))}</div>}
            </div>
          )}
          <div className="row">
            <button className="btn ghost sm" onClick={() => setStep(1)}>← Voltar</button>
            <button className="btn primary" disabled={!time} onClick={() => setStep(3)}>Continuar</button>
          </div>
        </>
      )}

      {step === 3 && (
        <div className="card gold stack">
          <h2>4. Confirmar</h2>
          <div><span className="muted">Serviço:</span> <b>{service.name}</b> ({fmtDuration(service.duration_min)})</div>
          <div><span className="muted">Profissional:</span> <b>{proId ? proName(proId) : 'Sem preferência'}</b></div>
          <div><span className="muted">Quando:</span> <b>{fmtDate(date, { weekday: true })} às {time}</b></div>
          <div><span className="muted">Preço:</span> <b className="gold-text">{money(service.price)}</b></div>
          <Field label="Observações para o salão (opcional)">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: alergias, preferências…" />
          </Field>
          <div className="row">
            <button className="btn ghost sm" onClick={() => setStep(2)}>← Voltar</button>
            <button className="btn primary grow" disabled={busy} onClick={confirm}>{busy ? 'A enviar…' : 'Confirmar marcação'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
