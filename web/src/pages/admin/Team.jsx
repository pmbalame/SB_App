import { useState } from 'react';
import { api } from '../../api';
import { ROLE_LABEL } from '../../format';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

/** Team accounts: administration, managers and the shared walk-in counter account ("balcao"). */
export default function Team() {
  const { data, error, reload } = useLoad(() => api('/staff'));
  const [edit, setEdit] = useState(null);
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Acessos</h1>
        <button className="btn primary" onClick={() => setEdit({ name: '', phone: '', email: '', role: 'manager', password: '', active: true })}>+ Novo acesso</button>
      </div>
      <div className="card small stack">
        <div><b>Administração</b>: acesso total — relatórios, preços, promoções, logótipo, definições e acessos.</div>
        <div><b>Gestão / Receção</b>: painel, agenda (confirmar, iniciar, concluir, pagamentos), clientes e vales. <u>Não faz marcações.</u></div>
        <div><b>Balcão (presencial)</b>: conta partilhada para marcar clientes que vêm ao salão ou telefonam. Entra com o utilizador <code>balcao</code>.</div>
      </div>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Nome</th><th>Utilizador (login)</th><th>Perfil</th><th>Estado</th></tr></thead>
          <tbody>
            {(data || []).map((u) => (
              <tr key={u.id} className="click" onClick={() => setEdit({ ...u, password: '' })}>
                <td><b>{u.name}</b></td><td>{u.phone}</td><td>{ROLE_LABEL[u.role]}</td><td>{u.active ? 'Ativo' : 'Desativado'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <UserModal u={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

/** Create/edit a team account. The counter account keeps its role; only name/password/active change. */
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
        {f.role !== 'counter' && <Field label="Email"><input value={f.email || ''} onChange={set('email')} /></Field>}
        {f.role !== 'counter' && (
          <Field label="Perfil">
            <select value={f.role} onChange={set('role')}><option value="manager">Gestão / Receção</option><option value="admin">Administração</option></select>
          </Field>
        )}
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
