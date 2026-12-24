// Salon admin: "Integrações" page — API keys, Power BI, DHIS2, Primavera and webhooks.
// Needs the plan feature "api". Secrets (DHIS2 password, webhook signing secrets) are kept in
// tenants/{tid}/secrets and never sent back to the apps.
const crypto = require('crypto');
const router = require('express').Router();
const { db, col, rows } = require('../firebase');
const { requireAuth, requireRole } = require('../auth');
const { requireFeature, invalidateTenant } = require('../tenant');
const { check, randomCode } = require('../util');
const I = require('../integrations');

router.use('/integrations', requireAuth, requireRole('admin'), requireFeature('api'));

/** Current integration settings (no secrets), keys, indicators and recent webhook deliveries. */
router.get('/integrations', async (req, res) => {
  const cfg = req.tenant.integrations || {};
  const dhisSecret = (await col(req.tid, 'secrets').doc('dhis2').get()).data();
  const log = rows(await col(req.tid, 'webhook_log').orderBy('at', 'desc').limit(20).get());
  res.json({
    dhis2: { url: '', username: '', org_unit: '', data_set: '', mapping: {}, auto: false, ...(cfg.dhis2 || {}), has_password: !!dhisSecret?.password },
    primavera: { doc_type: 'VD', series: String(new Date().getFullYear()), vat_rate: 16, prices_include_vat: true, client_code: 'VD', article_codes: {}, ...(cfg.primavera || {}) },
    webhooks: cfg.webhooks || [], webhook_log: log,
    keys: await I.listKeys((k) => k.scope === 'tenant' && k.tenant_id === req.tid),
    indicators: I.DHIS2_INDICATORS, events: I.WEBHOOK_EVENTS,
  });
});

/** Saves DHIS2 settings (password stored apart). */
router.put('/integrations/dhis2', async (req, res) => {
  const b = req.body;
  const url = String(b.url || '').trim().replace(/\/+$/, '');
  check(!url || /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(url), 'O endereço do DHIS2 deve começar por https://');
  const uid = (v) => /^[A-Za-z][A-Za-z0-9]{10}$/.test(v);
  const mapping = {};
  for (const [k, v] of Object.entries(b.mapping || {})) {
    if (!I.DHIS2_INDICATORS[k] || !v) continue;
    const [de, coc] = String(v).trim().split('.');
    check(uid(de) && (!coc || uid(coc)), `Código DHIS2 inválido para "${I.DHIS2_INDICATORS[k]}" (use o UID de 11 caracteres).`);
    mapping[k] = String(v).trim();
  }
  check(!b.org_unit || uid(b.org_unit), 'orgUnit inválido (UID de 11 caracteres).');
  check(!b.data_set || uid(b.data_set), 'dataSet inválido (UID de 11 caracteres).');
  const prev = req.tenant.integrations?.dhis2 || {};
  const dhis2 = { url, username: String(b.username || '').trim(), org_unit: b.org_unit || '', data_set: b.data_set || '', mapping, auto: !!b.auto, last_push: prev.last_push || null };
  await db.collection('tenants').doc(req.tid).update({ 'integrations.dhis2': dhis2 });
  if (b.password) await col(req.tid, 'secrets').doc('dhis2').set({ password: String(b.password) });
  invalidateTenant(req.tid);
  res.json({ ok: true });
});

/** Indicator values of a month and the payload that would be sent (no sending). */
router.get('/integrations/dhis2/preview', async (req, res) => {
  const period = String(req.query.period || '');
  res.json(await I.dhis2Payload(req.tenant, period).catch(async (e) => {
    if (e.status === 400 && /orgUnit|Associe/.test(e.message)) return { values: await I.monthIndicators(req.tid, period), payload: null, warning: e.message };
    throw e;
  }));
});

/** Sends a month to DHIS2 now. */
router.post('/integrations/dhis2/push', async (req, res) => res.json(await I.dhis2Push(req.tenant, String(req.body.period || ''))));

/** Saves Primavera export settings (document type, series, VAT, client code, article codes per service). */
router.put('/integrations/primavera', async (req, res) => {
  const b = req.body;
  const vat = Number(b.vat_rate);
  check(Number.isFinite(vat) && vat >= 0 && vat <= 100, 'Taxa de IVA inválida.');
  const codes = Object.fromEntries(Object.entries(b.article_codes || {}).filter(([, v]) => v).map(([k, v]) => [k, String(v).trim().slice(0, 30)]));
  const primavera = { doc_type: String(b.doc_type || 'VD').trim().slice(0, 10), series: String(b.series || '').trim().slice(0, 20), vat_rate: vat,
    prices_include_vat: b.prices_include_vat !== false, client_code: String(b.client_code || 'VD').trim().slice(0, 30), article_codes: codes };
  await db.collection('tenants').doc(req.tid).update({ 'integrations.primavera': primavera });
  invalidateTenant(req.tid);
  res.json(primavera);
});

/** Downloads the Primavera sales file (CSV) — same data as /v1/primavera/sales. */
router.get('/integrations/primavera/sales', async (req, res) => {
  const r = I.range(req.query, req.tenant.settings.timezone);
  I.send(req, res, await I.primaveraRows(req.tenant, r), `primavera_vendas_${r.from}_${r.to}`, I.COLUMNS.primavera, 'csv');
});

/** Creates an API key; the full key is returned only in this answer. */
router.post('/integrations/keys', async (req, res) => {
  check(String(req.body.name || '').trim(), 'Dê um nome à chave (ex.: Power BI).');
  const existing = await I.listKeys((k) => k.scope === 'tenant' && k.tenant_id === req.tid);
  check(existing.length < 10, 'Máximo de 10 chaves ativas.');
  res.status(201).json(await I.createKey({ tenantId: req.tid, name: req.body.name, by: req.user.name }));
});
router.delete('/integrations/keys/:id', async (req, res) => {
  await I.revokeKey(req.params.id, (k) => k.scope === 'tenant' && k.tenant_id === req.tid);
  res.json({ ok: true });
});

/** Adds a webhook ({ url, events }); returns its signing secret once. */
router.post('/integrations/webhooks', async (req, res) => {
  const url = String(req.body.url || '').trim();
  check(/^https?:\/\/[^\s]+$/.test(url), 'Endereço inválido.');
  check(url.startsWith('https://') || process.env.FUNCTIONS_EMULATOR || process.env.NODE_ENV === 'test', 'Use um endereço https://');
  const hooks = req.tenant.integrations?.webhooks || [];
  check(hooks.length < 5, 'Máximo de 5 webhooks.');
  const hook = { id: randomCode(10).toLowerCase(), url, events: (req.body.events || []).filter((e) => I.WEBHOOK_EVENTS.includes(e)), active: true, created_at: new Date().toISOString() };
  const secret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
  await col(req.tid, 'secrets').doc('webhooks').set({ [hook.id]: secret }, { merge: true });
  await db.collection('tenants').doc(req.tid).update({ 'integrations.webhooks': [...hooks, hook] });
  invalidateTenant(req.tid);
  res.status(201).json({ ...hook, secret });
});
router.delete('/integrations/webhooks/:id', async (req, res) => {
  const hooks = (req.tenant.integrations?.webhooks || []).filter((h) => h.id !== req.params.id);
  await db.collection('tenants').doc(req.tid).update({ 'integrations.webhooks': hooks });
  invalidateTenant(req.tid);
  res.json({ ok: true });
});
/** Sends a "ping" event to test the webhooks. */
router.post('/integrations/webhooks/test', async (req, res) => {
  await I.fireWebhooks(req.tid, 'ping', { message: 'Teste do Stay+ Salon' }, { all: true });
  res.json(rows(await col(req.tid, 'webhook_log').orderBy('at', 'desc').limit(5).get()));
});

module.exports = router;
