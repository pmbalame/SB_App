import { useState } from 'react';
import { api } from '../../api';
import { fmtDuration, money } from '../../format';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

/** Services and prices (admin). Inactive services are hidden from booking. */
export default function Services() {
  const { data, error, reload } = useLoad(() => api('/services?all=1'));
  const [edit, setEdit] = useState(null);
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Serviços e preços</h1>
        <button className="btn primary" onClick={() => setEdit({ name: '', category: '', price: '', duration_min: 60, description: '', active: 1 })}>+ Novo serviço</button>
      </div>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Serviço</th><th>Categoria</th><th>Duração</th><th>Preço</th><th>Estado</th></tr></thead>
          <tbody>
            {(data || []).map((s) => (
              <tr key={s.id} className="click" onClick={() => setEdit(s)} style={{ opacity: s.active ? 1 : 0.5 }}>
                <td><b>{s.name}</b></td><td>{s.category}</td><td>{fmtDuration(s.duration_min)}</td><td>{money(s.price)}</td>
                <td>{s.active ? 'Ativo' : 'Inativo'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <ServiceModal s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function ServiceModal({ s, onClose, onSaved }) {
  const [f, setF] = useState(s);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value });
  const save = async () => {
    try { await api(s.id ? `/services/${s.id}` : '/services', { method: s.id ? 'PUT' : 'POST', body: f }); onSaved(); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title={s.id ? 'Editar serviço' : 'Novo serviço'} onClose={onClose}>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Categoria"><input value={f.category || ''} onChange={set('category')} placeholder="Cabelo, Unhas, Rosto, Corpo…" /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Preço"><input type="number" value={f.price} onChange={set('price')} /></Field>
          <Field label="Duração (minutos)"><input type="number" step="15" value={f.duration_min} onChange={set('duration_min')} /></Field>
        </div>
        <Field label="Descrição"><textarea value={f.description || ''} onChange={set('description')} /></Field>
        <label className="row small"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Disponível para marcação</label>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
