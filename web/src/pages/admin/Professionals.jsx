import { useState } from 'react';
import { api } from '../../api';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

/** Professionals (admin): name, specialty, agenda color, active flag. */
export default function Professionals() {
  const { data, error, reload } = useLoad(() => api('/professionals?all=1'));
  const [edit, setEdit] = useState(null);
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Profissionais</h1>
        <button className="btn primary" onClick={() => setEdit({ name: '', specialty: '', color: '#8A5CF0', active: 1 })}>+ Nova profissional</button>
      </div>
      <ErrorBox error={error} />
      <div className="grid two">
        {(data || []).map((p) => (
          <div key={p.id} className="card service-card row" onClick={() => setEdit(p)} style={{ opacity: p.active ? 1 : 0.5 }}>
            <span className="dot" style={{ background: p.color, width: 18, height: 18 }} />
            <div className="grow"><b>{p.name}</b><div className="small muted">{p.specialty || '—'}{!p.active && ' · inativa'}</div></div>
          </div>
        ))}
      </div>
      {edit && <ProModal p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function ProModal({ p, onClose, onSaved }) {
  const [f, setF] = useState(p);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value });
  const save = async () => {
    try { await api(p.id ? `/professionals/${p.id}` : '/professionals', { method: p.id ? 'PUT' : 'POST', body: f }); onSaved(); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title={p.id ? 'Editar profissional' : 'Nova profissional'} onClose={onClose}>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Especialidade"><input value={f.specialty || ''} onChange={set('specialty')} /></Field>
        <Field label="Cor na agenda"><input type="color" value={f.color} onChange={set('color')} style={{ height: 44 }} /></Field>
        <label className="row small"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Ativa (recebe marcações)</label>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
