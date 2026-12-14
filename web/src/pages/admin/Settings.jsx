import { useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { ErrorBox, Field } from '../../components/ui';

const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export default function Settings() {
  const { settings, refreshSettings } = useAuth();
  const [f, setF] = useState(settings);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  if (!f) return null;
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setMsg(''); };
  const toggleDay = (d) => setF({ ...f, closed_weekdays: f.closed_weekdays.includes(d) ? f.closed_weekdays.filter((x) => x !== d) : [...f.closed_weekdays, d] });
  const save = async () => {
    try { await api('/settings', { method: 'PUT', body: f }); await refreshSettings(); setMsg('Definições guardadas.'); setError(''); }
    catch (e) { setError(e.message); }
  };
  return (
    <div className="stack" style={{ maxWidth: 620 }}>
      <h1>Definições</h1>
      <div className="card stack">
        <Field label="Nome do salão"><input value={f.salon_name} onChange={set('salon_name')} /></Field>
        <Field label="Moeda"><input value={f.currency} onChange={set('currency')} /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Abre às"><input type="time" value={f.open_time} onChange={set('open_time')} /></Field>
          <Field label="Fecha às"><input type="time" value={f.close_time} onChange={set('close_time')} /></Field>
          <Field label="Intervalo entre horários (min)"><input type="number" step="5" value={f.slot_minutes} onChange={set('slot_minutes')} /></Field>
          <Field label="Pontos por cada 1 unidade gasta"><input type="number" step="0.01" value={f.points_per_currency} onChange={set('points_per_currency')} /></Field>
        </div>
        <Field label="Dias encerrados">
          <div className="chips">
            {DAYS.map((d, i) => (
              <button key={d} type="button" className={`chip ${f.closed_weekdays.includes(i) ? 'active' : ''}`} onClick={() => toggleDay(i)}>{d}</button>
            ))}
          </div>
        </Field>
        <ErrorBox error={error} />
        {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
        <button className="btn primary" onClick={save}>Guardar</button>
      </div>
    </div>
  );
}
