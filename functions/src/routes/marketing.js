// Sales & gifts: promotions (discounts), gift cards ("vales-oferta") and loyalty rewards.
const router = require('express').Router();
const { db, col, rows, withId } = require('../firebase');
const { requireAuth, requireRole } = require('../auth');
const { requireFeature, hasFeature } = require('../tenant');
const { notifyUser, broadcastClients } = require('../notify');
const { money } = require('../util');
const { emitStaff, emitPublic } = require('../realtime');
const { check, isDate, randomCode, round2, normLogin, today } = require('../util');

// ---------- Promotions ----------

/** Validates promotion input. type: "percent" (value = %) or "fixed" (value = amount off). */
function promoFields(b) {
  check(b.name?.trim(), 'Indique o nome da promoção.');
  const value = Number(b.value);
  check(b.type === 'percent' ? value > 0 && value <= 100 : value > 0, 'Valor do desconto inválido.');
  check(!b.starts_on || isDate(b.starts_on), 'Data de início inválida.');
  check(!b.ends_on || isDate(b.ends_on), 'Data de fim inválida.');
  check(!b.starts_on || !b.ends_on || b.starts_on <= b.ends_on, 'A data de fim é anterior à de início.');
  return {
    name: b.name.trim(), description: b.description || '', type: b.type === 'percent' ? 'percent' : 'fixed', value,
    service_ids: (b.service_ids || []).map(String), weekdays: (b.weekdays || []).map(Number),
    starts_on: b.starts_on || '', ends_on: b.ends_on || '',
    code: String(b.code || '').trim().toUpperCase(), active: b.active !== false,
  };
}

/** Promotions visible to clients today (no code-only promos) or, for admin with ?all=1, every promotion. */
router.get('/promotions', requireAuth, async (req, res) => {
  if (!hasFeature(req.tenant, 'promotions')) return res.json([]);
  let list = rows(await col(req.tid, 'promotions').get());
  if (!(req.query.all && req.user.role === 'admin')) {
    const d = today(req.tenant.settings.timezone);
    list = list.filter((p) => p.active && !p.code && (!p.ends_on || p.ends_on >= d));
  }
  res.json(list.sort((a, b) => (b.starts_on || '').localeCompare(a.starts_on || '')));
});
router.post('/promotions', requireAuth, requireRole('admin'), requireFeature('promotions'), async (req, res) => {
  const ref = await col(req.tid, 'promotions').add(promoFields(req.body));
  emitStaff(req.tid, 'catalog'); emitPublic(req.tid, 'catalog');
  res.status(201).json(withId(await ref.get()));
});
router.put('/promotions/:id', requireAuth, requireRole('admin'), requireFeature('promotions'), async (req, res) => {
  const ref = col(req.tid, 'promotions').doc(req.params.id);
  check((await ref.get()).exists, 'Promoção não encontrada.', 404);
  await ref.set(promoFields(req.body));
  emitStaff(req.tid, 'catalog'); emitPublic(req.tid, 'catalog');
  res.json(withId(await ref.get()));
});
/**
 * Announces a promotion to every client (inbox + push). Allowed once per promotion per day
 * so clients aren't spammed.
 */
router.post('/promotions/:id/announce', requireAuth, requireRole('admin'), requireFeature('promotions'), async (req, res) => {
  const ref = col(req.tid, 'promotions').doc(req.params.id);
  const p = withId(await ref.get());
  check(p?.active, 'Promoção não encontrada ou inativa.', 404);
  const d = today(req.tenant.settings.timezone);
  check(p.announced_on !== d, 'Esta promoção já foi anunciada hoje.', 429);
  const off = p.type === 'percent' ? `${p.value}% de desconto` : `${money(p.value, req.tenant.settings.currency)} de desconto`;
  const r = await broadcastClients(req.tid, {
    title: `🎉 ${p.name}`, body: `${p.description || off}${p.code ? ` · Código ${p.code}` : ''}${p.ends_on ? ` · até ${p.ends_on.split('-').reverse().join('/')}` : ''}`,
    type: 'promo', link: '/ofertas',
  });
  await ref.update({ announced_on: d });
  res.json(r);
});

router.delete('/promotions/:id', requireAuth, requireRole('admin'), async (req, res) => {
  await col(req.tid, 'promotions').doc(req.params.id).delete();
  emitStaff(req.tid, 'catalog');
  res.json({ ok: true });
});

// ---------- Gift cards ----------

/**
 * Gift cards: staff list all; a client sees the cards addressed to their phone.
 * The document id is the redeemable code.
 */
router.get('/gift-cards', requireAuth, async (req, res) => {
  const ref = col(req.tid, 'gift_cards');
  check(['client', 'admin', 'manager'].includes(req.user.role), 'Sem permissão.', 403);
  const list = req.user.role === 'client'
    ? rows(await ref.where('recipient_phone', '==', req.user.phone).get())
    : rows(await ref.get());
  res.json(list.sort((a, b) => b.created_at.localeCompare(a.created_at)));
});

/** Tells the gift card's recipient, when they have an account in the salon. */
async function giftAlert(req, code, card) {
  if (!card.recipient_phone) return;
  const l = await col(req.tid, 'logins').doc(card.recipient_phone).get();
  if (!l.exists) return;
  await notifyUser(req.tid, l.data().user_id, {
    title: '🎁 Recebeu um vale-oferta!', type: 'gift', link: '/ofertas',
    body: `${money(card.value, req.tenant.settings.currency)}${card.buyer_name ? ` oferecido por ${card.buyer_name}` : ''} · código ${code}`,
  });
}

/** Issues a new gift card with a unique random code (admin/manager, e.g. when one is sold at the desk). */
router.post('/gift-cards', requireAuth, requireRole('admin', 'manager'), requireFeature('gifts'), async (req, res) => {
  const b = req.body;
  const value = round2(b.value);
  check(value > 0, 'Indique o valor do vale.');
  check(!b.expires_on || isDate(b.expires_on), 'Data de validade inválida.');
  const card = {
    value, balance: value, status: 'active',
    recipient_name: b.recipient_name || '', recipient_phone: normLogin(b.recipient_phone),
    buyer_name: b.buyer_name || '', message: String(b.message || '').slice(0, 300),
    expires_on: b.expires_on || '', created_by: req.user.id, created_at: new Date().toISOString(), redemptions: [],
  };
  // Retry on the (unlikely) event of a code collision.
  for (let i = 0; i < 5; i++) {
    const code = randomCode(8);
    try {
      await col(req.tid, 'gift_cards').doc(code).create(card);
      await giftAlert(req, code, card);
      return res.status(201).json({ id: code, code, ...card });
    } catch (e) {
      if (e.code !== 6) throw e;
    }
  }
  throw new Error('Could not allocate a gift card code');
});

/** Looks up a gift card by code (staff, to check the balance before using it). */
router.get('/gift-cards/:code', requireAuth, requireRole('admin', 'manager'), async (req, res) => {
  const g = withId(await col(req.tid, 'gift_cards').doc(String(req.params.code).toUpperCase()).get());
  check(g, 'Vale-oferta não encontrado.', 404);
  res.json({ code: g.id, ...g });
});

/** Cancels a gift card (admin). */
router.post('/gift-cards/:code/cancel', requireAuth, requireRole('admin'), async (req, res) => {
  await col(req.tid, 'gift_cards').doc(String(req.params.code).toUpperCase()).update({ status: 'cancelled' });
  res.json({ ok: true });
});

// ---------- Loyalty rewards ----------

/** Rewards catalog ("gifts" clients can exchange for loyalty points). */
router.get('/rewards', requireAuth, async (req, res) => {
  const list = rows(await col(req.tid, 'rewards').get()).filter((r) => r.active || (req.query.all && req.user.role === 'admin'));
  res.json(list.sort((a, b) => a.points_cost - b.points_cost));
});
/** Validates reward input. */
function rewardFields(b) {
  check(b.name?.trim(), 'Indique o nome da recompensa.');
  check(Number(b.points_cost) > 0, 'Indique quantos pontos custa.');
  return { name: b.name.trim(), description: b.description || '', points_cost: Math.round(Number(b.points_cost)), active: b.active !== false };
}
router.post('/rewards', requireAuth, requireRole('admin'), requireFeature('gifts'), async (req, res) => {
  const ref = await col(req.tid, 'rewards').add(rewardFields(req.body));
  res.status(201).json(withId(await ref.get()));
});
router.put('/rewards/:id', requireAuth, requireRole('admin'), requireFeature('gifts'), async (req, res) => {
  await col(req.tid, 'rewards').doc(req.params.id).set(rewardFields(req.body));
  res.json(withId(await col(req.tid, 'rewards').doc(req.params.id).get()));
});

/** Staff exchanges a client's points for a reward at the desk (atomic: points can't go negative). */
router.post('/clients/:id/redeem', requireAuth, requireRole('admin', 'manager'), requireFeature('gifts'), async (req, res) => {
  const { tid } = req;
  const result = await db.runTransaction(async (tx) => {
    const reward = withId(await tx.get(col(tid, 'rewards').doc(String(req.body.reward_id))));
    check(reward?.active, 'Recompensa inválida.');
    const clientRef = col(tid, 'users').doc(req.params.id);
    const client = withId(await tx.get(clientRef));
    check(client?.role === 'client', 'Cliente não encontrado.', 404);
    check((client.points || 0) >= reward.points_cost, `Pontos insuficientes (${client.points || 0}/${reward.points_cost}).`);
    tx.update(clientRef, { points: client.points - reward.points_cost });
    tx.set(col(tid, 'reward_redemptions').doc(), {
      client_id: client.id, client_name: client.name, reward_id: reward.id, reward_name: reward.name,
      points: reward.points_cost, by: req.user.id, created_at: new Date().toISOString(),
    });
    return { points: client.points - reward.points_cost, client_id: client.id, reward: reward.name };
  });
  await notifyUser(tid, result.client_id, {
    title: 'Recompensa trocada ✓', body: `${result.reward} · restam ${result.points} pontos.`, type: 'gift', link: '/ofertas',
  });
  res.json({ points: result.points });
});

/** History of rewards redeemed by a client (staff) or by me (client). */
router.get('/redemptions', requireAuth, async (req, res) => {
  const clientId = req.user.role === 'client' ? req.user.id : String(req.query.client_id || '');
  check(clientId, 'Indique o cliente.');
  check(req.user.role !== 'counter', 'Sem permissão.', 403);
  const list = rows(await col(req.tid, 'reward_redemptions').where('client_id', '==', clientId).get());
  res.json(list.sort((a, b) => b.created_at.localeCompare(a.created_at)));
});

module.exports = router;
