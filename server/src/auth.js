const jwt = require('jsonwebtoken');
const { db } = require('./db');

const SECRET = process.env.JWT_SECRET || 'mude-este-segredo-em-producao';

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '30d' });
}

function verify(token) {
  return jwt.verify(token, SECRET);
}

function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sessão em falta. Inicie sessão.' });
  try {
    const payload = verify(token);
    const user = db
      .prepare('SELECT id, name, phone, email, role, points, active FROM users WHERE id = ?')
      .get(payload.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Conta inválida ou desativada.' });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada. Inicie sessão novamente.' });
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Sem permissão.' });

const isStaff = (u) => u.role === 'admin' || u.role === 'staff';

module.exports = { sign, verify, requireAuth, requireRole, isStaff };
