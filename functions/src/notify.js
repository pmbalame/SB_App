// Notifications and alerts: every alert is stored in the user's inbox (tenants/{tid}/notifications)
// and, when the user has registered devices, also sent as a push message through Firebase Cloud
// Messaging (web, Android and iOS). Failures never break the API call that triggered them.
const { getMessaging } = require('firebase-admin/messaging');
const { db, col, rows, FieldValue } = require('./firebase');
const { pulse } = require('./realtime');

/** Push is skipped on demo/emulator projects (there is no FCM there); tests read `sent` instead. */
const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
const PUSH_ENABLED = !!project && !project.startsWith('demo-') && !process.env.FUNCTIONS_EMULATOR;
const sent = []; // last push messages (tests / debugging)
const MAX_TOKENS = 10; // devices remembered per user

/** FCM error codes that mean the device token is dead and should be forgotten. */
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];

/**
 * Sends one push message to many device tokens (any platform) and removes dead tokens from the user.
 * msg: { title, body, link, data }
 */
async function pushTo(tid, userId, tokens, msg) {
  if (!tokens?.length) return;
  sent.push({ tid, userId, tokens: tokens.length, ...msg });
  if (sent.length > 100) sent.shift();
  if (!PUSH_ENABLED) return;
  try {
    const data = { link: msg.link || '/', tenant: tid, type: msg.type || '', ...(msg.data || {}) };
    const r = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: msg.title, body: msg.body },
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
      android: { priority: 'high', notification: { sound: 'default', channelId: 'alerts' } },
      apns: { payload: { aps: { sound: 'default', badge: msg.badge ?? 1 } } },
      webpush: { notification: { icon: '/logo-192.png', badge: '/favicon.png', tag: msg.type || 'alert' } },
    });
    const dead = r.responses.map((x, i) => (!x.success && DEAD.includes(x.error?.code) ? tokens[i] : null)).filter(Boolean);
    if (dead.length && userId) await col(tid, 'users').doc(userId).update({ push_tokens: FieldValue.arrayRemove(...dead) });
  } catch (e) {
    console.warn('push failed', e.message);
  }
}

/**
 * Alerts one user: inbox entry + push to their devices + realtime refresh of their bell.
 * n: { title, body, type, link, data, push (default true) }
 */
async function notifyUser(tid, userId, n) {
  if (!tid || !userId) return;
  try {
    const uref = col(tid, 'users').doc(userId);
    const [u] = await Promise.all([
      uref.get(),
      col(tid, 'notifications').add({
        user_id: userId, title: n.title, body: n.body || '', type: n.type || 'info', link: n.link || '',
        data: n.data || {}, read: false, created_at: new Date().toISOString(),
      }),
    ]);
    if (!u.exists || u.data().active === false) return;
    const prefs = u.data().notify_prefs || {};
    await pulse(tid, `u_${userId}`, 'notification', { title: n.title });
    if (n.push !== false && prefs.push !== false) await pushTo(tid, userId, u.data().push_tokens || [], n);
  } catch (e) {
    console.warn('notifyUser failed', e.message);
  }
}

/** Alerts every active staff account with one of the roles (default: admin + manager). */
async function notifyStaff(tid, n, roles = ['admin', 'manager']) {
  try {
    const staff = rows(await col(tid, 'users').where('role', 'in', roles).get()).filter((u) => u.active !== false);
    await Promise.all(staff.map((u) => notifyUser(tid, u.id, n)));
  } catch (e) {
    console.warn('notifyStaff failed', e.message);
  }
}

/**
 * Sends a salon-wide announcement (e.g. a new promotion) to all clients: one inbox document
 * (tenants/{tid}/broadcasts, merged into every client's inbox) and a push to every client device.
 */
async function broadcastClients(tid, n) {
  const ref = await col(tid, 'broadcasts').add({
    title: n.title, body: n.body || '', type: n.type || 'promo', link: n.link || '', created_at: new Date().toISOString(),
  });
  const clients = rows(await col(tid, 'users').where('role', '==', 'client').get())
    .filter((u) => u.active !== false && u.push_tokens?.length && u.notify_prefs?.promos !== false);
  // FCM accepts up to 500 tokens per call; group by user so dead tokens can be removed.
  await Promise.all(clients.map((u) => pushTo(tid, u.id, u.push_tokens, n)));
  await pulse(tid, 'public', 'notification', { title: n.title });
  return { id: ref.id, devices: clients.reduce((s, u) => s + u.push_tokens.length, 0), clients: clients.length };
}

/** Remembers a device token for a user (keeps the newest MAX_TOKENS). */
async function addToken(tid, userId, token) {
  const ref = col(tid, 'users').doc(userId);
  await db.runTransaction(async (tx) => {
    const u = (await tx.get(ref)).data() || {};
    const list = [...(u.push_tokens || []).filter((t) => t !== token), token].slice(-MAX_TOKENS);
    tx.update(ref, { push_tokens: list });
  });
}

/** Forgets a device token (logout or notifications turned off on that device). */
const removeToken = (tid, userId, token) => col(tid, 'users').doc(userId).update({ push_tokens: FieldValue.arrayRemove(token) });

module.exports = { notifyUser, notifyStaff, broadcastClients, addToken, removeToken, pushTo, sent, PUSH_ENABLED };
