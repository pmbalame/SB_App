// Authentication: phone/password are checked by the API, which then hands out a Firebase
// custom token. The client signs in to Firebase Auth with it and sends the resulting ID token
// ("Authorization: Bearer <idToken>") on every API call. Firebase refreshes it automatically.
const bcrypt = require('bcryptjs');
const { auth, col, db } = require('./firebase');
const { HttpError } = require('./util');

/** Roles inside a salon. "counter" is the shared walk-in booking account. */
const ROLES = ['admin', 'manager', 'counter', 'client'];
const STAFF_ROLES = ['admin', 'manager']; // see agenda, clients, dashboard
const BOOKING_ROLES = ['client', 'counter']; // the only roles allowed to create appointments

/** Firebase Auth uid for a salon user: "<tenant>__<userId>". */
const uidFor = (tid, userId) => `${tid}__${userId}`;

/** Hashes a password with bcrypt. */
const hash = (pw) => bcrypt.hashSync(pw, 10);

/** Compares a password with a stored bcrypt hash ("!" = account without password). */
const passwordOk = (pw, h) => !!h && h !== '!' && bcrypt.compareSync(pw || '', h);

/** Creates a Firebase custom token carrying the tenant and role as claims. */
function customToken(tid, user) {
  return auth.createCustomToken(uidFor(tid, user.id), { tid, role: user.role, member_id: user.id });
}

/** Custom token for a platform super admin. */
const platformToken = (admin) => auth.createCustomToken(`platform__${admin.id}`, { role: 'superadmin', member_id: admin.id });

/** Reads and verifies the bearer ID token; returns decoded claims or null. */
async function decode(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  try {
    return await auth.verifyIdToken(h.slice(7));
  } catch (e) {
    if (process.env.DEBUG_AUTH) console.error('verifyIdToken', e.message);
    throw new HttpError(401, 'Sessão expirada. Inicie sessão novamente.');
  }
}

/**
 * Middleware: requires a signed-in user of the current tenant (req.tid must be set first).
 * Loads the live user document so deactivation / role changes apply immediately.
 * Super admins may act on any tenant as an "admin" (support access).
 */
async function requireAuth(req, res, next) {
  try {
    const claims = await decode(req);
    if (!claims) throw new HttpError(401, 'Sessão em falta. Inicie sessão.');
    if (claims.role === 'superadmin') {
      req.user = { id: claims.member_id, role: 'admin', name: 'Suporte da plataforma', superadmin: true };
      return next();
    }
    if (claims.tid !== req.tid) throw new HttpError(403, 'Esta sessão pertence a outro salão.');
    const snap = await col(req.tid, 'users').doc(claims.member_id).get();
    const user = snap.exists ? { id: snap.id, ...snap.data() } : null;
    if (!user || !user.active) throw new HttpError(401, 'Conta inválida ou desativada.');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Middleware: only lets through users with one of the given roles. */
const requireRole = (...roles) => (req, res, next) =>
  next(roles.includes(req.user.role) ? undefined : new HttpError(403, 'Sem permissão.'));

/** Middleware: platform super admin only (no tenant needed). */
async function requireSuperAdmin(req, res, next) {
  try {
    const claims = await decode(req);
    if (claims?.role !== 'superadmin') throw new HttpError(403, 'Acesso reservado à administração da plataforma.');
    const snap = await db.collection('platform_admins').doc(claims.member_id).get();
    if (!snap.exists || snap.data().active === false) throw new HttpError(401, 'Conta inválida.');
    req.admin = { id: snap.id, ...snap.data() };
    next();
  } catch (e) {
    next(e);
  }
}

const isStaff = (u) => STAFF_ROLES.includes(u?.role);

/** Fields of a user that are safe to return to the client app. */
const publicUser = (u) => ({
  id: u.id, name: u.name, phone: u.phone, email: u.email || '', role: u.role,
  points: u.points || 0, birthdate: u.birthdate || '',
  notify_prefs: { push: true, promos: true, reminders: true, ...(u.notify_prefs || {}) },
});

module.exports = {
  ROLES, STAFF_ROLES, BOOKING_ROLES, uidFor, hash, passwordOk, customToken, platformToken,
  requireAuth, requireRole, requireSuperAdmin, isStaff, publicUser, decode,
};
