// Tenant (salon) model: defaults, loading with a short cache, and the Express middleware
// that attaches the current salon to every request.
const { db } = require('./firebase');
const { HttpError } = require('./util');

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
  payment_methods: ['Numerário', 'M-Pesa', 'e-Mola', 'Cartão', 'Transferência', 'Vale-oferta'],
  phone: '',
  address: '',
};

/** Default look & feel (logo is a small data URL stored on the tenant document). */
const DEFAULT_BRANDING = {
  logo: '',
  primary_color: '#c9a54c',
  accent_color: '#f0d78c',
  background_color: '#0b0b0b',
  tagline: 'ESTÉTICA',
};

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

/** Default platform-wide configuration (edited by the super admin). */
const DEFAULT_PLATFORM = {
  app_name: 'SB App',
  base_domain: '', // e.g. "sbapp.co.mz" -> salons reachable at <slug>.sbapp.co.mz
  app_url: '', // public URL of the hosting site, e.g. https://sbapp.web.app
  support_email: '',
  default_currency: 'MT',
  default_timezone: 'Africa/Maputo',
  allow_self_signup: false, // lets new salons create a trial account from the login page
  trial_days: 30,
};

const cache = new Map(); // tid -> { at, tenant }
const TTL_MS = 30 * 1000;

/** Merges stored tenant data with defaults so callers never see missing keys. */
function normalize(id, data) {
  return {
    id,
    ...data,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    branding: { ...DEFAULT_BRANDING, ...(data.branding || {}) },
    assessment: { ...DEFAULT_ASSESSMENT, ...(data.assessment || {}) },
  };
}

/** Loads a tenant by id (cached for 30 s per function instance). Returns null if missing. */
async function getTenant(tid, { fresh = false } = {}) {
  if (!tid || !/^[a-z0-9-]{2,40}$/.test(tid)) return null;
  const hit = cache.get(tid);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.tenant;
  const snap = await db.collection('tenants').doc(tid).get();
  const tenant = snap.exists ? normalize(snap.id, snap.data()) : null;
  cache.set(tid, { at: Date.now(), tenant });
  return tenant;
}

/** Drops the cached copy after an update so the next read is fresh. */
const invalidateTenant = (tid) => cache.delete(tid);

/** Loads platform config merged with defaults. */
async function getPlatform() {
  const snap = await db.collection('platform').doc('config').get();
  return { ...DEFAULT_PLATFORM, ...(snap.exists ? snap.data() : {}) };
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

/** Public subset of a tenant, safe to send to anyone (no owner data). */
const publicTenant = (t) => ({
  id: t.id, slug: t.id, name: t.settings.salon_name || t.name, status: t.status,
  settings: t.settings, branding: t.branding,
  assessment: t.assessment, custom_domain: t.domain_verified ? t.custom_domain : '',
});

module.exports = {
  DEFAULT_SETTINGS, DEFAULT_BRANDING, DEFAULT_ASSESSMENT, DEFAULT_PLATFORM,
  getTenant, invalidateTenant, getPlatform, requireTenant, publicTenant, normalize,
};
