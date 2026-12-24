import { useState } from 'react';
import { api, apiBase, download } from '../../api';
import { addDays, fmtDate, todayStr } from '../../format';
import { ErrorBox, Field, useLoad } from '../../components/ui';

/** Power Query (M) snippet for Power BI / Excel: one table from the data API. */
const powerQuery = (key, path) => `let
  Fonte = Json.Document(Web.Contents("${apiBase()}", [
    RelativePath = "${path}",
    Query = [from = Date.ToText(Date.AddDays(DateTime.Date(DateTime.LocalNow()), -365), "yyyy-MM-dd")],
    Headers = [#"X-Api-Key" = "${key || 'COLE_AQUI_A_CHAVE'}"]
  ])),
  Tabela = Table.FromRecords(Fonte[data])
in
  Tabela`;

const prevMonth = () => { const d = addDays(`${todayStr().slice(0, 7)}-01`, -1); return d.slice(0, 7).replace('-', ''); };

/** Salon admin: API keys and integrations with Power BI, DHIS2, Primavera and webhooks. */
export default function Integrations() {
  const { data, error, reload } = useLoad(() => api('/integrations'));
  const services = useLoad(() => api('/services?all=1'));
  const [tab, setTab] = useState('powerbi');
  if (!data) return <ErrorBox error={error} />;
  const TABS = { powerbi: 'Power BI e Excel', dhis2: 'DHIS2', primavera: 'Primavera', webhooks: 'Webhooks', keys: 'Chaves da API' };
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <h1>Integrações</h1>
      <p className="small muted" style={{ marginTop: -8 }}>Ligue os dados do salão a outros sistemas. Endereço da API: <code>{apiBase()}</code></p>
      <div className="segmented" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {Object.entries(TABS).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'keys' && <Keys data={data} reload={reload} />}
      {tab === 'powerbi' && <PowerBI data={data} reload={reload} />}
      {tab === 'dhis2' && <Dhis2 data={data} reload={reload} />}
      {tab === 'primavera' && <Primavera data={data} reload={reload} services={services.data || []} />}
      {tab === 'webhooks' && <Webhooks data={data} reload={reload} />}
    </div>
  );
}

/** Creates a key and shows it once. */
function NewKey({ reload, suggested = '', onKey }) {
  const [name, setName] = useState(suggested);
  const [key, setKey] = useState(null);
  const [err, setErr] = useState('');
  const create = async () => {
    setErr('');
    try { const k = await api('/integrations/keys', { method: 'POST', body: { name } }); setKey(k.key); onKey?.(k.key); reload(); } catch (e) { setErr(e.message); }
  };
  if (key) {
    return (
      <div className="key-reveal stack">
        <b>Copie a chave agora — não volta a ser mostrada.</b>
        <pre className="code-box">{key}</pre>
        <button className="btn sm" onClick={() => navigator.clipboard?.writeText(key)}>Copiar</button>
      </div>
    );
  }
  return (
    <div className="row wrap">
      <input placeholder="Nome (ex.: Power BI)" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} />
      <button className="btn primary" onClick={create}>Criar chave</button>
      {err && <span className="error">{err}</span>}
    </div>
  );
}

function Keys({ data, reload }) {
  const revoke = async (k) => { if (window.confirm(`Revogar a chave "${k.name}"? Os sistemas que a usam deixam de ter acesso.`)) { await api(`/integrations/keys/${k.id}`, { method: 'DELETE' }); reload(); } };
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Chaves da API</h2>
      <p className="small muted" style={{ margin: 0 }}>Cada sistema deve ter a sua chave. Envie-a no cabeçalho <code>X-Api-Key</code>. Só dá acesso de leitura aos dados deste salão.</p>
      {data.keys.map((k) => (
        <div key={k.id} className="list-item">
          <div className="grow"><b>{k.name}</b><div className="small muted">{k.prefix}… · criada {fmtDate(k.created_at.slice(0, 10))}{k.last_used_at ? ` · usada ${fmtDate(k.last_used_at.slice(0, 10))}` : ' · nunca usada'}</div></div>
          <button className="btn sm danger ghost" onClick={() => revoke(k)}>Revogar</button>
        </div>
      ))}
      <NewKey reload={reload} />
    </div>
  );
}

function PowerBI({ data, reload }) {
  const [key, setKey] = useState('');
  const [table, setTable] = useState('daily');
  const TABLES = { daily: 'Resumo diário', appointments: 'Marcações', sales: 'Vendas (serviços concluídos)', clients: 'Clientes', services: 'Serviços', professionals: 'Profissionais' };
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Power BI e Excel</h2>
      <ol className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
        <li>Crie uma chave {data.keys.length ? '(ou use uma que já tem)' : ''}.</li>
        <li>No Power BI: <b>Obter dados → Consulta em branco → Editor avançado</b> e cole o código. No Excel: <b>Dados → Obter dados → Consulta em branco</b>.</li>
        <li>Quando pedir credenciais, escolha <b>Anónimo</b> (a chave já vai no código). A atualização agendada no Power BI Service funciona da mesma forma.</li>
      </ol>
      <NewKey reload={reload} suggested="Power BI" onKey={setKey} />
      <Field label="Tabela">
        <select value={table} onChange={(e) => setTable(e.target.value)}>{Object.entries(TABLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </Field>
      <pre className="code-box">{powerQuery(key, table)}</pre>
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => navigator.clipboard?.writeText(powerQuery(key, table))}>Copiar código</button>
      <p className="small muted" style={{ margin: 0 }}>Também pode abrir em CSV: <code>{apiBase()}/{table}?format=csv&amp;key=…</code> (evite partilhar links com a chave).</p>
    </div>
  );
}

function Dhis2({ data, reload }) {
  const [f, setF] = useState({ ...data.dhis2, password: '' });
  const [period, setPeriod] = useState(prevMonth());
  const [prev, setPrev] = useState(null);
  const [msg, setMsg] = useState(null);
  const set = (k, v) => setF({ ...f, [k]: v });
  const run = async (fn) => { setMsg(null); try { await fn(); } catch (e) { setMsg({ error: e.message }); } };
  const save = () => run(async () => { await api('/integrations/dhis2', { method: 'PUT', body: f }); setMsg({ ok: 'Configuração guardada.' }); reload(); });
  const preview = () => run(async () => setPrev(await api(`/integrations/dhis2/preview?period=${period}`)));
  const push = () => run(async () => { const r = await api('/integrations/dhis2/push', { method: 'POST', body: { period } }); setMsg(r.ok ? { ok: `Enviado: ${r.sent} valores (${r.counts ? `${r.counts.imported} novos, ${r.counts.updated} atualizados, ${r.counts.ignored} ignorados` : 'OK'}).` } : { error: `O DHIS2 recusou: ${r.message}` }); reload(); });
  const last = data.dhis2.last_push;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>DHIS2 (ex.: SISMA)</h2>
      <p className="small muted" style={{ margin: 0 }}>Envia os indicadores mensais do salão para o DHIS2 (<code>/api/dataValueSets</code>). Use os UID de 11 caracteres; para uma desagregação escreva <code>elemento.categoryOptionCombo</code>.</p>
      <div className="grid two">
        <Field label="Endereço do servidor"><input placeholder="https://dhis2.exemplo.org" value={f.url} onChange={(e) => set('url', e.target.value)} /></Field>
        <Field label="Unidade organizacional (orgUnit)"><input value={f.org_unit} onChange={(e) => set('org_unit', e.target.value)} /></Field>
        <Field label="Utilizador"><input autoComplete="off" value={f.username} onChange={(e) => set('username', e.target.value)} /></Field>
        <Field label={`Palavra-passe${data.dhis2.has_password ? ' (guardada — deixe vazio para manter)' : ''}`}><input type="password" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} /></Field>
        <Field label="Conjunto de dados (dataSet, opcional)"><input value={f.data_set} onChange={(e) => set('data_set', e.target.value)} /></Field>
      </div>
      <h3 style={{ margin: '.5rem 0 0' }}>Indicadores → elementos de dados</h3>
      <div className="grid two">
        {Object.entries(data.indicators).map(([k, l]) => (
          <Field key={k} label={l}><input placeholder="UID (vazio = não enviar)" value={f.mapping?.[k] || ''} onChange={(e) => set('mapping', { ...f.mapping, [k]: e.target.value.trim() })} /></Field>
        ))}
      </div>
      <label className="row small"><input type="checkbox" checked={!!f.auto} onChange={(e) => set('auto', e.target.checked)} /> Enviar automaticamente o mês anterior no início de cada mês</label>
      <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={save}>Guardar</button>
      <hr />
      <div className="row wrap">
        <Field label="Mês (AAAAMM)"><input value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: 110 }} /></Field>
        <button className="btn" onClick={preview}>Pré-visualizar</button>
        <button className="btn primary" onClick={push}>Enviar agora</button>
      </div>
      {msg?.ok && <div className="small" style={{ color: 'var(--ok, #4caf50)' }}>✓ {msg.ok}</div>}
      {msg?.error && <div className="error">{msg.error}</div>}
      {prev && (
        <div className="table-wrap">
          {prev.warning && <div className="small muted">{prev.warning}</div>}
          <table><tbody>{Object.entries(data.indicators).map(([k, l]) => (
            <tr key={k}><td>{l}</td><td><b>{prev.values[k] ?? '—'}</b></td><td className="small muted">{f.mapping?.[k] || 'não enviado'}</td></tr>
          ))}</tbody></table>
        </div>
      )}
      {last && <div className="small muted">Último envio: {last.period} · {fmtDate(last.at.slice(0, 10))} · {last.ok ? '✓ aceite' : `✗ ${last.message}`}</div>}
    </div>
  );
}

function Primavera({ data, reload, services }) {
  const [f, setF] = useState(data.primavera);
  const [from, setFrom] = useState(`${todayStr().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayStr());
  const [msg, setMsg] = useState(null);
  const set = (k, v) => setF({ ...f, [k]: v });
  const save = async () => { setMsg(null); try { await api('/integrations/primavera', { method: 'PUT', body: f }); setMsg({ ok: 'Guardado.' }); reload(); } catch (e) { setMsg({ error: e.message }); } };
  const get = async () => { setMsg(null); try { await download(`/integrations/primavera/sales?from=${from}&to=${to}`, `primavera_vendas_${from}_${to}.csv`); } catch (e) { setMsg({ error: e.message }); } };
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Primavera</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Exporta os serviços concluídos como linhas de documentos de venda (CSV com <code>;</code>), para a importação de documentos do Primavera.
        Para envio automático, um integrador pode ler <code>/v1/primavera/sales</code> com uma chave da API ou receber os webhooks.
      </p>
      <div className="grid two">
        <Field label="Tipo de documento"><input value={f.doc_type} onChange={(e) => set('doc_type', e.target.value)} placeholder="VD, FR, FA…" /></Field>
        <Field label="Série"><input value={f.series} onChange={(e) => set('series', e.target.value)} /></Field>
        <Field label="Taxa de IVA (%)"><input type="number" min="0" max="100" value={f.vat_rate} onChange={(e) => set('vat_rate', e.target.value)} /></Field>
        <Field label="Entidade (cliente)">
          <select value={f.client_code === 'phone' ? 'phone' : 'fixed'} onChange={(e) => set('client_code', e.target.value === 'phone' ? 'phone' : 'VD')}>
            <option value="fixed">Cliente indiferenciado (código fixo)</option><option value="phone">Telefone da cliente como código</option>
          </select>
        </Field>
        {f.client_code !== 'phone' && <Field label="Código da entidade"><input value={f.client_code} onChange={(e) => set('client_code', e.target.value)} /></Field>}
      </div>
      <label className="row small"><input type="checkbox" checked={f.prices_include_vat} onChange={(e) => set('prices_include_vat', e.target.checked)} /> Os preços do salão já incluem IVA</label>
      <h3 style={{ margin: '.5rem 0 0' }}>Código do artigo de cada serviço</h3>
      <div className="grid two">
        {services.map((s) => (
          <Field key={s.id} label={s.name}><input placeholder={`SRV-${s.id.slice(0, 8).toUpperCase()}`} value={f.article_codes?.[s.id] || ''} onChange={(e) => set('article_codes', { ...f.article_codes, [s.id]: e.target.value })} /></Field>
        ))}
      </div>
      <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={save}>Guardar</button>
      <hr />
      <div className="row wrap">
        <Field label="De"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Até"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <button className="btn" onClick={get}>⬇ Descarregar vendas</button>
      </div>
      {msg?.ok && <div className="small">✓ {msg.ok}</div>}
      {msg?.error && <div className="error">{msg.error}</div>}
    </div>
  );
}

function Webhooks({ data, reload }) {
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState([]);
  const [secret, setSecret] = useState(null);
  const [err, setErr] = useState('');
  const add = async () => { setErr(''); try { const h = await api('/integrations/webhooks', { method: 'POST', body: { url, events } }); setSecret(h.secret); setUrl(''); reload(); } catch (e) { setErr(e.message); } };
  const del = async (h) => { await api(`/integrations/webhooks/${h.id}`, { method: 'DELETE' }); reload(); };
  const test = async () => { await api('/integrations/webhooks/test', { method: 'POST' }); reload(); };
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Webhooks</h2>
      <p className="small muted" style={{ margin: 0 }}>Avisa outro sistema (ERP, CRM, automação) em tempo real. Cada envio leva o cabeçalho <code>X-StayPlus-Signature: sha256=…</code> (HMAC do corpo com o segredo).</p>
      {data.webhooks.map((h) => (
        <div key={h.id} className="list-item">
          <div className="grow"><b>{h.url}</b><div className="small muted">{h.events.length ? h.events.join(', ') : 'todos os eventos'}</div></div>
          <button className="btn sm danger ghost" onClick={() => del(h)}>Remover</button>
        </div>
      ))}
      {secret && <div className="key-reveal stack"><b>Segredo de assinatura (copie agora):</b><pre className="code-box">{secret}</pre></div>}
      <div className="row wrap">
        <input placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} style={{ maxWidth: 340 }} />
        <button className="btn primary" onClick={add}>Adicionar</button>
        {data.webhooks.length > 0 && <button className="btn" onClick={test}>Enviar teste</button>}
      </div>
      <div className="row wrap small">
        {data.events.map((e) => (
          <label key={e} className="row"><input type="checkbox" checked={events.includes(e)} onChange={() => setEvents(events.includes(e) ? events.filter((x) => x !== e) : [...events, e])} /> {e}</label>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      {data.webhook_log.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr><th>Quando</th><th>Evento</th><th>Resultado</th></tr></thead>
          <tbody>{data.webhook_log.map((l) => <tr key={l.id}><td>{l.at.slice(0, 16).replace('T', ' ')}</td><td>{l.event}</td><td>{l.ok ? `✓ ${l.status}` : `✗ ${l.status || 'sem resposta'}`}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}
