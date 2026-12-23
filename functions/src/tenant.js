// Tenant (salon) model: defaults, plans & features, loading with a short cache, and the Express
// middleware that attaches the current salon (and its effective plan) to every request.
const { db } = require('./firebase');
const { HttpError, today } = require('./util');

/** Default per-salon business settings (editable by the salon admin). */
const DEFAULT_SETTINGS = {
  salon_name: 'Novo Salão',
  currency: 'MT',
  timezone: 'Africa/Maputo',
  open_time: '08:00',
  close_time: '19:00',
  closed_weekdays: [0], // 0 = Sunday
  slot_minutes: 30,
  points_per_currency: 0.01, // 1 point per 100 currency units
  auto_confirm: false, // true = client bookings are confirmed without staff review
  reminder_hours: [24, 2], // reminders sent to clients this many hours before a booking ([] = none)
  payment_methods: ['Numerário', 'M-Pesa', 'e-Mola', 'Cartão', 'Transferência', 'Vale-oferta'],
  phone: '',
  address: '',
};

/**
 * System look & feel used by every salon until it customizes its own (needs the "theme" feature).
 * The platform admin can change these defaults in platform/config.branding.
 * font: "modern" (Montserrat) or "classic" (Cinzel serif headings).
 */
const DEFAULT_BRANDING = {
  logo: '', // empty = system logo (/logo.svg)
  primary_color: '#8a5cf0',
  accent_color: '#e45fb4',
  background_color: '#0f0e14',
  tagline: 'SALÃO DE BELEZA',
  font: 'modern',
};
const THEME_KEYS = ['primary_color', 'accent_color', 'background_color', 'font'];

/** Default post-service assessment questionnaire shown to clients. */
const DEFAULT_ASSESSMENT = {
  enabled: true,
  questions: [
    { id: 'atendimento', label: 'Atendimento', type: 'stars' },
    { id: 'pontualidade', label: 'Pontualidade', type: 'stars' },
    { id: 'limpeza', label: 'Limpeza do espaço', type: 'stars' },
    { id: 'recomendaria', label: 'Recomendaria a uma amiga?', type: 'stars' },
  ],
};

/** Features that plans can include (label shown in the apps). */
const FEATURES = {
  logo: 'Logótipo próprio',
  theme: 'Cores e tipo de letra personalizados',
  promotions: 'Promoções e códigos promocionais',
  gifts: 'Vales-oferta e recompensas por pontos',
  assessment: 'Questionário de avaliação personalizado',
  reports: 'Relatórios completos',
  custom_domain: 'Domínio próprio',
  own_app: 'App Android com o nome e ícone do salão',
  priority_support: 'Implementação e suporte prioritário',
};

/**
 * Default commercial plans (prices in billing_currency, editable by the super admin).
 * setup_fee = one-time implementation fee; annual_fee = yearly subscription. limits: 0 = unlimited.
 */
const DEFAULT_PLANS = {
  basic: {
    name: 'Básico', description: 'Marcações na app e no balcão, agenda, clientes e pontos. Valor simbólico.',
    setup_fee: 0, annual_fee: 25, features: ['logo'], limits: { professionals: 2, staff: 2 },
  },
  professional: {
    name: 'Profissional', description: 'Personalização da marca, promoções, vales-oferta, avaliação e relatórios.',
    setup_fee: 0, annual_fee: 1200, features: ['logo', 'theme', 'promotions', 'gifts', 'assessment', 'reports'], limits: { professionals: 10, staff: 10 },
  },
  premium: {
    name: 'Premium', description: 'Implementação completa: domínio e app próprios, sem limites, suporte prioritário.',
    setup_fee: 15000, annual_fee: 0, features: Object.keys(FEATURES), limits: { professionals: 0, staff: 0 },
  },
};
const PLAN_KEYS = Object.keys(DEFAULT_PLANS);

/** Default platform-wide configuration (edited by the super admin). */
const DEFAULT_PLATFORM = {
  app_name: 'Stay+ Salon',
  company_name: 'Stay+', // company behind the product, shown as "Powered by Stay+"
  company_url: '',
  base_domain: '', // e.g. "stayplus.co.mz" -> salons reachable at <slug>.stayplus.co.mz
  app_url: '', // public URL of the hosting site, e.g. https://stayplus-salon.web.app
  support_email: '',
  support_phone: '',
  default_currency: 'MT',
  default_timezone: 'Africa/Maputo',
  allow_self_signup: false, // lets new salons create a trial account from the login page
  trial_days: 30, // trial = "professional" features for this many days, then "basic"
  billing_currency: 'USD',
  branding: { ...DEFAULT_BRANDING },
  plans: DEFAULT_PLANS,
};

const cache = new Map(); // tid -> { at, tenant }
let platformCache = null; // { at, platform }
const TTL_MS = 30 * 1000;

/** Loads platform config merged with defaults (cached 30 s per instance). */
async function getPlatform({ fresh = false } = {}) {
  if (!fresh && platformCache && Date.now() - platformCache.at < TTL_MS) return platformCache.platform;
  const snap = await db.collection('platform').doc('config').get();
  const data = snap.exists ? snap.data() : {};
  const platform = {
    ...DEFAULT_PLATFORM, ...data,
    branding: { ...DEFAULT_BRANDING, ...(data.branding || {}) },
    plans: Object.fromEntries(PLAN_KEYS.map((k) => [k, { ...DEFAULT_PLANS[k], ...(data.plans?.[k] || {}) }])),
  };
  platformCache = { at: Date.now(), platform };
  return platform;
}

/** Forgets cached platform config and tenants (after the super admin edits plans/branding). */
function invalidatePlatform() {
  platformCache = null;
  cache.clear();
}

/**
 * Works out the plan a salon is actually on today:
 * "trial" gives professional features until trial_ends, then falls back to basic.
 * billing_status: trial | active | unpaid (paid plan never paid) | overdue (paid_until passed).
 */
function effectivePlan(data, platform) {
  let key = data.plan === 'pro' ? 'professional' : data.plan;
  const d = today(data.settings?.timezone);
  let status = 'active';
  let name;
  if (key === 'trial' || !PLAN_KEYS.includes(key)) {
    const active = key === 'trial' && (!data.trial_ends || data.trial_ends >= d);
    status = active ? 'trial' : 'overdue';
    name = active ? 'Experiência gratuita' : undefined;
    key = active ? 'professional' : 'basic';
  } else {
    const p = platform.plans[key];
    if (p.annual_fee > 0) {
      if (!data.paid_until) status = 'unpaid';
      else if (data.paid_until < d) status = 'overdue';
    } else if (p.setup_fee > 0 && !data.setup_paid) status = 'unpaid';
  }
  const p = platform.plans[key];
  return {
    key: data.plan || 'trial', base: key, name: name || p.name, features: p.features, limits: p.limits,
    billing_status: status, trial_ends: data.trial_ends || '', paid_until: data.paid_until || '',
  };
}

/**
 * Merges stored tenant data with defaults so callers never see missing keys.
 * Branding = system defaults < platform defaults < salon overrides (theme only with the "theme" feature).
 */
function normalize(id, data, platform) {
  const plan = effectivePlan(data, platform);
  const own = { ...(data.branding || {}) };
  if (!plan.features.includes('theme')) THEME_KEYS.forEach((k) => delete own[k]);
  if (!plan.features.includes('logo')) delete own.logo;
  const assessment = { ...DEFAULT_ASSESSMENT, ...(data.assessment || {}) };
  if (!plan.features.includes('assessment')) assessment.questions = []; // overall stars + comment only
  return {
    id,
    ...data,
    plan,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    branding: { ...platform.branding, ...own },
    branding_overrides: data.branding || {},
    powered_by: { name: platform.company_name, url: platform.company_url },
    assessment,
  };
}

/** Loads a tenant by id (cached for 30 s per function instance). Returns null if missing. */
async function getTenant(tid, { fresh = false } = {}) {
  if (!tid || !/^[a-z0-9-]{2,40}$/.test(tid)) return null;
  const hit = cache.get(tid);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.tenant;
  const [snap, platform] = await Promise.all([db.collection('tenants').doc(tid).get(), getPlatform()]);
  const tenant = snap.exists ? normalize(snap.id, snap.data(), platform) : null;
  cache.set(tid, { at: Date.now(), tenant });
  return tenant;
}

/** Drops the cached copy after an update so the next read is fresh. */
const invalidateTenant = (tid) => cache.delete(tid);

/** True when the salon's current plan includes a feature. */
const hasFeature = (tenant, f) => tenant.plan.features.includes(f);

/** Middleware: blocks a route when the salon's plan doesn't include the feature (HTTP 402). */
const requireFeature = (f) => (req, res, next) => next(hasFeature(req.tenant, f) ? undefined
  : new HttpError(402, `Disponível num plano superior (${FEATURES[f]}). Veja "Plano e faturação".`));

/** Throws when adding one more item would pass the plan limit (0 = unlimited). */
function checkLimit(tenant, key, current) {
  const max = tenant.plan.limits?.[key] || 0;
  if (max && current >= max) {
    const label = key === 'professionals' ? 'profissionais ativas' : 'acessos da equipa';
    throw new HttpError(402, `O plano ${tenant.plan.name} permite até ${max} ${label}. Veja "Plano e faturação".`);
  }
}

/**
 * Express middleware: reads the salon id from the "X-Tenant" header (sent by the web/app client),
 * loads it and rejects unknown or suspended salons.
 */
async function requireTenant(req, res, next) {
  const tid = String(req.headers['x-tenant'] || req.query.tenant || '').toLowerCase();
  const tenant = await getTenant(tid);
  if (!tenant) return next(new HttpError(404, 'Salão não encontrado.'));
  if (tenant.status === 'suspended') return next(new HttpError(403, 'Este salão está temporariamente suspenso.'));
  req.tenant = tenant;
  req.tid = tenant.id;
  next();
}

/** Public subset of a tenant, safe to send to anyone (no owner or billing data). */
const publicTenant = (t) => ({
  id: t.id, slug: t.id, name: t.settings.salon_name || t.name, status: t.status,
  settings: t.settings, branding: t.branding, assessment: t.assessment,
  plan: { key: t.plan.base, name: t.plan.name, features: t.plan.features, limits: t.plan.limits },
  custom_domain: t.domain_verified ? t.custom_domain : '',
  powered_by: t.powered_by,
});

module.exports = {
  DEFAULT_SETTINGS, DEFAULT_BRANDING, DEFAULT_ASSESSMENT, DEFAULT_PLATFORM, DEFAULT_PLANS, PLAN_KEYS, FEATURES, THEME_KEYS,
  getTenant, invalidateTenant, getPlatform, invalidatePlatform, requireTenant, publicTenant, normalize,
  effectivePlan, hasFeature, requireFeature, checkLimit,
};
