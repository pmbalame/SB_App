// Integrations shared code: API keys, data sets (appointments, sales, clients, daily summary),
// CSV output, DHIS2 indicators/push, Primavera sales export and signed webhooks.
const crypto = require('crypto');
const { db, col, rows, withId } = require('./firebase');
const { getTenant } = require('./tenant');
const { HttpError, check, addDays, isDate, today, round2 } = require('./util');

// ---------- API keys ----------
// Keys look like "sp_live_<40 hex>". Only a SHA-256 hash is stored (top-level "api_keys/{hash}"),
// so a lost key cannot be read back; the salon creates a new one.

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

/** Creates a key for a salon (scope "tenant") or for the whole platform (scope "platform"). Returns the plain key once. */
async function createKey({ tenantId = null, scope = 'tenant', name, by }) {
  const key = `sp_live_${crypto.randomBytes(20).toString('hex')}`;
  const data = { tenant_id: tenantId, scope, name: String(name || 'Chave').slice(0, 60), prefix: key.slice(0, 12), by: by || '', created_at: new Date().toISOString(), last_used_at: '', revoked: false };
  await db.collection('api_keys').doc(hashKey(key)).set(data);
  return { key, ...data, id: hashKey(key).slice(0, 16) };
}

/** Lists keys (never the key itself); id = first 16 chars of the hash. */
async function listKeys(filter) {
  const snap = await db.collection('api_keys').get();
  return snap.docs.map((d) => ({ id: d.id.slice(0, 16), ...d.data() })).filter(filter).filter((k) => !k.revoked)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Revokes a key by its short id, if it matches the filter (same salon / platform). */
async function revokeKey(id, filter) {
  const snap = await db.collection('api_keys').get();
  const d = snap.docs.find((x) => x.id.startsWith(String(id)) && String(id).length >= 8 && filter(x.data()));
  check(d, 'Chave não encontrada.', 404);
  await d.ref.update({ revoked: true, revoked_at: new Date().toISOString() });
}

/**
 * Middleware for /api/v1: reads the key from "X-Api-Key", "Authorization: Bearer" or ?key=
 * (the last one for tools that cannot send headers). Sets req.apiKey and, for salon keys, req.tenant/req.tid.
 * Salon keys need the plan feature "api".
 */
async function requireApiKey(req, res, next) {
  const auth = req.get('authorization') || '';
  const key = req.get('x-api-key') || (auth.startsWith('Bearer ') ? auth.slice(7) : '') || req.query.key;
  if (!key || !String(key).startsWith('sp_')) return next(new HttpError(401, 'Falta a chave da API (cabeçalho X-Api-Key).'));
  const ref = db.collection('api_keys').doc(hashKey(key));
  const k = (await ref.get()).data();
  if (!k || k.revoked) return next(new HttpError(401, 'Chave da API inválida ou revogada.'));
  req.apiKey = k;
  if (k.scope === 'tenant') {
    const t = await getTenant(k.tenant_id);
    if (!t || t.status === 'suspended') return next(new HttpError(403, 'Salão inativo.'));
    if (!t.plan.features.includes('api')) return next(new HttpError(402, 'A API não está incluída no plano atual do salão.'));
    req.tenant = t; req.tid = t.id;
  }
  // Record use at most once per hour (avoids a write per request).
  if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 3600_000) ref.update({ last_used_at: new Date().toISOString() }).catch(() => {});
  next();
}

// ---------- Data sets ----------

/** Validates ?from=&to= (inclusive, max 366 days; default last 30 days). */
function range(q, tz) {
  const to = isDate(q.to) ? q.to : today(tz);
  const from = isDate(q.from) ? q.from : addDays(to, -29);
  check(from <= to, '"from" deve ser anterior a "to".');
  check(addDays(from, 366) >= to, 'Período máximo: 366 dias.');
  return { from, to };
}

/** Appointments with start date in [from, to]. */
async function appointments(tid, { from, to }) {
  return rows(await col(tid, 'appointments').where('start_at', '>=', from).where('start_at', '<', addDays(to, 1)).get())
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
}

/** Flat appointment rows (one per booking) for BI tools. */
const appointmentRows = (list) => list.map((a) => ({
  id: a.id, date: a.date, start_at: a.start_at, end_at: a.end_at || '', status: a.status, channel: a.channel || '',
  client_id: a.client_id, client_name: a.client_name, client_phone: a.client_phone || '',
  service_id: a.service_id, service_name: a.service_name, professional_id: a.professional_id || '', professional_name: a.professional_name || '',
  price: a.price || 0, discount: a.discount || 0, promotion: a.promotion_name || '', payment_method: a.payment_method || '',
  rating: a.rating || '', created_at: a.created_at || '',
}));

/** Daily summary: one row per day with counts, revenue and rating. */
function dailyRows(list, { from, to }) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const day = list.filter((a) => a.date === d);
    const done = day.filter((a) => a.status === 'concluido');
    const rated = done.filter((a) => a.rating);
    out.push({
      date: d, bookings: day.length, done: done.length, cancelled: day.filter((a) => a.status === 'cancelado').length,
      no_show: day.filter((a) => a.status === 'faltou').length, walk_ins: day.filter((a) => a.channel === 'balcao').length,
      app_bookings: day.filter((a) => a.channel === 'app').length, clients: new Set(done.map((a) => a.client_id)).size,
      revenue: round2(done.reduce((s, a) => s + (a.price || 0), 0)), discounts: round2(done.reduce((s, a) => s + (a.discount || 0), 0)),
      avg_rating: rated.length ? round2(rated.reduce((s, a) => s + a.rating, 0) / rated.length) : '',
    });
  }
  return out;
}

/** Clients (members with role client), without passwords or tokens. */
async function clientRows(tid) {
  return rows(await col(tid, 'users').where('role', '==', 'client').get()).map((u) => ({
    id: u.id, name: u.name, phone: u.phone || '', email: u.email || '', birthday: u.birthday || '', points: u.points || 0,
    created_at: u.created_at || '',
  }));
}

/** Column names of each data set, so an empty period still gives a file with headers (Power BI needs them). */
const COLUMNS = {
  appointments: ['id', 'date', 'start_at', 'end_at', 'status', 'channel', 'client_id', 'client_name', 'client_phone', 'service_id', 'service_name',
    'professional_id', 'professional_name', 'price', 'discount', 'promotion', 'payment_method', 'rating', 'created_at'],
  daily: ['date', 'bookings', 'done', 'cancelled', 'no_show', 'walk_ins', 'app_bookings', 'clients', 'revenue', 'discounts', 'avg_rating'],
  clients: ['id', 'name', 'phone', 'email', 'birthday', 'points', 'created_at'],
  primavera: ['TipoDoc', 'Serie', 'NumDocExterno', 'Linha', 'Data', 'Entidade', 'NomeEntidade', 'Telefone', 'Artigo', 'Descricao', 'Quantidade',
    'PrecoUnitario', 'Desconto', 'TaxaIVA', 'Incidencia', 'IVA', 'Total', 'ModoPagamento', 'Vendedor', 'Moeda'],
};

/** Turns rows into CSV (";" separated, UTF-8 with BOM so Excel opens accents correctly). */
function toCsv(list, columns, sep = ';') {
  const cols = columns || (list.length ? Object.keys(list[0]) : []);
  const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[";\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return `\uFEFF${[cols.join(sep), ...list.map((r) => cols.map((c) => cell(r[c])).join(sep))].join('\r\n')}\r\n`;
}

/** Sends rows as JSON ({ data, count }) or CSV (?format=csv). */
function send(req, res, list, name, columns, format = req.query.format) {
  if (format === 'csv') {
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="${name}.csv"`);
    return res.send(toCsv(list, columns));
  }
  res.json({ count: list.length, data: list });
}

// ---------- DHIS2 ----------
// The salon maps each indicator to a DHIS2 data element (and optional category option combo):
// mapping = { bookings: "dataElementUid[.cocUid]", ... }. Values are sent monthly (period YYYYMM)
// to /api/dataValueSets of the salon's DHIS2 server (e.g. SISMA), with basic authentication.

const DHIS2_INDICATORS = {
  bookings: 'Marcações (total)',
  done: 'Atendimentos realizados',
  cancelled: 'Marcações canceladas',
  no_show: 'Faltas',
  walk_ins: 'Marcações no balcão',
  app_bookings: 'Marcações na app',
  clients: 'Clientes atendidos (únicos)',
  new_clients: 'Clientes novos registados',
  revenue: 'Faturação',
  avg_rating: 'Avaliação média (1-5)',
};

/** Indicator values for a month ("YYYYMM"). */
async function monthIndicators(tid, period) {
  check(/^\d{6}$/.test(period), 'Período DHIS2 inválido (use AAAAMM, ex.: 202612).');
  const from = `${period.slice(0, 4)}-${period.slice(4)}-01`;
  const [y, m] = [Number(period.slice(0, 4)), Number(period.slice(4))];
  const to = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1);
  const list = await appointments(tid, { from, to });
  const done = list.filter((a) => a.status === 'concluido');
  const rated = done.filter((a) => a.rating);
  const newClients = (await col(tid, 'users').where('role', '==', 'client').get()).docs
    .filter((d) => (d.data().created_at || '').slice(0, 10) >= from && (d.data().created_at || '').slice(0, 10) <= to).length;
  return {
    bookings: list.length, done: done.length, cancelled: list.filter((a) => a.status === 'cancelado').length,
    no_show: list.filter((a) => a.status === 'faltou').length, walk_ins: list.filter((a) => a.channel === 'balcao').length,
    app_bookings: list.filter((a) => a.channel === 'app').length, clients: new Set(done.map((a) => a.client_id)).size,
    new_clients: newClients, revenue: round2(done.reduce((s, a) => s + (a.price || 0), 0)),
    avg_rating: rated.length ? round2(rated.reduce((s, a) => s + a.rating, 0) / rated.length) : null,
  };
}

/** Builds the DHIS2 dataValueSets payload for a month from the salon's mapping. */
async function dhis2Payload(tenant, period) {
  const cfg = tenant.integrations?.dhis2 || {};
  check(cfg.org_unit, 'Configure a unidade organizacional (orgUnit) do DHIS2.');
  const values = await monthIndicators(tenant.id, period);
  const dataValues = Object.entries(cfg.mapping || {})
    .filter(([k, v]) => DHIS2_INDICATORS[k] && v && values[k] !== null && values[k] !== undefined)
    .map(([k, v]) => {
      const [dataElement, categoryOptionCombo] = String(v).split('.');
      return { dataElement, ...(categoryOptionCombo ? { categoryOptionCombo } : {}), value: String(values[k]) };
    });
  check(dataValues.length, 'Associe pelo menos um indicador a um elemento de dados do DHIS2.');
  return { values, payload: { ...(cfg.data_set ? { dataSet: cfg.data_set } : {}), period, orgUnit: cfg.org_unit, completeDate: today(tenant.settings.timezone), dataValues } };
}

/** Sends a month to DHIS2. Credentials are kept in tenants/{tid}/secrets/dhis2 (never returned to apps). */
async function dhis2Push(tenant, period) {
  const cfg = tenant.integrations?.dhis2 || {};
  const local = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(cfg.url || '') && (process.env.NODE_ENV === 'test' || process.env.FUNCTIONS_EMULATOR);
  check(/^https:\/\/[^/]+/.test(cfg.url || '') || local, 'Indique o endereço do servidor DHIS2 (https://...).');
  const secret = (await col(tenant.id, 'secrets').doc('dhis2').get()).data() || {};
  check(cfg.username && secret.password, 'Indique o utilizador e a palavra-passe do DHIS2.');
  const { values, payload } = await dhis2Payload(tenant, period);
  const url = `${cfg.url.replace(/\/+$/, '')}/api/dataValueSets?importStrategy=CREATE_AND_UPDATE`;
  let status = 0; let body = {};
  try {
    const r = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${cfg.username}:${secret.password}`).toString('base64')}` },
      body: JSON.stringify(payload),
    });
    status = r.status;
    body = await r.json().catch(() => ({}));
  } catch (e) {
    body = { message: e.message };
  }
  const counts = body.response?.importCount || body.importCount || null;
  const ok = status >= 200 && status < 300 && (body.status || body.response?.status || 'OK') !== 'ERROR';
  const log = { at: new Date().toISOString(), period, ok, status, counts, message: ok ? '' : String(body.message || body.description || `HTTP ${status}`).slice(0, 300) };
  await db.collection('tenants').doc(tenant.id).update({ 'integrations.dhis2.last_push': log });
  return { ...log, values, sent: payload.dataValues.length };
}

// ---------- Primavera ----------
// Sales of completed services as document lines, in the column layout used by Primavera's
// document import (one line per service). Codes and VAT come from the salon's settings.

/** Primavera sales lines for [from, to]. */
async function primaveraRows(tenant, r) {
  const cfg = { doc_type: 'VD', series: String(new Date().getFullYear()), vat_rate: 16, prices_include_vat: true, client_code: 'VD', ...(tenant.integrations?.primavera || {}) };
  const codes = cfg.article_codes || {};
  const done = (await appointments(tenant.id, r)).filter((a) => a.status === 'concluido');
  return done.map((a, i) => {
    const gross = round2((a.price || 0) + (a.discount || 0));
    const net = round2(a.price || 0);
    const vat = Number(cfg.vat_rate) || 0;
    const base = cfg.prices_include_vat ? round2(net / (1 + vat / 100)) : net;
    return {
      TipoDoc: cfg.doc_type, Serie: cfg.series, NumDocExterno: a.id, Linha: i + 1, Data: a.date,
      Entidade: (cfg.client_code === 'phone' ? a.client_phone : cfg.client_code) || 'VD', NomeEntidade: a.client_name, Telefone: a.client_phone || '',
      Artigo: codes[a.service_id] || `SRV-${a.service_id.slice(0, 8).toUpperCase()}`, Descricao: a.service_name, Quantidade: 1,
      PrecoUnitario: cfg.prices_include_vat ? round2(gross / (1 + vat / 100)) : gross,
      Desconto: a.discount ? round2((a.discount / gross) * 100) : 0, TaxaIVA: vat,
      Incidencia: base, IVA: round2(cfg.prices_include_vat ? net - base : net * (vat / 100)), Total: cfg.prices_include_vat ? net : round2(net * (1 + vat / 100)),
      ModoPagamento: a.payment_method || '', Vendedor: a.professional_name || '', Moeda: tenant.settings.currency === 'MT' ? 'MZN' : tenant.settings.currency,
    };
  });
}

// ---------- Webhooks ----------
// The salon registers URLs; each event is POSTed as JSON with the header
// "X-StayPlus-Signature: sha256=<HMAC of the body with the webhook secret>".

const WEBHOOK_EVENTS = ['appointment.created', 'appointment.updated', 'appointment.completed', 'appointment.cancelled', 'client.created'];

/** Sends an event to every matching webhook of the salon (fire-and-forget, 5 s timeout, last 20 deliveries logged). */
async function fireWebhooks(tid, event, data, { all = false } = {}) {
  const t = await getTenant(tid);
  if (!t?.plan.features.includes('api')) return;
  const hooks = (t.integrations?.webhooks || []).filter((h) => h.active !== false && (all || !h.events?.length || h.events.includes(event)));
  if (!hooks.length) return;
  const secrets = (await col(tid, 'secrets').doc('webhooks').get()).data() || {};
  await Promise.all(hooks.map(async (h) => {
    const body = JSON.stringify({ event, salon: tid, at: new Date().toISOString(), data });
    const sig = crypto.createHmac('sha256', secrets[h.id] || '').update(body).digest('hex');
    let status = 0;
    try {
      const r = await fetch(h.url, { method: 'POST', body, signal: AbortSignal.timeout(5000), headers: { 'Content-Type': 'application/json', 'X-StayPlus-Event': event, 'X-StayPlus-Signature': `sha256=${sig}` } });
      status = r.status;
    } catch { status = 0; }
    await col(tid, 'webhook_log').add({ hook_id: h.id, url: h.url, event, status, ok: status >= 200 && status < 300, at: new Date().toISOString() });
  }));
}

/** Maps an appointment change to webhook events. */
function appointmentEvents(type, appt) {
  if (type === 'created') return ['appointment.created'];
  const ev = ['appointment.updated'];
  if (appt.status === 'concluido') ev.push('appointment.completed');
  if (appt.status === 'cancelado') ev.push('appointment.cancelled');
  return ev;
}

module.exports = {
  hashKey, createKey, listKeys, revokeKey, requireApiKey,
  range, appointments, appointmentRows, dailyRows, clientRows, toCsv, send, COLUMNS,
  DHIS2_INDICATORS, monthIndicators, dhis2Payload, dhis2Push, primaveraRows,
  WEBHOOK_EVENTS, fireWebhooks, appointmentEvents, withId,
};
