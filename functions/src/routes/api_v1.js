// Public data API (v1) for BI and ERP tools: Power BI, Excel, DHIS2, Primavera, custom scripts.
// Authenticate with an API key (header "X-Api-Key"). Salon keys see their salon only; platform keys
// (created by the Stay+ super admin) see the /v1/platform/* data of every salon.
// Every list accepts ?from=YYYY-MM-DD&to=YYYY-MM-DD (max 366 days) and ?format=csv.
const router = require('express').Router();
const { db, rows } = require('../firebase');
const { getPlatform, normalize } = require('../tenant');
const { HttpError, today } = require('../util');
const I = require('../integrations');

router.use(I.requireApiKey);

const salonOnly = (req, res, next) => next(req.apiKey.scope === 'tenant' ? undefined : new HttpError(403, 'Use uma chave de salão.'));
const platformOnly = (req, res, next) => next(req.apiKey.scope === 'platform' ? undefined : new HttpError(403, 'Use uma chave da plataforma.'));

/** What the key gives access to (handy to test a connection). */
router.get('/', (req, res) => res.json({
  scope: req.apiKey.scope, salon: req.tenant ? { id: req.tid, name: req.tenant.settings.salon_name, currency: req.tenant.settings.currency } : null,
  endpoints: req.apiKey.scope === 'tenant'
    ? ['/v1/appointments', '/v1/sales', '/v1/daily', '/v1/clients', '/v1/services', '/v1/professionals', '/v1/dhis2/datavalues?period=AAAAMM', '/v1/primavera/sales']
    : ['/v1/platform/salons', '/v1/platform/invoices', '/v1/platform/usage'],
}));

/** All bookings in the period (any status). */
router.get('/appointments', salonOnly, async (req, res) => {
  const r = I.range(req.query, req.tenant.settings.timezone);
  I.send(req, res, I.appointmentRows(await I.appointments(req.tid, r)), `marcacoes_${r.from}_${r.to}`, I.COLUMNS.appointments);
});

/** Completed services only (sales). */
router.get('/sales', salonOnly, async (req, res) => {
  const r = I.range(req.query, req.tenant.settings.timezone);
  I.send(req, res, I.appointmentRows((await I.appointments(req.tid, r)).filter((a) => a.status === 'concluido')), `vendas_${r.from}_${r.to}`, I.COLUMNS.appointments);
});

/** One row per day: bookings, done, cancelled, no-shows, revenue, rating. */
router.get('/daily', salonOnly, async (req, res) => {
  const r = I.range(req.query, req.tenant.settings.timezone);
  I.send(req, res, I.dailyRows(await I.appointments(req.tid, r), r), `resumo_diario_${r.from}_${r.to}`, I.COLUMNS.daily);
});

router.get('/clients', salonOnly, async (req, res) => I.send(req, res, await I.clientRows(req.tid), 'clientes', I.COLUMNS.clients));

router.get('/services', salonOnly, async (req, res) => I.send(req, res, rows(await db.collection('tenants').doc(req.tid).collection('services').get())
  .map((s) => ({ id: s.id, name: s.name, category: s.category || '', price: s.price, duration: s.duration, active: s.active !== false })), 'servicos'));

router.get('/professionals', salonOnly, async (req, res) => I.send(req, res, rows(await db.collection('tenants').doc(req.tid).collection('professionals').get())
  .map((p) => ({ id: p.id, name: p.name, active: p.active !== false })), 'profissionais'));

/** DHIS2 dataValueSets JSON for a month, from the salon's mapping (for DHIS2 tools that pull data). */
router.get('/dhis2/datavalues', salonOnly, async (req, res) => {
  const period = String(req.query.period || today(req.tenant.settings.timezone).slice(0, 7).replace('-', ''));
  res.json((await I.dhis2Payload(req.tenant, period)).payload);
});

/** Sales lines in the Primavera document-import layout (CSV by default). */
router.get('/primavera/sales', salonOnly, async (req, res) => {
  const r = I.range(req.query, req.tenant.settings.timezone);
  I.send(req, res, await I.primaveraRows(req.tenant, r), `primavera_vendas_${r.from}_${r.to}`, I.COLUMNS.primavera, req.query.format || 'csv');
});

// ---------- Platform (Stay+) ----------

/** Every salon with plan, billing status, credits and creation date. */
router.get('/platform/salons', platformOnly, async (req, res) => {
  const platform = await getPlatform();
  const list = (await db.collection('tenants').get()).docs.map((d) => normalize(d.id, d.data(), platform));
  I.send(req, res, list.map((t) => ({
    id: t.id, name: t.settings.salon_name || t.name, status: t.status || 'active', plan: t.plan.base, plan_name: t.plan.name,
    billing: t.plan.billing, billing_status: t.plan.billing_status, billing_period: t.plan.billing_period, paid_until: t.plan.paid_until,
    credits: t.plan.credits?.balance ?? '', country: t.settings.country || '', currency: t.settings.currency, created_at: t.created_at || '',
  })), 'saloes');
});

/** Every platform invoice (?from/?to on the creation date). */
router.get('/platform/invoices', platformOnly, async (req, res) => {
  const r = I.range(req.query);
  I.send(req, res, rows(await db.collection('invoices').get())
    .filter((i) => i.created_at.slice(0, 10) >= r.from && i.created_at.slice(0, 10) <= r.to)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((i) => ({ id: i.id, number: i.number, salon_id: i.tenant_id, salon: i.tenant_name, plan: i.plan, kind: i.kind, credits: i.credits || 0,
      amount: i.amount, currency: i.currency, status: i.status, created_at: i.created_at, due_date: i.due_date, paid_at: i.paid_at || '', payment_method: i.payment_method || '' })),
  `faturas_${r.from}_${r.to}`);
});

/** Usage per salon in the period: bookings, completed, revenue (salon currency). */
router.get('/platform/usage', platformOnly, async (req, res) => {
  const r = I.range(req.query);
  const tenants = (await db.collection('tenants').get()).docs;
  const out = await Promise.all(tenants.map(async (d) => {
    const list = await I.appointments(d.id, r);
    const done = list.filter((a) => a.status === 'concluido');
    return { salon_id: d.id, salon: d.data().settings?.salon_name || d.data().name, plan: d.data().plan, bookings: list.length, done: done.length,
      walk_ins: list.filter((a) => a.channel === 'balcao').length, revenue: done.reduce((s, a) => s + (a.price || 0), 0), currency: d.data().settings?.currency || 'MT' };
  }));
  I.send(req, res, out, `uso_${r.from}_${r.to}`);
});

module.exports = router;
