const router = require('express').Router();
const { db, getSettings } = require('../db');
const { requireAuth, requireRole, isStaff } = require('../auth');
const { verify } = require('../auth');
const { HttpError } = require('../util');
const { emitStaff } = require('../realtime');

// Quem é gestão vê também os itens inativos.
function viewerIsStaff(req) {
  try {
    const t = (req.headers.authorization || '').slice(7);
    return t && isStaff(verify(t));
  } catch {
    return false;
  }
}

// ---------- Serviços ----------
router.get('/services', (req, res) => {
  const all = viewerIsStaff(req) && req.query.all;
  res.json(db.prepare(`SELECT * FROM services ${all ? '' : 'WHERE active = 1'} ORDER BY category, name`).all());
});

function serviceFields(b) {
  if (!b.name?.trim()) throw new HttpError(400, 'Indique o nome do serviço.');
  return [b.name.trim(), b.category || null, b.description || null, Number(b.price) || 0,
    Number(b.duration_min) || 60, b.active === false || b.active === 0 ? 0 : 1];
}
router.post('/services', requireAuth, requireRole('admin'), (req, res) => {
  const info = db.prepare('INSERT INTO services (name, category, description, price, duration_min, active) VALUES (?,?,?,?,?,?)')
    .run(...serviceFields(req.body));
  emitStaff('catalog', {});
  res.status(201).json(db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid));
});
router.put('/services/:id', requireAuth, requireRole('admin'), (req, res) => {
  db.prepare('UPDATE services SET name=?, category=?, description=?, price=?, duration_min=?, active=? WHERE id=?')
    .run(...serviceFields(req.body), req.params.id);
  emitStaff('catalog', {});
  res.json(db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id));
});

// ---------- Profissionais ----------
router.get('/professionals', (req, res) => {
  const all = viewerIsStaff(req) && req.query.all;
  res.json(db.prepare(`SELECT * FROM professionals ${all ? '' : 'WHERE active = 1'} ORDER BY name`).all());
});
function proFields(b) {
  if (!b.name?.trim()) throw new HttpError(400, 'Indique o nome da profissional.');
  return [b.name.trim(), b.specialty || null, b.color || '#C9A54C', b.active === false || b.active === 0 ? 0 : 1];
}
router.post('/professionals', requireAuth, requireRole('admin'), (req, res) => {
  const info = db.prepare('INSERT INTO professionals (name, specialty, color, active) VALUES (?,?,?,?)').run(...proFields(req.body));
  emitStaff('catalog', {});
  res.status(201).json(db.prepare('SELECT * FROM professionals WHERE id = ?').get(info.lastInsertRowid));
});
router.put('/professionals/:id', requireAuth, requireRole('admin'), (req, res) => {
  db.prepare('UPDATE professionals SET name=?, specialty=?, color=?, active=? WHERE id=?').run(...proFields(req.body), req.params.id);
  emitStaff('catalog', {});
  res.json(db.prepare('SELECT * FROM professionals WHERE id = ?').get(req.params.id));
});

// ---------- Definições ----------
router.get('/settings', (req, res) => res.json(getSettings()));
router.put('/settings', requireAuth, requireRole('admin'), (req, res) => {
  const allowed = ['salon_name', 'currency', 'open_time', 'close_time', 'closed_weekdays', 'slot_minutes', 'points_per_currency'];
  const upd = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
  for (const k of allowed) {
    if (req.body[k] === undefined) continue;
    upd.run(k === 'closed_weekdays' ? JSON.stringify(req.body[k]) : String(req.body[k]), k);
  }
  emitStaff('catalog', {});
  res.json(getSettings());
});

module.exports = router;
