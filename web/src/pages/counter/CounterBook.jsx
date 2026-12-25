import { useEffect, useState } from 'react';
import { api } from '../../api';
import { useTenant } from '../../tenant';
import { ErrorBox, Field } from '../../components/ui';
import Book from '../client/Book';

/**
 * Walk-in ("presencial") booking for clients who don't use the app. The shared counter account
 * finds the client by phone/name (or types a new one) and then follows the same 4 booking steps.
 */
export default function CounterBook() {
  const { tenant } = useTenant();
  const [client, setClient] = useState(null); // { id, name, phone } or { new_client: { name, phone } }
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [newC, setNewC] = useState(null);
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');

  // Search existing clients as the receptionist types (from 3 characters).
  useEffect(() => {
    if (q.trim().length < 3) { setFound([]); return undefined; }
    const t = setTimeout(() => api(`/clients?q=${encodeURIComponent(q)}`).then(setFound).catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [q]);

  /** Starts over for the next client. */
  const reset = () => { setClient(null); setQ(''); setFound([]); setNewC(null); setDone(null); };

  if (done) {
    return (
      <div className="stack big-ui" style={{ maxWidth: 560 }}>
        <div className="card gold stack center">
          <h1>✓ Marcação registada</h1>
          <div style={{ fontSize: '1.2rem' }}><b>{done.client_name}</b></div>
          <div>{done.service_name}</div>
          <div><b>{done.start_at.slice(8, 10)}/{done.start_at.slice(5, 7)} às {done.start_at.slice(11)}</b> com {done.professional_name}</div>
          <p className="small muted">Diga à cliente o dia e a hora. Pode também criar conta na app de {tenant.name} com o mesmo telefone para ver as marcações.</p>
          <button className="btn primary block" onClick={reset}>Próxima cliente</button>
        </div>
      </div>
    );
  }

  if (client) {
    return (
      <div className="stack">
        <div className="card row between">
          <div><span className="muted small">Cliente</span><div><b>{client.name || client.new_client.name}</b> · {client.phone || client.new_client.phone}</div></div>
          <button className="btn sm ghost" onClick={reset}>Trocar</button>
        </div>
        <Book client={client} onDone={setDone} big />
      </div>
    );
  }

  return (
    <div className="stack big-ui" style={{ maxWidth: 620 }}>
      <h1>Marcação presencial</h1>
      <p className="muted">Para clientes que marcam no salão ou por telefone.</p>
      <ErrorBox error={error} />
      {!newC ? (
        <div className="card stack">
          <Field label="Telefone ou nome da cliente">
            <input inputMode="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="84 123 4567" autoFocus />
          </Field>
          {found.slice(0, 8).map((c) => (
            <button key={c.id} className="list-item btn block" style={{ justifyContent: 'space-between' }} onClick={() => setClient(c)}>
              <b>{c.name}</b><span className="muted">{c.phone}</span>
            </button>
          ))}
          {q.trim().length >= 3 && !found.length && <div className="small muted">Nenhuma cliente encontrada.</div>}
          <button className="btn block" onClick={() => setNewC({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '' })}>+ Cliente nova</button>
        </div>
      ) : (
        <div className="card stack">
          <Field label="Nome"><input value={newC.name} onChange={(e) => setNewC({ ...newC, name: e.target.value })} autoFocus /></Field>
          <Field label="Telefone"><input type="tel" value={newC.phone} onChange={(e) => setNewC({ ...newC, phone: e.target.value })} /></Field>
          <div className="row">
            <button className="btn ghost" onClick={() => setNewC(null)}>← Procurar</button>
            <button className="btn primary grow" disabled={!newC.name.trim() || newC.phone.replace(/\D/g, '').length < 8}
              onClick={() => setClient({ new_client: newC })}>Continuar</button>
          </div>
        </div>
      )}
    </div>
  );
}
