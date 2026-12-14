const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { sign, requireAuth } = require('../auth');
const { normPhone, HttpError } = require('../util');

const publicUser = (u) => ({
  id: u.id, name: u.name, phone: u.phone, email: u.email,
  role: u.role, points: u.points, birthdate: u.birthdate,
});

router.post('/register', (req, res) => {
  const { name, email, password, birthdate } = req.body;
  const phone = normPhone(req.body.phone);
  if (!name?.trim() || phone.length < 8) throw new HttpError(400, 'Indique o nome e um número de telefone válido.');
  if (!password || password.length < 6) throw new HttpError(400, 'A palavra-passe deve ter pelo menos 6 caracteres.');

  const existing = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  let user;
  if (existing) {
    // Cliente criado pela receção (sem palavra-passe definida) pode ativar a conta.
    if (existing.password_hash !== '!') throw new HttpError(409, 'Já existe uma conta com este número. Inicie sessão.');
    db.prepare('UPDATE users SET name = ?, email = ?, birthdate = ?, password_hash = ? WHERE id = ?')
      .run(name.trim(), email || existing.email, birthdate || existing.birthdate, bcrypt.hashSync(password, 10), existing.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
  } else {
    const info = db
      .prepare('INSERT INTO users (name, phone, email, birthdate, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name.trim(), phone, email || null, birthdate || null, bcrypt.hashSync(password, 10), 'client');
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  }
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const phone = normPhone(req.body.phone);
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (!user || user.password_hash === '!' || !bcrypt.compareSync(req.body.password || '', user.password_hash))
    throw new HttpError(401, 'Telefone ou palavra-passe incorretos.');
  if (!user.active) throw new HttpError(403, 'Conta desativada. Contacte o salão.');
  res.json({ token: sign(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)));
});

router.put('/me', requireAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const { name, email, birthdate, current_password, new_password } = req.body;
  let hash = u.password_hash;
  if (new_password) {
    if (!bcrypt.compareSync(current_password || '', u.password_hash))
      throw new HttpError(400, 'A palavra-passe atual está incorreta.');
    if (new_password.length < 6) throw new HttpError(400, 'A nova palavra-passe deve ter pelo menos 6 caracteres.');
    hash = bcrypt.hashSync(new_password, 10);
  }
  db.prepare('UPDATE users SET name = ?, email = ?, birthdate = ?, password_hash = ? WHERE id = ?')
    .run(name?.trim() || u.name, email ?? u.email, birthdate ?? u.birthdate, hash, u.id);
  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)));
});

module.exports = router;
