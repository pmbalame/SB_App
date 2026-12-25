import { useState } from 'react';
import { api } from '../../api';
import { fmtDate, money, WEEKDAYS } from '../../format';
import { ErrorBox, Field, Modal, useLoad } from '../../components/ui';

/** Promotions ("sales"): % or fixed discounts per service, date range, weekdays and optional promo code. */
export default function Promotions() {
  const { data, error, reload } = useLoad(() => api('/promotions?all=1'));
  const services = useLoad(() => api('/services?all=1'));
  const [edit, setEdit] = useState(null);
  /** Sends the promotion as a notification to every client (once a day per promotion). */
  const announce = async (p) => {
    if (!confirm(`Enviar "${p.name}" como notificação a todas as clientes?`)) return;
    try { const r = await api(`/promotions/${p.id}/announce`, { method: 'POST' }); alert(`Anúncio enviado. ${r.clients} clientes com notificações ativas recebem no telemóvel; todas veem na caixa de alertas.`); }
    catch (e) { alert(e.message); }
  };
  const svcName = (id) => services.data?.find((s) => s.id === id)?.name || '?';
  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Promoções</h1>
        <button className="btn primary" onClick={() => setEdit({ name: '', description: '', type: 'percent', value: 10, service_ids: [], weekdays: [], starts_on: '', ends_on: '', code: '', active: true })}>+ Nova promoção</button>
      </div>
      <p className="small muted">O preço com desconto aparece automaticamente às clientes. Promoções com código só se aplicam a quem escrever o código ao marcar.</p>
      <ErrorBox error={error} />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Promoção</th><th>Desconto</th><th>Serviços</th><th>Período</th><th>Código</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {(data || []).map((p) => (
              <tr key={p.id} className="click" onClick={() => setEdit(p)} style={{ opacity: p.active ? 1 : 0.5 }}>
                <td><b>{p.name}</b><div className="small muted">{p.description}</div></td>
                <td>{p.type === 'percent' ? `${p.value}%` : money(p.value)}</td>
                <td className="small">{p.service_ids.length ? p.service_ids.map(svcName).join(', ') : 'Todos'}</td>
                <td className="small">{p.starts_on ? fmtDate(p.starts_on) : '—'} → {p.ends_on ? fmtDate(p.ends_on) : 'sem fim'}{p.weekdays?.length ? ` · ${p.weekdays.map((d) => WEEKDAYS[d].slice(0, 3)).join(', ')}` : ''}</td>
                <td>{p.code || '—'}</td><td>{p.active ? 'Ativa' : 'Inativa'}</td>
                <td onClick={(e) => e.stopPropagation()}>{p.active && <button className="btn sm" onClick={() => announce(p)} title="Enviar notificação a todas as clientes">📣 Anunciar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.length && <div className="empty">Ainda não criou promoções.</div>}
      </div>
      {edit && <PromoModal p={edit} services={services.data || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

/** Create/edit/delete a promotion. */
function PromoModal({ p, services, onClose, onSaved }) {
  const [f, setF] = useState(p);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggle = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const save = async () => {
    try { await api(p.id ? `/promotions/${p.id}` : '/promotions', { method: p.id ? 'PUT' : 'POST', body: f }); onSaved(); }
    catch (e) { setError(e.message); }
  };
  const remove = async () => {
    if (!confirm('Apagar esta promoção?')) return;
    await api(`/promotions/${p.id}`, { method: 'DELETE' }); onSaved();
  };
  return (
    <Modal title={p.id ? 'Editar promoção' : 'Nova promoção'} onClose={onClose} wide>
      <div className="stack">
        <Field label="Nome"><input value={f.name} onChange={set('name')} placeholder="Ex.: Dezembro dourado" /></Field>
        <Field label="Descrição (aparece às clientes)"><input value={f.description} onChange={set('description')} /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Tipo"><select value={f.type} onChange={set('type')}><option value="percent">Percentagem (%)</option><option value="fixed">Valor fixo</option></select></Field>
          <Field label={f.type === 'percent' ? 'Desconto (%)' : 'Desconto (valor)'}><input type="number" value={f.value} onChange={set('value')} /></Field>
          <Field label="Começa em"><input type="date" value={f.starts_on} onChange={set('starts_on')} /></Field>
          <Field label="Termina em"><input type="date" value={f.ends_on} onChange={set('ends_on')} /></Field>
        </div>
        <Field label="Serviços (nenhum selecionado = todos)">
          <div className="chips">{services.map((s) => (
            <button type="button" key={s.id} className={`chip ${f.service_ids.includes(s.id) ? 'active' : ''}`} onClick={() => toggle('service_ids', s.id)}>{s.name}</button>
          ))}</div>
        </Field>
        <Field label="Só nestes dias da semana (nenhum = todos)">
          <div className="chips">{WEEKDAYS.map((d, i) => (
            <button type="button" key={d} className={`chip ${f.weekdays.includes(i) ? 'active' : ''}`} onClick={() => toggle('weekdays', i)}>{d}</button>
          ))}</div>
        </Field>
        <Field label="Código promocional (opcional)"><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="Ex.: NATAL20" /></Field>
        <label className="row small"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Ativa</label>
        <ErrorBox error={error} />
        <div className="row">
          {p.id && <button className="btn danger ghost" onClick={remove}>Apagar</button>}
          <button className="btn primary grow" onClick={save}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
