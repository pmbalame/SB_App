// Ads ("anúncios"): campaigns created by the platform admin and shown in salons whose plan has no
// "no_ads" feature (the free plan), to their clients and staff. Views and clicks are counted per day
// so advertisers can be billed. Platform CRUD lives in routes/platform.js (/platform/ads).
const router = require('express').Router();
const { db, rows, FieldValue } = require('../firebase');
const { hasFeature } = require('../tenant');
const { check, today } = require('../util');

const PLACEMENTS = ['client_home', 'staff_dashboard', 'login'];

/** Active campaigns for a placement today, for this salon's plan (max 3, random order). */
router.get('/ads', async (req, res) => {
  if (hasFeature(req.tenant, 'no_ads')) return res.json([]);
  const placement = String(req.query.placement || 'client_home');
  const d = today(req.tenant.settings.timezone);
  const list = rows(await db.collection('ads').where('active', '==', true).get())
    .filter((a) => (a.placements || []).includes(placement)
      && (!a.starts_on || a.starts_on <= d) && (!a.ends_on || a.ends_on >= d)
      && (!a.plans?.length || a.plans.includes(req.tenant.plan.base))
      && (!a.tenants?.length || a.tenants.includes(req.tid)));
  list.sort(() => Math.random() - 0.5);
  res.json(list.slice(0, 3).map((a) => ({ id: a.id, title: a.title, body: a.body, image: a.image, link: a.link, cta: a.cta, advertiser: a.advertiser })));
});

/** Counts a view or a click ({ type: 'view' | 'click' }) — totals and per day, also per salon. */
router.post('/ads/:id/event', async (req, res) => {
  const type = req.body.type === 'click' ? 'clicks' : 'views';
  const ref = db.collection('ads').doc(req.params.id);
  check((await ref.get()).exists, 'Anúncio não encontrado.', 404);
  const d = today(req.tenant.settings.timezone);
  await ref.update({ [type]: FieldValue.increment(1), [`by_day.${d}.${type}`]: FieldValue.increment(1), [`by_tenant.${req.tid}.${type}`]: FieldValue.increment(1) });
  res.json({ ok: true });
});

module.exports = { router, PLACEMENTS };
