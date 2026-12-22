import { useState } from 'react';
import { api } from '../../api';
import { useTenant } from '../../tenant';
import { ErrorBox, Field } from '../../components/ui';

/** Editor of the questionnaire clients answer after a completed service (stars or short text). */
export default function Assessment() {
  const { tenant, refresh } = useTenant();
  const [enabled, setEnabled] = useState(tenant.assessment?.enabled !== false);
  const [qs, setQs] = useState(tenant.assessment?.questions || []);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const upd = (i, patch) => { setQs(qs.map((q, j) => (j === i ? { ...q, ...patch } : q))); setMsg(''); };
  const save = async () => {
    try { await api('/assessment', { method: 'PUT', body: { enabled, questions: qs } }); await refresh(); setMsg('Questionário guardado.'); setError(''); }
    catch (e) { setError(e.message); }
  };
  return (
    <div className="stack" style={{ maxWidth: 680 }}>
      <h1>Avaliação após o serviço</h1>
      <p className="muted small">Quando um serviço é concluído, a cliente recebe um pedido para avaliar (estrelas + estas perguntas). Os resultados aparecem em Relatórios.</p>
      <div className="card stack">
        <label className="row"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Pedir avaliação às clientes</label>
        {qs.map((q, i) => (
          <div key={i} className="row" style={{ alignItems: 'flex-end' }}>
            <Field label={`Pergunta ${i + 1}`}><input value={q.label} onChange={(e) => upd(i, { label: e.target.value })} /></Field>
            <select value={q.type} onChange={(e) => upd(i, { type: e.target.value })} style={{ width: 'auto' }}>
              <option value="stars">Estrelas (1–5)</option><option value="text">Texto</option>
            </select>
            <button className="btn ghost sm danger" onClick={() => setQs(qs.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {qs.length < 10 && <button className="btn sm" onClick={() => setQs([...qs, { id: `q${Date.now().toString(36)}`, label: '', type: 'stars' }])}>+ Pergunta</button>}
        <ErrorBox error={error} />
        {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
        <button className="btn primary" onClick={save}>Guardar</button>
      </div>
    </div>
  );
}
