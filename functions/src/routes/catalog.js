// Salon catalog and configuration: services & prices, professionals, business settings,
// branding (logo/colors), post-service assessment questions and custom-domain request.
const router = require('express').Router();
const { db, col, rows, withId } = require('../firebase');
const { requireAuth, requireRole, isStaff, decode } = require('../auth');
const {
  invalidateTenant, publicTenant, DEFAULT_SETTINGS, THEME_KEYS, hasFeature, requireFeature, checkLimit, getPlatform, PLAN_KEYS, FEATURES, PERIODS,
} = require('../tenant');
const { createInvoice } = require('../billing');
const { activePromotions, quote } = require('../pricing');
const { emitStaff, emitPublic } = require('../realtime');
const { HttpError, check, today } = require('../util');

/** True when the (optional) bearer token belongs to staff of this salon: they also see inactive items. */
async function viewerIsStaff(req) {
  try {
    const c = await decode(req);
    return !!c && (c.role === 'superadmin' || (c.tid === req.tid && isStaff(c)));
  } catch {
    return false;
  }
}

const byName = (a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name);

// ---------- Services ----------

/** Lists services with today's promotional price. Staff + ?all=1 also get inactive ones. */
router.get('/services', async (req, res) => {
  const all = req.query.all && (await viewerIsStaff(req));
  const list = rows(await col(req.tid, 'services').get()).filter((s) => all || s.active).sort(byName);
  const promos = await activePromotions(req.tenant);
  const d = today(req.tenant.settings.timezone);
  res.json(list.map((s) => ({ ...s, ...prefix(quote(s, promos.filter((p) => !p.code), d)) })));
});
/** Renames quote fields so they don't overwrite the service's own price ("promo_price", ...). */
const prefix = (q) => ({ promo_price: q.price, promo_discount: q.discount, promo_name: q.promotion_name });

/** Validates and normalizes service input. */
function serviceFields(b) {
  check(b.name?.trim(), 'Indique o nome do serviço.');
  check(Number(b.price) >= 0, 'Preço inválido.');
  return {
    name: b.name.trim(), category: b.category || '', description: b.description || '',
    price: Number(b.price) || 0, duration_min: Math.max(5, Number(b.duration_min) || 60), active: !!b.active,
  };
}
router.post('/services', requireAuth, requireRole('admin'), async (req, res) => {
  const ref = await col(req.tid, 'services').add(serviceFields(req.body));
  emitStaff(req.tid, 'catalog');
  res.status(201).json(withId(await ref.get()));
});
router.put('/services/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const ref = col(req.tid, 'services').doc(req.params.id);
  check((await ref.get()).exists, 'Serviço não encontrado.', 404);
  await ref.set(serviceFields(req.body));
  emitStaff(req.tid, 'catalog');
  res.json(withId(await ref.get()));
});

// ---------- Professionals ----------

/** Lists professionals (staff + ?all=1 includes inactive). */
router.get('/professionals', async (req, res) => {
  const all = req.query.all && (await viewerIsStaff(req));
  res.json(rows(await col(req.tid, 'professionals').get()).filter((p) => all || p.active).sort((a, b) => a.name.localeCompare(b.name)));
});
/** Validates professional input. */
function proFields(b) {
  check(b.name?.trim(), 'Indique o nome da profissional.');
  return { name: b.name.trim(), specialty: b.specialty || '', color: b.color || '#8A5CF0', active: b.active !== false };
}
/** Number of active professionals (for the plan limit). */
const activePros = async (tid) => (await col(tid, 'professionals').where('active', '==', true).get()).size;

router.post('/professionals', requireAuth, requireRole('admin'), async (req, res) => {
  const data = proFields(req.body);
  if (data.active) checkLimit(req.tenant, 'professionals', await activePros(req.tid));
  const ref = await col(req.tid, 'professionals').add(data);
  emitStaff(req.tid, 'catalog');
  res.status(201).json(withId(await ref.get()));
});
router.put('/professionals/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const ref = col(req.tid, 'professionals').doc(req.params.id);
  const cur = await ref.get();
  check(cur.exists, 'Profissional não encontrada.', 404);
  const data = proFields(req.body);
  if (data.active && !cur.data().active) checkLimit(req.tenant, 'professionals', await activePros(req.tid));
  await ref.set(data);
  emitStaff(req.tid, 'catalog');
  res.json(withId(await ref.get()));
});

// ---------- Salon configuration ----------

/** Public salon profile (settings + branding + assessment questions). */
router.get('/settings', (req, res) => res.json(publicTenant(req.tenant)));

/** Saves one section of the tenant document and notifies connected devices. */
async function saveSection(req, section, value, merge = true) {
  if (merge) await db.collection('tenants').doc(req.tid).set({ [section]: value }, { merge: true });
  else await db.collection('tenants').doc(req.tid).update({ [section]: value });
  invalidateTenant(req.tid);
  emitStaff(req.tid, 'catalog');
  emitPublic(req.tid, 'tenant');
}

/** Business settings: hours, closed days, currency, time zone, loyalty points, payment methods. */
router.put('/settings', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body;
  const s = { ...req.tenant.settings };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (b[k] !== undefined) s[k] = b[k];
  check(/^\d{2}:\d{2}$/.test(s.open_time) && /^\d{2}:\d{2}$/.test(s.close_time) && s.open_time < s.close_time, 'Horário inválido.');
  try { new Intl.DateTimeFormat('en', { timeZone: s.timezone }); } catch { throw new HttpError(400, 'Fuso horário inválido.'); }
  s.slot_minutes = Math.max(5, Number(s.slot_minutes) || 30);
  s.points_per_currency = Math.max(0, Number(s.points_per_currency) || 0);
  s.closed_weekdays = (s.closed_weekdays || []).map(Number).filter((d) => d >= 0 && d <= 6);
  s.payment_methods = (s.payment_methods || []).map(String).filter(Boolean);
  s.auto_confirm = !!s.auto_confirm;
  s.reminder_hours = [...new Set((Array.isArray(s.reminder_hours) ? s.reminder_hours : []).map(Number).filter((h) => h > 0 && h <= 72))].sort((a, b) => b - a);
  await saveSection(req, 'settings', s);
  res.json(s);
});

/**
 * Branding overrides of the salon: logo (small data URL, max ~300 KB, "logo" feature), tagline,
 * and colors/font ("theme" feature). Only overrides are stored; { reset: true } goes back to the system theme.
 */
router.put('/branding', requireAuth, requireRole('admin'), async (req, res) => {
  const t = req.tenant;
  if (req.body.reset) {
    await db.collection('tenants').doc(req.tid).update({ branding: {} });
    invalidateTenant(req.tid); emitStaff(req.tid, 'catalog'); emitPublic(req.tid, 'tenant');
    return res.json({});
  }
  const b = { ...t.branding_overrides };
  if (req.body.tagline !== undefined) b.tagline = String(req.body.tagline).slice(0, 40);
  if (req.body.logo !== undefined && req.body.logo !== t.branding.logo) {
    check(hasFeature(t, 'logo') || !req.body.logo, 'O logótipo próprio não está incluído no seu plano.', 402);
    b.logo = String(req.body.logo);
    check(!b.logo || /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(b.logo), 'O logótipo deve ser uma imagem PNG, JPG, WEBP ou SVG.');
    check(b.logo.length < 400_000, 'O logótipo é demasiado grande (máx. ~300 KB).');
  }
  const themeChanged = THEME_KEYS.filter((k) => req.body[k] !== undefined && req.body[k] !== t.branding[k]);
  if (themeChanged.length) {
    check(hasFeature(t, 'theme'), 'Cores e tipo de letra personalizados estão disponíveis no plano Profissional.', 402);
    for (const k of themeChanged) b[k] = String(req.body[k]);
    for (const k of ['primary_color', 'accent_color', 'background_color']) check(!b[k] || /^#[0-9a-f]{6}$/i.test(b[k]), 'Cor inválida.');
    check(!b.font || ['modern', 'classic'].includes(b.font), 'Tipo de letra inválido.');
  }
  await saveSection(req, 'branding', b, false);
  res.json(b);
});

/** Assessment questionnaire shown to clients after a completed service. */
router.put('/assessment', requireAuth, requireRole('admin'), requireFeature('assessment'), async (req, res) => {
  const qs = (req.body.questions || []).slice(0, 10).map((q, i) => ({
    id: String(q.id || `q${i + 1}`).replace(/[^a-z0-9_]/gi, '').slice(0, 30) || `q${i + 1}`,
    label: String(q.label || '').trim().slice(0, 120),
    type: q.type === 'text' ? 'text' : 'stars',
  })).filter((q) => q.label);
  const a = { enabled: !!req.body.enabled, questions: qs };
  await saveSection(req, 'assessment', a);
  res.json(a);
});

/** Salon admin asks for a custom domain; the platform admin verifies and activates it. */
router.put('/domain', requireAuth, requireRole('admin'), requireFeature('custom_domain'), async (req, res) => {
  const host = String(req.body.custom_domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  check(!host || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host), 'Domínio inválido.');
  await db.collection('tenants').doc(req.tid).set({ custom_domain: host, domain_verified: false }, { merge: true });
  invalidateTenant(req.tid);
  res.json({ custom_domain: host, domain_verified: false });
});

/** Domain info for the salon admin's settings page. */
router.get('/domain', requireAuth, requireRole('admin'), async (req, res) => {
  const t = req.tenant;
  const p = (await db.collection('platform').doc('config').get()).data() || {};
  res.json({
    slug: t.id, custom_domain: t.custom_domain || '', domain_verified: !!t.domain_verified,
    subdomain: p.base_domain ? `${t.id}.${p.base_domain}` : '',
    app_link: p.app_url ? `${p.app_url.replace(/\/$/, '')}/s/${t.id}` : `/s/${t.id}`,
  });
});

// ---------- Plan & billing (salon admin) ----------

/** The salon's plan, billing status (period, credits), the plan catalog, periods and its invoices. */
router.get('/billing', requireAuth, requireRole('admin'), async (req, res) => {
  const platform = await getPlatform();
  const invoices = rows(await db.collection('invoices').where('tenant_id', '==', req.tid).get())
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  res.json({
    plan: req.tenant.plan, upgrade_request: req.tenant.upgrade_request || null,
    currency: platform.billing_currency, plans: platform.plans, periods: PERIODS, features: FEATURES,
    credit_low: platform.credit_low, credit_grace: platform.credit_grace,
    support_email: platform.support_email, support_phone: platform.support_phone, invoices,
  });
});

/**
 * The salon chooses a plan (and period, or a credit pack for prepaid). Paid choices issue an invoice
 * right away; the plan switches when the payment is recorded. The free plan switches immediately.
 * Body: { plan, period?: weekly|monthly|annual, credits?: pack size, note? }
 */
router.post('/billing/upgrade', requireAuth, requireRole('admin'), async (req, res) => {
  const platform = await getPlatform();
  const key = req.body.plan;
  check(PLAN_KEYS.includes(key), 'Plano inválido.');
  const plan = platform.plans[key];
  const tref = db.collection('tenants').doc(req.tid);
  if (plan.billing === 'free') {
    await tref.update({ plan: key, upgrade_request: null });
    invalidateTenant(req.tid);
    return res.json({ plan: key, invoice: null });
  }
  let kind;
  if (plan.billing === 'subscription') { kind = req.body.period; check(PERIODS[kind] && plan.prices[kind] > 0, 'Escolha o período de pagamento.'); }
  else if (plan.billing === 'prepaid') kind = 'credits';
  else kind = 'setup';
  const invoice = await createInvoice({ tenantId: req.tid, plan: key, kind, credits: req.body.credits });
  const request = { plan: key, plan_name: plan.name, period: kind, invoice_id: invoice.id, note: String(req.body.note || '').slice(0, 500), by: req.user.name, at: new Date().toISOString() };
  await tref.update({ upgrade_request: request });
  invalidateTenant(req.tid);
  res.json({ plan: key, invoice, request });
});

/** Prepaid: buys another credit pack now ({ credits }) — issues the invoice. */
router.post('/billing/topup', requireAuth, requireRole('admin'), async (req, res) => {
  check(req.tenant.plan.billing === 'prepaid', 'O seu plano não usa marcações pré-pagas.');
  res.status(201).json(await createInvoice({ tenantId: req.tid, plan: req.tenant.plan.base, kind: 'credits', credits: req.body.credits }));
});

/** Prepaid: automatic top-up when credits run low ({ credits: pack size } or { credits: null } to turn off). */
router.put('/billing/auto-topup', requireAuth, requireRole('admin'), async (req, res) => {
  const platform = await getPlatform();
  const n = req.body.credits ? parseInt(req.body.credits, 10) : null;
  check(n === null || platform.plans.prepaid.credit_packs.some((p) => p.credits === n), 'Escolha um dos pacotes.');
  await db.collection('tenants').doc(req.tid).update({ 'credits.auto_topup': n });
  invalidateTenant(req.tid);
  res.json({ auto_topup: n });
});

module.exports = router;
