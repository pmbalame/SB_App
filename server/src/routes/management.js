const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { HttpError, normPhone, today, addDays, localNow } = require('../util');

router.use(requireAuth, requireRole('admin', 'staff'));

// ---------- Clientes ----------
router.get('/clients', (req, res) => {
  const q = `%${(req.query.q || '').trim()}%`;
  res.json(db.prepare(`
    SELECT u.id, u.name, u.phone, u.email, u.points, u.created_at, u.active,
      (SELECT COUNT(*) FROM appointments a WHERE a.client_id = u.id AND a.status = 'concluido') AS visits,
      (SELECT COALESCE(SUM(price),0) FROM appointments a WHERE a.client_id = u.id AND a.status = 'concluido') AS total_spent,
      (SELECT MAX(start_at) FROM appointments a WHERE a.client_id = u.id AND a.status = 'concluido') AS last_visit
    FROM users u WHERE u.role = 'client' AND (u.name LIKE ? OR u.phone LIKE ?)
    ORDER BY u.name LIMIT 300`).all(q, q));
});

router.get('/clients/:id', (req, res) => {
  const c = db.prepare(`SELECT id, name, phone, email, birthdate, internal_notes, points, created_at, active,
    password_hash != '!' AS has_account FROM users WHERE id = ? AND role = 'client'`).get(req.params.id);
  if (!c) throw new HttpError(404, 'Cliente não encontrado.');
  const stats = db.prepare(`SELECT
      COUNT(*) FILTER (WHERE status = 'concluido') AS visits,
      COALESCE(SUM(price) FILTER (WHERE status = 'concluido'), 0) AS total_spent,
      COUNT(*) FILTER (WHERE status = 'faltou') AS no_shows,
      COUNT(*) FILTER (WHERE status = 'cancelado') AS cancellations,
      ROUND(AVG(rating), 1) AS avg_rating
    FROM appointments WHERE client_id = ?`).get(c.id);
  const favorite = db.prepare(`SELECT s.name, COUNT(*) n FROM appointments a JOIN services s ON s.id = a.service_id
    WHERE a.client_id = ? AND a.status = 'concluido' GROUP BY s.id ORDER BY n DESC LIMIT 1`).get(c.id);
  res.json({ ...c, stats, favorite_service: favorite?.name || null });
});

router.post('/clients', (req, res) => {
  const phone = normPhone(req.body.phone);
  if (!req.body.name?.trim() || phone.length < 8) throw new HttpError(400, 'Indique o nome e o telefone.');
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'Já existe um cliente com este telefone.');
  const info = db.prepare("INSERT INTO users (name, phone, email, birthdate, internal_notes, password_hash, role) VALUES (?,?,?,?,?,'!','client')")
    .run(req.body.name.trim(), phone, req.body.email || null, req.body.birthdate || null, req.body.internal_notes || null);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.put('/clients/:id', (req, res) => {
  const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'client'").get(req.params.id);
  if (!c) throw new HttpError(404, 'Cliente não encontrado.');
  const b = req.body;
  const phone = b.phone ? normPhone(b.phone) : c.phone;
  if (phone !== c.phone && db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone))
    throw new HttpError(409, 'Já existe outra conta com este telefone.');
  db.prepare('UPDATE users SET name=?, phone=?, email=?, birthdate=?, internal_notes=?, points=?, active=? WHERE id=?')
    .run(b.name ?? c.name, phone, b.email ?? c.email, b.birthdate ?? c.birthdate, b.internal_notes ?? c.internal_notes,
      b.points != null ? Number(b.points) : c.points, b.active != null ? (b.active ? 1 : 0) : c.active, c.id);
  res.json({ ok: true });
});

// ---------- Equipa (contas de acesso à gestão) ----------
router.get('/staff', requireRole('admin'), (req, res) => {
  res.json(db.prepare("SELECT id, name, phone, email, role, active FROM users WHERE role IN ('admin','staff') ORDER BY name").all());
});
router.post('/staff', requireRole('admin'), (req, res) => {
  const phone = normPhone(req.body.phone);
  const role = req.body.role === 'admin' ? 'admin' : 'staff';
  if (!req.body.name?.trim() || phone.length < 8) throw new HttpError(400, 'Indique o nome e o telefone.');
  if (!req.body.password || req.body.password.length < 6) throw new HttpError(400, 'Palavra-passe com pelo menos 6 caracteres.');
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'Este telefone já está registado.');
  const info = db.prepare('INSERT INTO users (name, phone, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run(req.body.name.trim(), phone, req.body.email || null, bcrypt.hashSync(req.body.password, 10), role);
  res.status(201).json({ id: info.lastInsertRowid });
});
router.put('/staff/:id', requireRole('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id = ? AND role IN ('admin','staff')").get(req.params.id);
  if (!u) throw new HttpError(404, 'Utilizador não encontrado.');
  if (u.id === req.user.id && (req.body.active === false || req.body.role === 'staff'))
    throw new HttpError(400, 'Não pode desativar nem despromover a sua própria conta.');
  const hash = req.body.password ? bcrypt.hashSync(req.body.password, 10) : u.password_hash;
  db.prepare('UPDATE users SET name=?, email=?, role=?, active=?, password_hash=? WHERE id=?').run(
    req.body.name ?? u.name, req.body.email ?? u.email,
    req.body.role ? (req.body.role === 'admin' ? 'admin' : 'staff') : u.role,
    req.body.active != null ? (req.body.active ? 1 : 0) : u.active, hash, u.id);
  res.json({ ok: true });
});

// ---------- Painel em tempo real ----------
router.get('/dashboard', (req, res) => {
  const d = today();
  const tomorrow = addDays(d, 1);
  const monthStart = `${d.slice(0, 7)}-01`;
  const day = db.prepare(`SELECT
      COUNT(*) FILTER (WHERE status NOT IN ('cancelado')) AS total,
      COUNT(*) FILTER (WHERE status = 'concluido') AS done,
      COUNT(*) FILTER (WHERE status = 'em_atendimento') AS in_service,
      COUNT(*) FILTER (WHERE status IN ('pendente','confirmado')) AS waiting,
      COUNT(*) FILTER (WHERE status = 'faltou') AS no_show,
      COALESCE(SUM(price) FILTER (WHERE status = 'concluido'), 0) AS revenue,
      COALESCE(SUM(price) FILTER (WHERE status IN ('pendente','confirmado','em_atendimento')), 0) AS expected
    FROM appointments WHERE start_at >= ? AND start_at < ?`).get(d, tomorrow);
  const month = db.prepare(`SELECT COALESCE(SUM(price),0) AS revenue, COUNT(*) AS done
    FROM appointments WHERE status = 'concluido' AND start_at >= ? AND start_at < ?`).get(monthStart, tomorrow);
  const pending = db.prepare("SELECT COUNT(*) n FROM appointments WHERE status = 'pendente' AND start_at >= ?").get(localNow()).n;
  const newClients = db.prepare("SELECT COUNT(*) n FROM users WHERE role='client' AND created_at >= ?").get(monthStart).n;
  const birthdays = db.prepare(`SELECT id, name, phone FROM users WHERE role='client' AND active = 1
    AND substr(birthdate, 6, 5) = ?`).all(d.slice(5, 10));
  res.json({ date: d, day, month: { ...month, new_clients: newClients }, pending, birthdays });
});

// ---------- Relatórios ----------
router.get('/reports', requireRole('admin'), (req, res) => {
  const from = req.query.from || addDays(today(), -29);
  const to = addDays(req.query.to || today(), 1);
  const base = "FROM appointments a WHERE a.status = 'concluido' AND a.start_at >= ? AND a.start_at < ?";
  res.json({
    from, to: addDays(to, -1),
    totals: db.prepare(`SELECT COUNT(*) AS done, COALESCE(SUM(price),0) AS revenue,
      COUNT(DISTINCT client_id) AS clients, ROUND(AVG(rating),1) AS avg_rating ${base}`).get(from, to),
    by_day: db.prepare(`SELECT substr(start_at,1,10) AS day, COUNT(*) AS n, SUM(price) AS revenue ${base}
      GROUP BY day ORDER BY day`).all(from, to),
    by_service: db.prepare(`SELECT s.name, COUNT(*) AS n, SUM(a.price) AS revenue ${base.replace('FROM appointments a', 'FROM appointments a JOIN services s ON s.id = a.service_id')}
      GROUP BY s.id ORDER BY revenue DESC`).all(from, to),
    by_professional: db.prepare(`SELECT p.name, p.color, COUNT(*) AS n, SUM(a.price) AS revenue, ROUND(AVG(a.rating),1) AS avg_rating
      ${base.replace('FROM appointments a', 'FROM appointments a JOIN professionals p ON p.id = a.professional_id')}
      GROUP BY p.id ORDER BY revenue DESC`).all(from, to),
    by_payment: db.prepare(`SELECT COALESCE(payment_method,'Não indicado') AS method, COUNT(*) AS n, SUM(price) AS revenue ${base}
      GROUP BY method ORDER BY revenue DESC`).all(from, to),
    lost: db.prepare(`SELECT COUNT(*) FILTER (WHERE status='cancelado') AS cancelled, COUNT(*) FILTER (WHERE status='faltou') AS no_show
      FROM appointments WHERE start_at >= ? AND start_at < ?`).get(from, to),
  });
});

module.exports = router;
