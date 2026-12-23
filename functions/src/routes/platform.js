// Platform (SaaS owner) administration: super-admin login, platform/domain configuration,
// salon (tenant) lifecycle, plans & billing (invoices/payments) and custom-domain mapping.
const router = require('express').Router();
const { db, rows, withId } = require('../firebase');
const { requireSuperAdmin, passwordOk, platformToken, hash } = require('../auth');
const {
  getPlatform, invalidateTenant, invalidatePlatform, DEFAULT_PLATFORM, DEFAULT_BRANDING, PLAN_KEYS, FEATURES, normalize,
} = require('../tenant');
const { createTenant } = require('../provision');
const { notifyStaff } = require('../notify');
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
 * without its own theme) and the plan catalog (name, description, setup_fee, annual_fee, features, limits).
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
    return [k, {
      name: String(p.name).trim(), description: String(p.description || ''),
      setup_fee: Math.max(0, round2(Number(p.setup_fee) || 0)), annual_fee: Math.max(0, round2(Number(p.annual_fee) || 0)),
      features: (p.features || []).filter((f) => FEATURES[f]),
      limits: { professionals: Math.max(0, parseInt(p.limits?.professionals, 10) || 0), staff: Math.max(0, parseInt(p.limits?.staff, 10) || 0) },
    }];
  }));
  cfg.base_domain = String(cfg.base_domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  check(!cfg.base_domain || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cfg.base_domain), 'Domínio base inválido.');
  cfg.allow_self_signup = !!cfg.allow_self_signup;
  cfg.trial_days = Math.max(0, Number(cfg.trial_days) || 0);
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
    plan: t.plan.key, plan_name: t.plan.name, billing_status: t.plan.billing_status,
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
  if (b.owner_email !== undefined) upd.owner_email = String(b.owner_email);
  await ref.set(upd, { merge: true });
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
 * Issues an invoice for a salon. kind "setup" = implementation fee, "annual" = one year of subscription.
 * Amount defaults to the plan price; it can be overridden (discounts, symbolic prices).
 */
router.post('/invoices', async (req, res) => {
  const b = req.body;
  const platform = await getPlatform({ fresh: true });
  const t = withId(await db.collection('tenants').doc(String(b.tenant_id || '')).get());
  check(t, 'Salão não encontrado.', 404);
  const planKey = PLAN_KEYS.includes(b.plan) ? b.plan : (t.plan === 'pro' ? 'professional' : t.plan);
  check(PLAN_KEYS.includes(planKey), 'Escolha o plano a faturar.');
  const kind = b.kind === 'setup' ? 'setup' : 'annual';
  const plan = platform.plans[planKey];
  const amount = round2(b.amount != null && b.amount !== '' ? Number(b.amount) : kind === 'setup' ? plan.setup_fee : plan.annual_fee);
  check(amount >= 0, 'Valor inválido.');
  const year = String(today()).slice(0, 4);
  const count = (await db.collection('invoices').where('year', '==', year).get()).size;
  const ref = await db.collection('invoices').add({
    number: `${year}-${String(count + 1).padStart(4, '0')}`, year,
    tenant_id: t.id, tenant_name: t.settings?.salon_name || t.name, plan: planKey, plan_name: plan.name, kind,
    description: b.description || (kind === 'setup' ? `Implementação — plano ${plan.name}` : `Assinatura anual — plano ${plan.name}`),
    amount, currency: platform.billing_currency, status: 'open',
    due_date: isDate(b.due_date) ? b.due_date : today(), created_at: new Date().toISOString(),
  });
  await notifyStaff(t.id, {
    title: 'Nova fatura da plataforma', body: `${plan.name} · ${amount} ${platform.billing_currency}. Veja os dados de pagamento em "Plano e faturação".`,
    type: 'billing', link: '/gestao/plano',
  }, ['admin']);
  res.status(201).json({ id: ref.id });
});

/**
 * Records the payment of an invoice (or cancels it). Paying applies it to the salon:
 * plan switched to the invoice's plan; "annual" extends paid_until by one year; "setup" marks setup_paid.
 */
router.put('/invoices/:id', async (req, res) => {
  const ref = db.collection('invoices').doc(req.params.id);
  await db.runTransaction(async (tx) => {
    const inv = withId(await tx.get(ref));
    check(inv, 'Fatura não encontrada.', 404);
    if (req.body.status === 'cancelled') {
      check(inv.status === 'open', 'Só faturas em aberto podem ser anuladas.');
      tx.update(ref, { status: 'cancelled' });
      return;
    }
    check(req.body.status === 'paid' && inv.status === 'open', 'Esta fatura não está em aberto.');
    const tref = db.collection('tenants').doc(inv.tenant_id);
    const t = (await tx.get(tref)).data();
    const upd = { plan: inv.plan, upgrade_request: null };
    if (inv.kind === 'annual') {
      const d = today(t.settings?.timezone);
      const from = t.paid_until && t.paid_until > d ? t.paid_until : d;
      upd.paid_until = `${Number(from.slice(0, 4)) + 1}${from.slice(4)}`;
    } else upd.setup_paid = true;
    tx.update(tref, upd);
    tx.update(ref, {
      status: 'paid', paid_at: new Date().toISOString(),
      payment_method: String(req.body.payment_method || ''), payment_ref: String(req.body.payment_ref || ''),
    });
  });
  const inv = withId(await ref.get());
  invalidateTenant(inv.tenant_id);
  if (inv.status === 'paid') {
    await notifyStaff(inv.tenant_id, { title: `Pagamento recebido ✓ Plano ${inv.plan_name} ativo`, body: `Fatura ${inv.number}. Obrigado!`, type: 'billing', link: '/gestao/plano' }, ['admin']);
  }
  res.json(inv);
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
