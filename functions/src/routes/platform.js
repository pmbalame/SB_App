// Platform (SaaS owner) administration: super-admin login, platform/domain configuration,
// salon (tenant) lifecycle, plans & billing (invoices/payments) and custom-domain mapping.
const router = require('express').Router();
const { db, rows, withId, FieldValue } = require('../firebase');
const { requireSuperAdmin, passwordOk, platformToken, hash } = require('../auth');
const {
  getPlatform, invalidateTenant, invalidatePlatform, DEFAULT_PLATFORM, DEFAULT_BRANDING, DEFAULT_PLANS, PLAN_KEYS, PERIOD_KEYS, FEATURES, normalize,
} = require('../tenant');
const { createTenant } = require('../provision');
const { createInvoice, payInvoice } = require('../billing');
const { HttpError, check, round2, today, isDate } = require('../util');

/** Super-admin login with email + password; returns a Firebase custom token. */
router.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const qs = await db.collection('platform_admins').where('email', '==', email).limit(1).get();
  const admin = qs.empty ? null : { id: qs.docs[0].id, ...qs.docs[0].data() };
  if (!admin || admin.active === false || !passwordOk(req.body.password, admin.password_hash))
    throw new HttpError(401, 'Email ou palavra-passe incorretos.');
  res.json({ token: await platformToken(admin), user: { id: admin.id, name: admin.name, email: admin.email, role: 'superadmin' } });
});

router.use(requireSuperAdmin);

/** Current super admin. */
router.get('/me', (req, res) => res.json({ id: req.admin.id, name: req.admin.name, email: req.admin.email, role: 'superadmin' }));

/** Platform configuration (app name, base domain, public URL, signup policy, defaults). */
router.get('/config', async (req, res) => res.json({ ...(await getPlatform({ fresh: true })), features: FEATURES }));

/**
 * Saves platform configuration, including the system default branding (used by every salon
 * without its own theme) and the plan catalog (name, description, setup_fee, prices per period, credit packs, features, limits).
 */
router.put('/config', async (req, res) => {
  const cfg = { ...(await getPlatform({ fresh: true })) };
  for (const k of Object.keys(DEFAULT_PLATFORM)) if (req.body[k] !== undefined) cfg[k] = req.body[k];
  cfg.branding = { ...DEFAULT_BRANDING, ...cfg.branding };
  for (const k of ['primary_color', 'accent_color', 'background_color']) check(/^#[0-9a-f]{6}$/i.test(cfg.branding[k]), 'Cor inválida.');
  check(!cfg.branding.logo || cfg.branding.logo.length < 400_000, 'O logótipo é demasiado grande.');
  cfg.plans = Object.fromEntries(PLAN_KEYS.map((k) => {
    const p = { ...cfg.plans[k] };
    check(String(p.name || '').trim(), 'Cada plano precisa de um nome.');
    const money = (v) => Math.max(0, round2(Number(v) || 0));
    return [k, {
      name: String(p.name).trim(), description: String(p.description || ''), billing: DEFAULT_PLANS[k].billing,
      setup_fee: money(p.setup_fee),
      prices: Object.fromEntries(PERIOD_KEYS.map((x) => [x, money(p.prices?.[x])])),
      credit_packs: (p.credit_packs || []).map((c) => ({ credits: parseInt(c.credits, 10) || 0, price: money(c.price) }))
        .filter((c) => c.credits > 0).sort((a, b) => a.credits - b.credits),
      features: (p.features || []).filter((f) => FEATURES[f]),
      limits: { professionals: Math.max(0, parseInt(p.limits?.professionals, 10) || 0), staff: Math.max(0, parseInt(p.limits?.staff, 10) || 0) },
    }];
  }));
  cfg.base_domain = String(cfg.base_domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  check(!cfg.base_domain || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cfg.base_domain), 'Domínio base inválido.');
  cfg.allow_self_signup = !!cfg.allow_self_signup;
  cfg.trial_days = Math.max(0, Number(cfg.trial_days) || 0);
  cfg.credit_low = Math.max(0, parseInt(cfg.credit_low, 10) || 0);
  cfg.credit_grace = Math.max(0, parseInt(cfg.credit_grace, 10) || 0);
  await db.collection('platform').doc('config').set(cfg);
  invalidatePlatform();
  res.json(cfg);
});

/** All salons with plan/status/domain and a few counters. */
router.get('/tenants', async (req, res) => {
  const platform = await getPlatform({ fresh: true });
  const list = rows(await db.collection('tenants').get()).map((t) => normalize(t.id, t, platform));
  res.json(list.map((t) => ({
    id: t.id, name: t.settings.salon_name || t.name, status: t.status, created_at: t.created_at,
    plan: t.plan.key, plan_name: t.plan.name, billing_status: t.plan.billing_status, billing_period: t.plan.billing_period,
    credits: t.plan.credits,
    trial_ends: t.trial_ends || '', paid_until: t.paid_until || '', setup_paid: !!t.setup_paid, upgrade_request: t.upgrade_request || null,
    owner_email: t.owner_email, custom_domain: t.custom_domain || '', domain_verified: !!t.domain_verified,
    logo: t.branding_overrides.logo || '',
  })).sort((a, b) => a.name.localeCompare(b.name)));
});

/** Creates a salon with its owner (admin) account and the walk-in counter account. */
router.post('/tenants', async (req, res) => {
  const b = req.body;
  const p = await getPlatform();
  check(b.name?.trim(), 'Indique o nome do salão.');
  check(b.owner?.password?.length >= 6, 'A palavra-passe da administração deve ter pelo menos 6 caracteres.');
  const r = await createTenant({
    slug: b.slug, name: b.name.trim(), plan: b.plan || 'trial', trialDays: p.trial_days,
    currency: b.currency || p.default_currency, timezone: b.timezone || p.default_timezone,
    owner: b.owner, counterPassword: b.counter_password, starterCatalog: b.starter_catalog !== false,
  });
  res.status(201).json({ tenant_id: r.tid });
});

/** Changes a salon's status (active/suspended), plan, trial end or owner email. */
router.put('/tenants/:tid', async (req, res) => {
  const ref = db.collection('tenants').doc(req.params.tid);
  check((await ref.get()).exists, 'Salão não encontrado.', 404);
  const b = req.body;
  const upd = {};
  if (b.status) upd.status = ['active', 'suspended'].includes(b.status) ? b.status : 'active';
  if (b.plan) {
    check(b.plan === 'trial' || PLAN_KEYS.includes(b.plan), 'Plano inválido.');
    upd.plan = b.plan;
    upd.upgrade_request = null; // a plan change answers any pending request
  }
  if (b.trial_ends !== undefined) { check(!b.trial_ends || isDate(b.trial_ends), 'Data inválida.'); upd.trial_ends = String(b.trial_ends); }
  if (b.paid_until !== undefined) { check(!b.paid_until || isDate(b.paid_until), 'Data inválida.'); upd.paid_until = String(b.paid_until); }
  if (b.setup_paid !== undefined) upd.setup_paid = !!b.setup_paid;
  if (b.billing_period !== undefined) { check(PERIOD_KEYS.includes(b.billing_period), 'Período inválido.'); upd.billing_period = b.billing_period; }
  // Manual credit adjustment (e.g. a gift or a correction): { credits_add: 50 }
  if (b.credits_add !== undefined) {
    const n = parseInt(b.credits_add, 10);
    check(Number.isFinite(n) && n !== 0, 'Quantidade inválida.');
    upd['credits.balance'] = FieldValue.increment(n);
    upd['credits.low_alerted'] = false;
  }
  if (b.owner_email !== undefined) upd.owner_email = String(b.owner_email);
  if (Object.keys(upd).some((k) => k.includes('.'))) await ref.update(upd); else await ref.set(upd, { merge: true });
  invalidateTenant(req.params.tid);
  res.json({ ok: true });
});

// ---------- Billing ----------

/** Invoices of all salons (optionally ?tenant_id=), newest first. */
router.get('/invoices', async (req, res) => {
  let q = db.collection('invoices');
  if (req.query.tenant_id) q = q.where('tenant_id', '==', String(req.query.tenant_id));
  res.json(rows(await q.get()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
});

/**
 * Issues an invoice for a salon: kind setup | weekly | monthly | annual | credits (with `credits`).
 * Amount defaults to the plan price; it can be overridden (discounts, symbolic prices).
 */
router.post('/invoices', async (req, res) => {
  const b = req.body;
  const inv = await createInvoice({ tenantId: b.tenant_id, plan: b.plan, kind: b.kind || 'annual', credits: b.credits, amount: b.amount, due_date: b.due_date, description: b.description });
  res.status(201).json(inv);
});

/** Records the payment of an invoice ({ status: 'paid', payment_method, payment_ref }) or cancels it. */
router.put('/invoices/:id', async (req, res) => {
  const ref = db.collection('invoices').doc(req.params.id);
  if (req.body.status === 'cancelled') {
    const inv = withId(await ref.get());
    check(inv, 'Fatura não encontrada.', 404);
    check(inv.status === 'open', 'Só faturas em aberto podem ser anuladas.');
    await ref.update({ status: 'cancelled' });
    return res.json({ ...inv, status: 'cancelled' });
  }
  check(req.body.status === 'paid', 'Estado inválido.');
  res.json(await payInvoice(req.params.id, { method: req.body.payment_method, ref: req.body.payment_ref }));
});

// ---------- Platform API keys (Stay+ Power BI across all salons) ----------
const I = require('../integrations');
router.get('/api-keys', async (req, res) => res.json(await I.listKeys((k) => k.scope === 'platform')));
router.post('/api-keys', async (req, res) => {
  check(String(req.body.name || '').trim(), 'Dê um nome à chave.');
  res.status(201).json(await I.createKey({ scope: 'platform', name: req.body.name, by: req.user?.email || 'superadmin' }));
});
router.delete('/api-keys/:id', async (req, res) => { await I.revokeKey(req.params.id, (k) => k.scope === 'platform'); res.json({ ok: true }); });

// ---------- Ads ----------
const { PLACEMENTS } = require('./ads');

/** Validates an ad campaign from the platform console. */
function adFields(b) {
  check(String(b.title || '').trim(), 'Indique o título do anúncio.');
  check(!b.link || /^https?:\/\//.test(b.link), 'O link deve começar por https://');
  check(!b.image || (/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(b.image) && b.image.length < 400_000), 'Imagem inválida ou demasiado grande (máx. ~300 KB).');
  const placements = (b.placements || []).filter((p) => PLACEMENTS.includes(p));
  check(placements.length, 'Escolha onde o anúncio aparece.');
  return {
    title: String(b.title).trim().slice(0, 80), body: String(b.body || '').slice(0, 200), image: b.image || '', link: b.link || '',
    cta: String(b.cta || 'Saber mais').slice(0, 24), advertiser: String(b.advertiser || '').slice(0, 80),
    placements, plans: (b.plans || []).filter((p) => PLAN_KEYS.includes(p)), tenants: (b.tenants || []).map(String),
    starts_on: isDate(b.starts_on) ? b.starts_on : '', ends_on: isDate(b.ends_on) ? b.ends_on : '', active: b.active !== false,
  };
}
/** All ad campaigns with their view/click counters. */
router.get('/ads', async (req, res) => res.json(rows(await db.collection('ads').get()).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))));
router.post('/ads', async (req, res) => {
  const ref = await db.collection('ads').add({ ...adFields(req.body), views: 0, clicks: 0, created_at: new Date().toISOString() });
  res.status(201).json(withId(await ref.get()));
});
router.put('/ads/:id', async (req, res) => {
  const ref = db.collection('ads').doc(req.params.id);
  check((await ref.get()).exists, 'Anúncio não encontrado.', 404);
  await ref.update(adFields(req.body));
  res.json(withId(await ref.get()));
});
router.delete('/ads/:id', async (req, res) => { await db.collection('ads').doc(req.params.id).delete(); res.json({ ok: true }); });

/** Domain mappings (host -> salon). */
router.get('/domains', async (req, res) => res.json(rows(await db.collection('domains').get())));

/**
 * Maps a host name to a salon and marks the salon's custom domain as verified.
 * Remember to also add the domain in Firebase Hosting (console) so it gets an SSL certificate.
 */
router.post('/domains', async (req, res) => {
  const host = String(req.body.host || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const tid = String(req.body.tenant_id || '');
  check(/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host), 'Domínio inválido.');
  const t = withId(await db.collection('tenants').doc(tid).get());
  check(t, 'Salão não encontrado.', 404);
  await db.collection('domains').doc(host).set({ tenant_id: tid, created_at: new Date().toISOString() });
  await db.collection('tenants').doc(tid).set({ custom_domain: host, domain_verified: true }, { merge: true });
  invalidateTenant(tid);
  res.status(201).json({ id: host, tenant_id: tid });
});

/** Removes a domain mapping. */
router.delete('/domains/:host', async (req, res) => {
  const ref = db.collection('domains').doc(req.params.host);
  const d = withId(await ref.get());
  check(d, 'Domínio não encontrado.', 404);
  await ref.delete();
  await db.collection('tenants').doc(d.tenant_id).set({ domain_verified: false }, { merge: true });
  invalidateTenant(d.tenant_id);
  res.json({ ok: true });
});

/** Platform admins management (add another super admin). */
router.post('/admins', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  check(/^\S+@\S+\.\S+$/.test(email), 'Email inválido.');
  check(req.body.password?.length >= 8, 'Palavra-passe com pelo menos 8 caracteres.');
  const dup = await db.collection('platform_admins').where('email', '==', email).limit(1).get();
  check(dup.empty, 'Já existe um administrador com este email.', 409);
  const ref = await db.collection('platform_admins').add({ name: req.body.name || email, email, password_hash: hash(req.body.password), active: true });
  res.status(201).json({ id: ref.id });
});

module.exports = router;
