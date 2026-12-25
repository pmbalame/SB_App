// Tenant provisioning: creates a salon with its first admin, the shared walk-in "counter" user,
// and an optional starter catalog. Used by the super admin, self-signup and the bootstrap script.
const { db, col, FieldValue } = require('./firebase');
const { hash } = require('./auth');
const { HttpError, normLogin, slugify, addDays, today } = require('./util');
const { DEFAULT_SETTINGS, DEFAULT_ASSESSMENT, invalidateTenant } = require('./tenant');

const STARTER_SERVICES = [
  ['Corte e escova', 'Cabelo', 1000, 60], ['Escova', 'Cabelo', 600, 45], ['Coloração', 'Cabelo', 2500, 120],
  ['Hidratação profunda', 'Cabelo', 1200, 60], ['Tranças', 'Cabelo', 2000, 180],
  ['Manicure', 'Unhas', 500, 45], ['Pedicure', 'Unhas', 700, 60], ['Unhas de gel', 'Unhas', 1500, 90],
  ['Limpeza de pele', 'Rosto', 2000, 75], ['Design de sobrancelhas', 'Rosto', 400, 30],
  ['Extensão de pestanas', 'Rosto', 2500, 120], ['Maquilhagem', 'Rosto', 2000, 60],
  ['Massagem relaxante', 'Corpo', 2500, 60], ['Depilação a cera (pernas)', 'Corpo', 900, 45],
];

/**
 * Creates a user inside a tenant, reserving its login (phone or username) in
 * tenants/{tid}/logins/{login} so logins stay unique. Runs inside the given transaction.
 */
function createUserTx(tx, tid, { name, phone, email, password, role, birthdate, internal_notes }) {
  const login = normLogin(phone);
  if (!name?.trim() || login.length < 4) throw new HttpError(400, 'Indique o nome e um telefone válido.');
  const ref = col(tid, 'users').doc();
  tx.create(col(tid, 'logins').doc(login), { user_id: ref.id }); // fails if the login already exists
  const user = {
    name: name.trim(), name_lower: name.trim().toLowerCase(), phone: login, email: email || '',
    password_hash: password ? hash(password) : '!', role, birthdate: birthdate || '',
    internal_notes: internal_notes || '', points: 0, visits: 0, total_spent: 0, last_visit: '',
    active: true, created_at: new Date().toISOString(),
  };
  tx.set(ref, user);
  return { id: ref.id, ...user };
}

/** Same as createUserTx but in its own transaction; maps "login taken" to a 409. */
async function createUser(tid, data) {
  try {
    return await db.runTransaction(async (tx) => createUserTx(tx, tid, data));
  } catch (e) {
    if (e.code === 6 || /already exists/i.test(e.message)) throw new HttpError(409, 'Já existe uma conta com este telefone.');
    throw e;
  }
}

/**
 * Creates a new salon. `owner` = { name, phone, password, email } becomes its admin.
 * A shared "balcao" counter account (password = counterPassword) is created for walk-in bookings.
 */
async function createTenant({ slug, name, owner, plan = 'trial', status = 'active', currency, timezone,
  counterPassword, starterCatalog = true, trialDays = 30 }) {
  const tid = slugify(slug || name);
  if (tid.length < 2) throw new HttpError(400, 'Indique um identificador válido para o salão.');
  if (['www', 'api', 'admin', 'app', 'plataforma'].includes(tid)) throw new HttpError(400, 'Este identificador está reservado.');
  const ref = db.collection('tenants').doc(tid);
  const created = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new HttpError(409, 'Já existe um salão com este identificador.');
    tx.set(ref, {
      name, status, plan, created_at: new Date().toISOString(), owner_email: owner.email || '',
      trial_ends: plan === 'trial' ? addDays(today(timezone), trialDays) : '',
      paid_until: '', setup_paid: false, upgrade_request: null,
      custom_domain: '', domain_verified: false,
      settings: { ...DEFAULT_SETTINGS, salon_name: name, ...(currency && { currency }), ...(timezone && { timezone }) },
      branding: {}, // only the salon's own overrides; defaults come from the platform
      assessment: { ...DEFAULT_ASSESSMENT },
    });
    const admin = createUserTx(tx, tid, { ...owner, role: 'admin' });
    createUserTx(tx, tid, { name: 'Balcão (marcações presenciais)', phone: 'balcao', password: counterPassword || owner.password, role: 'counter' });
    return { tid, admin };
  });
  if (starterCatalog) await seedCatalog(tid);
  invalidateTenant(tid);
  return created;
}

/** Adds the starter services and one professional to an empty salon. */
async function seedCatalog(tid) {
  if (!(await col(tid, 'services').limit(1).get()).empty) return;
  const batch = db.batch();
  STARTER_SERVICES.forEach(([name, category, price, duration_min]) =>
    batch.set(col(tid, 'services').doc(), { name, category, description: '', price, duration_min, active: true }));
  batch.set(col(tid, 'professionals').doc(), { name: 'Profissional 1', specialty: '', color: '#8A5CF0', active: true });
  batch.set(col(tid, 'meta').doc('counters'), { created: FieldValue.serverTimestamp() }, { merge: true });
  await batch.commit();
}

module.exports = { createTenant, createUser, createUserTx, seedCatalog, STARTER_SERVICES };
