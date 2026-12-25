// Alerts inbox (the bell in the app), push device registration and notification preferences.
// Works for every salon role; superadmins acting in a salon have no inbox there.
const router = require('express').Router();
const { col, rows } = require('../firebase');
const { requireAuth } = require('../auth');
const { addToken, removeToken } = require('../notify');
const { check } = require('../util');

router.use('/notifications', requireAuth);
router.use('/push-tokens', requireAuth);

/** Rejects platform admins (they have no user document in the salon). */
const own = (req) => check(!req.user.superadmin, 'Sem caixa de alertas neste salão.', 400);

/**
 * Latest alerts of the signed-in user (max 50) plus, for clients, salon announcements (broadcasts).
 * Returns { items, unread }.
 */
router.get('/notifications', async (req, res) => {
  if (req.user.superadmin) return res.json({ items: [], unread: 0 });
  const mine = rows(await col(req.tid, 'notifications').where('user_id', '==', req.user.id).get())
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50);
  let items = mine;
  if (req.user.role === 'client') {
    const since = req.user.created_at || '';
    const readAt = req.user.broadcasts_read_at || '';
    const bc = rows(await col(req.tid, 'broadcasts').where('created_at', '>=', since).get())
      .map((b) => ({ ...b, id: `b_${b.id}`, broadcast: true, read: b.created_at <= readAt }));
    items = [...mine, ...bc].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50);
  }
  res.json({ items, unread: items.filter((n) => !n.read).length });
});

/** Marks one alert ({ id }) or all of them ({ all: true }) as read. */
router.post('/notifications/read', async (req, res) => {
  own(req);
  const now = new Date().toISOString();
  if (req.body.all) {
    const unread = rows(await col(req.tid, 'notifications').where('user_id', '==', req.user.id).get()).filter((n) => !n.read);
    for (let i = 0; i < unread.length; i += 400) { // batches hold max 500 writes
      const batch = col(req.tid, 'notifications').firestore.batch();
      unread.slice(i, i + 400).forEach((n) => batch.update(col(req.tid, 'notifications').doc(n.id), { read: true }));
      await batch.commit();
    }
    if (req.user.role === 'client') await col(req.tid, 'users').doc(req.user.id).update({ broadcasts_read_at: now });
    return res.json({ ok: true });
  }
  const id = String(req.body.id || '');
  if (id.startsWith('b_')) return res.json({ ok: true }); // broadcasts are only cleared with "all"
  const ref = col(req.tid, 'notifications').doc(id);
  const n = await ref.get();
  check(n.exists && n.data().user_id === req.user.id, 'Alerta não encontrado.', 404);
  await ref.update({ read: true });
  res.json({ ok: true });
});

/** Registers this device for push messages ({ token, platform: web|android|ios }). */
router.post('/push-tokens', async (req, res) => {
  own(req);
  const token = String(req.body.token || '');
  check(token.length > 20 && token.length < 4096, 'Token inválido.');
  await addToken(req.tid, req.user.id, token);
  res.status(201).json({ ok: true });
});

/** Unregisters a device (logout, or notifications turned off on it). */
router.delete('/push-tokens', async (req, res) => {
  own(req);
  if (req.body?.token) await removeToken(req.tid, req.user.id, String(req.body.token));
  res.json({ ok: true });
});

/** Notification preferences: push (all push messages), promos (salon announcements), reminders. */
router.put('/notifications/prefs', async (req, res) => {
  own(req);
  const prefs = {};
  for (const k of ['push', 'promos', 'reminders']) if (req.body[k] !== undefined) prefs[k] = !!req.body[k];
  const merged = { ...(req.user.notify_prefs || {}), ...prefs };
  await col(req.tid, 'users').doc(req.user.id).update({ notify_prefs: merged });
  res.json(merged);
});

module.exports = router;
