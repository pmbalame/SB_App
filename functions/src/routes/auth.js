// Salon user accounts: register (clients), login (any role), profile.
// Every success returns a Firebase custom token that the client exchanges with signInWithCustomToken.
const router = require('express').Router();
const { col } = require('../firebase');
const { requireAuth, customToken, passwordOk, hash, publicUser } = require('../auth');
const { createUser } = require('../provision');
const { normLogin, HttpError, check } = require('../util');

/** Finds a user of the current salon by phone/username. */
async function findByLogin(tid, login) {
  const l = await col(tid, 'logins').doc(normLogin(login) || '-').get();
  if (!l.exists) return null;
  const u = await col(tid, 'users').doc(l.data().user_id).get();
  return u.exists ? { id: u.id, ...u.data() } : null;
}

/**
 * Client self-registration. If the counter already created this phone (walk-in client without
 * password), the account is "activated" and keeps its whole history.
 */
router.post('/register', async (req, res) => {
  const { name, email, password, birthdate, phone } = req.body;
  check(password?.length >= 6, 'A palavra-passe deve ter pelo menos 6 caracteres.');
  check(/^\+?\d{8,15}$/.test(normLogin(phone)), 'Indique um número de telefone válido.');
  const existing = await findByLogin(req.tid, phone);
  let user;
  if (existing) {
    if (existing.password_hash !== '!' || existing.role !== 'client')
      throw new HttpError(409, 'Já existe uma conta com este número. Inicie sessão.');
    const upd = {
      name: name?.trim() || existing.name, name_lower: (name?.trim() || existing.name).toLowerCase(),
      email: email || existing.email, birthdate: birthdate || existing.birthdate, password_hash: hash(password),
    };
    await col(req.tid, 'users').doc(existing.id).update(upd);
    user = { ...existing, ...upd };
  } else {
    user = await createUser(req.tid, { name, phone, email, password, birthdate, role: 'client' });
    await require('../integrations').fireWebhooks(req.tid, 'client.created', { id: user.id, name: user.name, phone: user.phone || '' }).catch(() => {});
  }
  res.status(201).json({ token: await customToken(req.tid, user), user: publicUser(user) });
});

/** Login with phone (or "balcao" for the counter) + password. */
router.post('/login', async (req, res) => {
  const user = await findByLogin(req.tid, req.body.phone);
  if (!user || !passwordOk(req.body.password, user.password_hash)) throw new HttpError(401, 'Telefone ou palavra-passe incorretos.');
  if (!user.active) throw new HttpError(403, 'Conta desativada. Contacte o salão.');
  res.json({ token: await customToken(req.tid, user), user: publicUser(user) });
});

/** Current user's profile. */
router.get('/me', requireAuth, (req, res) => res.json(req.user.superadmin ? req.user : publicUser(req.user)));

/** Updates own profile; changing the password requires the current one. */
router.put('/me', requireAuth, async (req, res) => {
  const u = req.user;
  check(!u.superadmin, 'Conta de suporte: edite na plataforma.');
  const { name, email, birthdate, current_password, new_password } = req.body;
  const upd = { name: name?.trim() || u.name, email: email ?? u.email, birthdate: birthdate ?? u.birthdate };
  upd.name_lower = upd.name.toLowerCase();
  if (new_password) {
    check(passwordOk(current_password, u.password_hash), 'A palavra-passe atual está incorreta.');
    check(new_password.length >= 6, 'A nova palavra-passe deve ter pelo menos 6 caracteres.');
    upd.password_hash = hash(new_password);
  }
  await col(req.tid, 'users').doc(u.id).update(upd);
  res.json(publicUser({ ...u, ...upd }));
});

module.exports = router;
module.exports.findByLogin = findByLogin;
