import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { fmtDate, money } from '../../format';
import { ErrorBox, Field, Modal } from '../../components/ui';

/** Client list with search; new clients can be added without an app account. */
export default function Clients() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => api(`/clients?q=${encodeURIComponent(q)}`).then(setList).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Clientes</h1>
        <button className="btn primary" onClick={() => setAdding(true)}>+ Novo cliente</button>
      </div>
      <input placeholder="Procurar por nome ou telefone…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Nome</th><th>Telefone</th><th>Visitas</th><th>Total gasto</th><th>Última visita</th><th>Pontos</th></tr></thead>
          <tbody>
            {(list || []).map((c) => (
              <tr key={c.id} className="click" onClick={() => nav(`/gestao/clientes/${c.id}`)}>
                <td><b>{c.name}</b>{!c.active && <span className="muted small"> (inativo)</span>}</td>
                <td>{c.phone}</td><td>{c.visits}</td><td>{money(c.total_spent)}</td>
                <td>{c.last_visit ? fmtDate(c.last_visit) : '—'}</td><td>{c.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list && !list.length && <div className="empty">Nenhum cliente encontrado.</div>}
      </div>
      {adding && <NewClientModal onClose={() => setAdding(false)} onSaved={(id) => nav(`/gestao/clientes/${id}`)} />}
    </div>
  );
}

function NewClientModal({ onClose, onSaved }) {
  const [f, setF] = useState({ name: '', phone: '', email: '', birthdate: '', internal_notes: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try { const r = await api('/clients', { method: 'POST', body: f }); onSaved(r.id); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Novo cliente" onClose={onClose}>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Telefone"><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input value={f.email} onChange={set('email')} /></Field>
        <Field label="Data de nascimento"><input type="date" value={f.birthdate} onChange={set('birthdate')} /></Field>
        <Field label="Notas internas (alergias, preferências…)"><textarea value={f.internal_notes} onChange={set('internal_notes')} /></Field>
        <p className="small muted">O cliente pode depois criar conta na app com o mesmo telefone e verá todo o histórico.</p>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
