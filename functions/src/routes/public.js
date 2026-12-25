// Public endpoints (no tenant header needed): find a salon by domain/slug and self-signup.
const router = require('express').Router();
const { db } = require('../firebase');
const { getTenant, getPlatform, publicTenant } = require('../tenant');
const { createTenant } = require('../provision');
const { HttpError, check } = require('../util');

/** Platform branding/config needed by the login screen (no secrets). */
router.get('/platform', async (req, res) => {
  const p = await getPlatform();
  res.json({ app_name: p.app_name, company_name: p.company_name, company_url: p.company_url, trial_days: p.trial_days, base_domain: p.base_domain, app_url: p.app_url, support_email: p.support_email, allow_self_signup: p.allow_self_signup });
});

/**
 * Resolves which salon a visitor wants, in this order:
 * 1. custom domain mapped in domains/{host}  2. "<slug>.<base_domain>" subdomain  3. explicit ?slug=
 */
router.get('/resolve', async (req, res) => {
  const host = String(req.query.host || '').toLowerCase().replace(/:\d+$/, '');
  let tid = null;
  if (host) {
    const d = await db.collection('domains').doc(host).get();
    if (d.exists) tid = d.data().tenant_id;
    if (!tid) {
      const { base_domain: base } = await getPlatform();
      if (base && host.endsWith(`.${base}`)) tid = host.slice(0, -(base.length + 1)).split('.').pop();
    }
  }
  if (!tid && req.query.slug) tid = String(req.query.slug).toLowerCase();
  const t = tid ? await getTenant(tid) : null;
  if (!t) throw new HttpError(404, 'Salão não encontrado.');
  res.json(publicTenant(t));
});

/** Public profile of a salon: name, branding, opening hours, assessment questions. */
router.get('/tenants/:tid', async (req, res) => {
  const t = await getTenant(String(req.params.tid).toLowerCase());
  if (!t) throw new HttpError(404, 'Salão não encontrado.');
  res.json(publicTenant(t));
});

/** Self-service signup of a new salon (only when the super admin enabled it). Starts as a trial. */
router.post('/signup', async (req, res) => {
  const p = await getPlatform();
  check(p.allow_self_signup, 'O registo de novos salões está fechado. Contacte-nos.', 403);
  const b = req.body;
  check(b.salon_name?.trim(), 'Indique o nome do salão.');
  check(b.password?.length >= 6, 'A palavra-passe deve ter pelo menos 6 caracteres.');
  const { tid } = await createTenant({
    slug: b.slug || b.salon_name, name: b.salon_name.trim(), plan: 'trial', trialDays: p.trial_days,
    currency: p.default_currency, timezone: p.default_timezone,
    owner: { name: b.owner_name, phone: b.phone, password: b.password, email: b.email },
  });
  res.status(201).json({ tenant_id: tid });
});

module.exports = router;
