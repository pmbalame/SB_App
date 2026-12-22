// Platform (SaaS owner) administration: super-admin login, platform/domain configuration,
// salon (tenant) lifecycle and custom-domain mapping.
const router = require('express').Router();
const { db, rows, withId } = require('../firebase');
const { requireSuperAdmin, passwordOk, platformToken, hash } = require('../auth');
const { getPlatform, invalidateTenant, DEFAULT_PLATFORM, normalize } = require('../tenant');
const { createTenant } = require('../provision');
const { HttpError, check } = require('../util');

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
router.get('/config', async (req, res) => res.json(await getPlatform()));
router.put('/config', async (req, res) => {
  const cfg = await getPlatform();
  for (const k of Object.keys(DEFAULT_PLATFORM)) if (req.body[k] !== undefined) cfg[k] = req.body[k];
  cfg.base_domain = String(cfg.base_domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  check(!cfg.base_domain || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cfg.base_domain), 'Domínio base inválido.');
  cfg.allow_self_signup = !!cfg.allow_self_signup;
  cfg.trial_days = Math.max(0, Number(cfg.trial_days) || 0);
  await db.collection('platform').doc('config').set(cfg);
  res.json(cfg);
});

/** All salons with plan/status/domain and a few counters. */
router.get('/tenants', async (req, res) => {
  const list = rows(await db.collection('tenants').get()).map((t) => normalize(t.id, t));
  res.json(list.map((t) => ({
    id: t.id, name: t.settings.salon_name || t.name, status: t.status, plan: t.plan, created_at: t.created_at,
    trial_ends: t.trial_ends || '', owner_email: t.owner_email, custom_domain: t.custom_domain || '', domain_verified: !!t.domain_verified,
    logo: t.branding.logo,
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
  if (b.plan) upd.plan = String(b.plan);
  if (b.trial_ends !== undefined) upd.trial_ends = String(b.trial_ends);
  if (b.owner_email !== undefined) upd.owner_email = String(b.owner_email);
  await ref.set(upd, { merge: true });
  invalidateTenant(req.params.tid);
  res.json({ ok: true });
});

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
