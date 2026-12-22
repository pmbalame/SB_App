import { useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { fmtDate, money } from '../../format';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

/** Gift cards ("vales-oferta") sold at the desk and the loyalty rewards catalog. */
export default function Gifts() {
  const { user } = useAuth();
  const cards = useLoad(() => api('/gift-cards'));
  const rewards = useLoad(() => api(`/rewards${user.role === 'admin' ? '?all=1' : ''}`));
  const [newCard, setNewCard] = useState(null);
  const [created, setCreated] = useState(null);
  const [editReward, setEditReward] = useState(null);

  /** Cancels a gift card (admin). */
  const cancel = async (g) => {
    if (!confirm(`Cancelar o vale ${g.id}?`)) return;
    await api(`/gift-cards/${g.id}/cancel`, { method: 'POST' }); cards.reload();
  };

  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Vales-oferta e recompensas</h1>
        <button className="btn primary" onClick={() => setNewCard({ value: '', recipient_name: '', recipient_phone: '', buyer_name: '', message: '', expires_on: '' })}>+ Novo vale-oferta</button>
      </div>
      <ErrorBox error={cards.error || rewards.error} />
      {created && (
        <div className="card gold row between">
          <div>Vale criado: <b className="gold-text" style={{ fontSize: '1.3rem', letterSpacing: '.15em' }}>{created.code}</b> · {money(created.value)}</div>
          <button className="btn sm ghost" onClick={() => setCreated(null)}>✕</button>
        </div>
      )}
      <div className="card table-wrap">
        <h2>Vales-oferta</h2>
        <table>
          <thead><tr><th>Código</th><th>Para</th><th>Oferecido por</th><th>Valor</th><th>Saldo</th><th>Validade</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(cards.data || []).map((g) => (
              <tr key={g.id}>
                <td><b style={{ letterSpacing: '.1em' }}>{g.id}</b></td>
                <td>{g.recipient_name}<div className="small muted">{g.recipient_phone}</div></td>
                <td>{g.buyer_name}</td><td>{money(g.value)}</td><td><b>{money(g.balance)}</b></td>
                <td>{g.expires_on ? fmtDate(g.expires_on) : '—'}</td>
                <td>{g.status === 'active' ? 'Ativo' : g.status === 'used' ? 'Usado' : 'Cancelado'}</td>
                <td>{user.role === 'admin' && g.status === 'active' && <button className="btn sm ghost danger" onClick={() => cancel(g)}>Cancelar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {cards.data && !cards.data.length && <div className="empty">Ainda não há vales-oferta.</div>}
        <p className="small muted">Para usar um vale: ao concluir a marcação escolha o pagamento “Vale-oferta” e escreva o código.</p>
      </div>

      <div className="card">
        <div className="row between">
          <h2 style={{ margin: 0 }}>Recompensas por pontos</h2>
          {user.role === 'admin' && <button className="btn sm" onClick={() => setEditReward({ name: '', description: '', points_cost: 50, active: true })}>+ Recompensa</button>}
        </div>
        <p className="small muted">As clientes trocam pontos no salão: abra a ficha da cliente e escolha “Trocar pontos”.</p>
        {(rewards.data || []).map((r) => (
          <div key={r.id} className="list-item" style={{ opacity: r.active ? 1 : 0.5, cursor: user.role === 'admin' ? 'pointer' : 'default' }}
            onClick={() => user.role === 'admin' && setEditReward(r)}>
            <div className="grow"><b>{r.name}</b><div className="small muted">{r.description}</div></div>
            <b>{r.points_cost} pts</b>
          </div>
        ))}
        {rewards.data && !rewards.data.length && <div className="empty">Sem recompensas.</div>}
      </div>

      {newCard && <GiftModal f0={newCard} onClose={() => setNewCard(null)} onSaved={(g) => { setNewCard(null); setCreated(g); cards.reload(); }} />}
      {editReward && <RewardModal r={editReward} onClose={() => setEditReward(null)} onSaved={() => { setEditReward(null); rewards.reload(); }} />}
    </div>
  );
}

/** Issues a new gift card; the API generates the code. */
function GiftModal({ f0, onClose, onSaved }) {
  const [f, setF] = useState(f0);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try { onSaved(await api('/gift-cards', { method: 'POST', body: f })); } catch (e) { setError(e.message); }
  };
  return (
    <Modal title="Novo vale-oferta" onClose={onClose}>
      <div className="stack">
        <Field label="Valor"><input type="number" value={f.value} onChange={set('value')} autoFocus /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Para (nome)"><input value={f.recipient_name} onChange={set('recipient_name')} /></Field>
          <Field label="Telefone de quem recebe"><input value={f.recipient_phone} onChange={set('recipient_phone')} /></Field>
          <Field label="Oferecido por"><input value={f.buyer_name} onChange={set('buyer_name')} /></Field>
          <Field label="Válido até"><input type="date" value={f.expires_on} onChange={set('expires_on')} /></Field>
        </div>
        <Field label="Mensagem"><textarea value={f.message} onChange={set('message')} /></Field>
        <p className="small muted">Se indicar o telefone, a cliente vê o vale na app (em Ofertas).</p>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Criar vale</button>
      </div>
    </Modal>
  );
}

/** Create/edit a loyalty reward (admin). */
function RewardModal({ r, onClose, onSaved }) {
  const [f, setF] = useState(r);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    try { await api(r.id ? `/rewards/${r.id}` : '/rewards', { method: r.id ? 'PUT' : 'POST', body: f }); onSaved(); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title={r.id ? 'Editar recompensa' : 'Nova recompensa'} onClose={onClose}>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} placeholder="Ex.: Manicure grátis" /></Field>
        <Field label="Descrição"><input value={f.description} onChange={set('description')} /></Field>
        <Field label="Custo em pontos"><input type="number" value={f.points_cost} onChange={set('points_cost')} /></Field>
        <label className="row small"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Disponível</label>
        <ErrorBox error={error} />
        <button className="btn primary block" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}
