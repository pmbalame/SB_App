import { useState } from 'react';
import { api } from '../../api';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

export default function Team() {
  const { data, error, reload } = useLoad(() => api('/staff'));
  const [edit, setEdit] = useState(null);
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Acessos à gestão</h1>
        <button className="btn primary" onClick={() => setEdit({ name: '', phone: '', email: '', role: 'staff', password: '', active: 1 })}>+ Novo acesso</button>
      </div>
      <p className="muted small"><b>Administração</b>: acesso total (relatórios, preços, definições). <b>Receção</b>: painel, agenda e clientes.</p>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Nome</th><th>Telefone (login)</th><th>Perfil</th><th>Estado</th></tr></thead>
          <tbody>
            {(data || []).map((u) => (
              <tr key={u.id} className="click" onClick={() => setEdit({ ...u, password: '' })}>
                <td><b>{u.name}</b></td><td>{u.phone}</td><td>{u.role === 'admin' ? 'Administração' : 'Receção'}</td><td>{u.active ? 'Ativo' : 'Desativado'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserModal u={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function UserModal({ u, onClose, onSaved }) {
  const [f, setF] = useState(u);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    try {
      const body = { ...f };
      if (!body.password) delete body.password;
      await api(u.id ? `/staff/${u.id}` : '/staff', { method: u.id ? 'PUT' : 'POST', body });
      onSaved();
    } catch (e) { setError(e.message); }
  };
  return (
    <Modal title={u.id ? 'Editar acesso' : 'Novo acesso'} onClose={onClose}>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Telefone (usado para entrar)"><input value={f.phone} onChange={set('phone')} disabled={!!u.id} /></Field>
        <Field label="Email"><input value={f.email || ''} onChange={set('email')} /></Field>
        <Field label="Perfil">
          <select value={f.role} onChange={set('role')}><option value="staff">Receção</option><option value="admin">Administração</option></select>
        </Field>
        <Field label={u.id ? 'Nova palavra-passe (deixe vazio para manter)' : 'Palavra-passe'}>
          <input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
        {u.id && <label className="row small"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Conta ativa</label>}
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
