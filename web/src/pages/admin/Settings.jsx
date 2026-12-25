import { useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { PAYMENT_METHODS, WEEKDAYS } from '../../format';
import { ErrorBox, Field, UpgradeNotice, useLoad } from '../../components/ui';
import { hasFeature, useTenant } from '../../tenant';

const TIMEZONES = ['Africa/Maputo', 'Africa/Johannesburg', 'Africa/Luanda', 'Africa/Harare', 'Africa/Lusaka', 'Africa/Nairobi', 'Europe/Lisbon', 'America/Sao_Paulo'];

/** Salon settings (hours, currency, time zone, loyalty, payment methods) and the salon's web address/domain. */
export default function Settings() {
  const { settings, refreshSettings } = useAuth();
  const [f, setF] = useState(settings);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  if (!f) return null;
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setMsg(''); };
  const toggle = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  /** Saves the settings and reloads them everywhere. */
  const save = async () => {
    try { await api('/settings', { method: 'PUT', body: f }); await refreshSettings(); setMsg('Definições guardadas.'); setError(''); }
    catch (e) { setError(e.message); }
  };
  return (
    <div className="stack" style={{ maxWidth: 680 }}>
      <h1>Definições</h1>
      <div className="card stack">
        <Field label="Nome do salão"><input value={f.salon_name} onChange={set('salon_name')} /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Telefone do salão"><input value={f.phone || ''} onChange={set('phone')} /></Field>
          <Field label="Moeda"><input value={f.currency} onChange={set('currency')} /></Field>
        </div>
        <Field label="Morada"><input value={f.address || ''} onChange={set('address')} /></Field>
        <Field label="Fuso horário">
          <select value={f.timezone} onChange={set('timezone')}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</select>
        </Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Abre às"><input type="time" value={f.open_time} onChange={set('open_time')} /></Field>
          <Field label="Fecha às"><input type="time" value={f.close_time} onChange={set('close_time')} /></Field>
          <Field label="Intervalo entre horários (min)"><input type="number" step="5" value={f.slot_minutes} onChange={set('slot_minutes')} /></Field>
          <Field label="Pontos por cada 1 unidade gasta"><input type="number" step="0.01" value={f.points_per_currency} onChange={set('points_per_currency')} /></Field>
        </div>
        <Field label="Dias encerrados">
          <div className="chips">
            {WEEKDAYS.map((d, i) => (
              <button key={d} type="button" className={`chip ${f.closed_weekdays.includes(i) ? 'active' : ''}`} onClick={() => toggle('closed_weekdays', i)}>{d}</button>
            ))}
          </div>
        </Field>
        <Field label="Métodos de pagamento aceites">
          <div className="chips">
            {PAYMENT_METHODS.map((m) => (
              <button key={m} type="button" className={`chip ${f.payment_methods.includes(m) ? 'active' : ''}`} onClick={() => toggle('payment_methods', m)}>{m}</button>
            ))}
          </div>
        </Field>
        <label className="row small"><input type="checkbox" checked={!!f.auto_confirm} onChange={set('auto_confirm')} /> Confirmar automaticamente as marcações feitas na app</label>
        <div className="stack">
          <span className="small">Lembretes automáticos às clientes (notificação no telemóvel):</span>
          <div className="row">
            {[[24, '1 dia antes'], [2, '2 horas antes'], [1, '1 hora antes']].map(([h, l]) => (
              <label key={h} className="row small"><input type="checkbox" checked={(f.reminder_hours || []).includes(h)}
                onChange={(e) => { setF({ ...f, reminder_hours: e.target.checked ? [...(f.reminder_hours || []), h] : (f.reminder_hours || []).filter((x) => x !== h) }); setMsg(''); }} /> {l}</label>
            ))}
          </div>
        </div>
        <ErrorBox error={error} />
        {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
        <button className="btn primary" onClick={save}>Guardar</button>
      </div>
      <DomainCard />
    </div>
  );
}

/** Web address of the salon: link, platform subdomain and an optional own domain (verified by the platform). */
function DomainCard() {
  const { tenant } = useTenant();
  const { data, reload } = useLoad(() => api('/domain'));
  const [host, setHost] = useState(null);
  const [msg, setMsg] = useState('');
  if (!data) return null;
  const link = data.app_link.startsWith('/') ? `${location.origin}${data.app_link}` : data.app_link;
  /** Requests a custom domain. */
  const save = async () => {
    try { await api('/domain', { method: 'PUT', body: { custom_domain: host } }); setMsg('Pedido enviado. A equipa da plataforma vai ativar o domínio.'); setHost(null); reload(); }
    catch (e) { setMsg(e.message); }
  };
  return (
    <div className="card stack">
      <h2>Endereço do salão</h2>
      <div className="small">Código do salão: <b>{data.slug}</b> (as clientes escrevem-no na app para encontrar o salão)</div>
      <div className="small">Link direto para as clientes: <a href={link}>{link}</a></div>
      {data.subdomain && <div className="small">Subdomínio: <b>{data.subdomain}</b></div>}
      {!hasFeature(tenant, 'custom_domain') ? <UpgradeNotice feature="Domínio próprio" /> : <>
      <Field label="Domínio próprio (opcional)">
        <input placeholder="www.o-meu-salao.co.mz" value={host ?? data.custom_domain} onChange={(e) => setHost(e.target.value)} />
      </Field>
      {data.custom_domain && <div className="small">{data.domain_verified ? '✓ Domínio ativo' : '⏳ A aguardar ativação pela plataforma'}</div>}
      <p className="small muted">Para usar um domínio próprio, crie no seu fornecedor de domínio os registos DNS indicados pela equipa da plataforma.</p>
      {msg && <div className="small">{msg}</div>}
      <button className="btn" disabled={host === null} onClick={save}>Pedir domínio</button>
      </>}
    </div>
  );
}
