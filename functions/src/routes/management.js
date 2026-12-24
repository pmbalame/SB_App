// Salon management: clients (CRM), team accounts, live dashboard and reports.
const router = require('express').Router();
const { db, col, rows, withId } = require('../firebase');
const { requireAuth, requireRole, hash } = require('../auth');
const { createUser } = require('../provision');
const { checkLimit, hasFeature } = require('../tenant');
const { HttpError, check, normLogin, today, addDays, localNow } = require('../util');

router.use(requireAuth);

// ---------- Clients ----------

/**
 * Searches clients by name or phone (admin, manager and the counter, which needs it for walk-ins).
 * Loads the salon's clients and filters in memory: fine for a few thousand clients per salon.
 */
router.get('/clients', requireRole('admin', 'manager', 'counter'), async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  let list = rows(await col(req.tid, 'users').where('role', '==', 'client').get());
  if (q) list = list.filter((u) => u.name_lower?.includes(q) || (digits && u.phone.includes(digits)));
  list.sort((a, b) => a.name.localeCompare(b.name));
  const counter = req.user.role === 'counter';
  res.json(list.slice(0, 300).map((u) => (counter
    ? { id: u.id, name: u.name, phone: u.phone }
    : {
      id: u.id, name: u.name, phone: u.phone, email: u.email, points: u.points || 0, created_at: u.created_at, active: u.active,
      visits: u.visits || 0, total_spent: u.total_spent || 0, last_visit: u.last_visit || '',
    })));
});

/** Client card: profile, totals, favourite service, no-shows, average rating. */
router.get('/clients/:id', requireRole('admin', 'manager'), async (req, res) => {
  const c = withId(await col(req.tid, 'users').doc(req.params.id).get());
  check(c?.role === 'client', 'Cliente não encontrado.', 404);
  const appts = rows(await col(req.tid, 'appointments').where('client_id', '==', c.id).get());
  const done = appts.filter((a) => a.status === 'concluido');
  const rated = appts.filter((a) => a.rating);
  const freq = {};
  done.forEach((a) => { freq[a.service_name] = (freq[a.service_name] || 0) + 1; });
  const { password_hash, ...pub } = c;
  res.json({
    ...pub, has_account: password_hash !== '!',
    stats: {
      visits: done.length,
      total_spent: done.reduce((s, a) => s + (a.price || 0), 0),
      no_shows: appts.filter((a) => a.status === 'faltou').length,
      cancellations: appts.filter((a) => a.status === 'cancelado').length,
      avg_rating: rated.length ? Math.round((rated.reduce((s, a) => s + a.rating, 0) / rated.length) * 10) / 10 : null,
    },
    favorite_service: Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
  });
});

/** Creates a client without password (they can later register with the same phone and keep their history). */
router.post('/clients', requireRole('admin', 'manager', 'counter'), async (req, res) => {
  const b = req.body;
  check(normLogin(b.phone).length >= 8, 'Indique o nome e o telefone.');
  const u = await createUser(req.tid, {
    name: b.name, phone: b.phone, email: b.email, birthdate: b.birthdate,
    internal_notes: req.user.role === 'counter' ? '' : b.internal_notes, role: 'client',
  });
  await require('../integrations').fireWebhooks(req.tid, 'client.created', { id: u.id, name: u.name, phone: u.phone || '' }).catch(() => {});
  res.status(201).json({ id: u.id, name: u.name, phone: u.phone });
});

/** Edits a client's data (admin/manager). Changing the phone moves the login reservation. */
router.put('/clients/:id', requireRole('admin', 'manager'), async (req, res) => {
  const { tid } = req;
  const b = req.body;
  await db.runTransaction(async (tx) => {
    const ref = col(tid, 'users').doc(req.params.id);
    const c = withId(await tx.get(ref));
    check(c?.role === 'client', 'Cliente não encontrado.', 404);
    const phone = b.phone ? normLogin(b.phone) : c.phone;
    if (phone !== c.phone) {
      check(phone.length >= 8, 'Telefone inválido.');
      if ((await tx.get(col(tid, 'logins').doc(phone))).exists) throw new HttpError(409, 'Já existe outra conta com este telefone.');
      tx.delete(col(tid, 'logins').doc(c.phone));
      tx.set(col(tid, 'logins').doc(phone), { user_id: c.id });
    }
    const name = b.name?.trim() || c.name;
    tx.update(ref, {
      name, name_lower: name.toLowerCase(), phone, email: b.email ?? c.email, birthdate: b.birthdate ?? c.birthdate,
      internal_notes: b.internal_notes ?? c.internal_notes,
      points: b.points != null && req.user.role === 'admin' ? Math.max(0, Number(b.points)) : c.points,
      active: b.active != null ? !!b.active : c.active,
    });
  });
  res.json({ ok: true });
});

// ---------- Team (admin, manager and counter accounts) ----------

/** Lists the salon's team accounts. */
router.get('/staff', requireRole('admin'), async (req, res) => {
  const list = rows(await col(req.tid, 'users').where('role', 'in', ['admin', 'manager', 'counter']).get());
  res.json(list.map(({ password_hash, ...u }) => u).sort((a, b) => a.name.localeCompare(b.name))); // eslint-disable-line no-unused-vars
});

/** Active admin + manager accounts (the counter account doesn't count towards the plan limit). */
const staffCount = async (tid) => rows(await col(tid, 'users').where('role', 'in', ['admin', 'manager']).get()).filter((u) => u.active).length;

/** Creates a team account: role "admin" (owner, full access) or "manager" (runs the agenda). */
router.post('/staff', requireRole('admin'), async (req, res) => {
  const b = req.body;
  check(b.password?.length >= 6, 'Palavra-passe com pelo menos 6 caracteres.');
  checkLimit(req.tenant, 'staff', await staffCount(req.tid));
  const u = await createUser(req.tid, { name: b.name, phone: b.phone, email: b.email, password: b.password, role: b.role === 'admin' ? 'admin' : 'manager' });
  res.status(201).json({ id: u.id });
});

/** Edits a team account (name, role, password, active). The counter account keeps its role. */
router.put('/staff/:id', requireRole('admin'), async (req, res) => {
  const ref = col(req.tid, 'users').doc(req.params.id);
  const u = withId(await ref.get());
  check(u && ['admin', 'manager', 'counter'].includes(u.role), 'Utilizador não encontrado.', 404);
  const b = req.body;
  check(!(u.id === req.user.id && (b.active === false || (b.role && b.role !== 'admin'))), 'Não pode desativar nem despromover a sua própria conta.');
  check(!b.password || b.password.length >= 6, 'Palavra-passe com pelo menos 6 caracteres.');
  if (b.active && !u.active && u.role !== 'counter') checkLimit(req.tenant, 'staff', await staffCount(req.tid));
  const role = u.role === 'counter' ? 'counter' : b.role ? (b.role === 'admin' ? 'admin' : 'manager') : u.role;
  await ref.update({
    name: b.name || u.name, email: b.email ?? u.email, role,
    active: b.active != null ? !!b.active : u.active,
    ...(b.password ? { password_hash: hash(b.password) } : {}),
  });
  res.json({ ok: true });
});

// ---------- Dashboard ----------

/** Today's and this month's figures for the live dashboard (admin/manager). */
router.get('/dashboard', requireRole('admin', 'manager'), async (req, res) => {
  const tz = req.tenant.settings.timezone;
  const d = today(tz);
  const monthStart = `${d.slice(0, 7)}-01`;
  const month = rows(await col(req.tid, 'appointments').where('start_at', '>=', monthStart).get());
  const day = month.filter((a) => a.date === d);
  const sum = (l) => l.reduce((s, a) => s + (a.price || 0), 0);
  const is = (...st) => (a) => st.includes(a.status);
  const clients = rows(await col(req.tid, 'users').where('role', '==', 'client').get());
  const now = localNow(tz);
  res.json({
    date: d,
    day: {
      total: day.filter((a) => a.status !== 'cancelado').length,
      done: day.filter(is('concluido')).length,
      in_service: day.filter(is('em_atendimento')).length,
      waiting: day.filter(is('pendente', 'confirmado')).length,
      no_show: day.filter(is('faltou')).length,
      revenue: sum(day.filter(is('concluido'))),
      expected: sum(day.filter(is('pendente', 'confirmado', 'em_atendimento'))),
    },
    month: {
      revenue: sum(month.filter((a) => is('concluido')(a) && a.date <= d)),
      done: month.filter((a) => is('concluido')(a) && a.date <= d).length,
      new_clients: clients.filter((c) => (c.created_at || '') >= monthStart).length,
    },
    pending: rows(await col(req.tid, 'appointments').where('start_at', '>=', now).get()).filter((a) => a.status === 'pendente').length,
    birthdays: clients.filter((c) => c.active && (c.birthdate || '').slice(5, 10) === d.slice(5, 10)).map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
  });
});

// ---------- Reports ----------

/** Groups completed appointments by a key and sums count/revenue (+ average rating). */
function groupBy(list, keyFn, extra = () => ({})) {
  const m = new Map();
  for (const a of list) {
    const k = keyFn(a);
    const g = m.get(k) || { ...extra(a), n: 0, revenue: 0, rsum: 0, rn: 0 };
    g.n += 1; g.revenue += a.price || 0;
    if (a.rating) { g.rsum += a.rating; g.rn += 1; }
    m.set(k, g);
  }
  return [...m.values()].map(({ rsum, rn, ...g }) => ({ ...g, avg_rating: rn ? Math.round((rsum / rn) * 10) / 10 : null }))
    .sort((a, b) => b.revenue - a.revenue);
}

/** Admin reports for a date range: revenue by day/service/professional/payment, promotions, assessment results. */
router.get('/reports', requireRole('admin'), async (req, res) => {
  const tz = req.tenant.settings.timezone;
  const from = req.query.from || addDays(today(tz), -29);
  const to = addDays(req.query.to || today(tz), 1);
  const all = rows(await col(req.tid, 'appointments').where('start_at', '>=', from).where('start_at', '<', to).get());
  const done = all.filter((a) => a.status === 'concluido');
  const rated = done.filter((a) => a.rating);
  const questions = req.tenant.assessment.questions || [];
  const full = hasFeature(req.tenant, 'reports'); // basic plan: totals and daily revenue only
  res.json({ limited: !full,
    from, to: addDays(to, -1),
    totals: {
      done: done.length, revenue: done.reduce((s, a) => s + (a.price || 0), 0),
      discounts: done.reduce((s, a) => s + (a.discount || 0), 0),
      clients: new Set(done.map((a) => a.client_id)).size,
      avg_rating: rated.length ? Math.round((rated.reduce((s, a) => s + a.rating, 0) / rated.length) * 10) / 10 : null,
      walk_ins: all.filter((a) => a.channel === 'balcao').length, app_bookings: all.filter((a) => a.channel === 'app').length,
    },
    by_day: groupBy(done, (a) => a.date, (a) => ({ day: a.date })).sort((a, b) => a.day.localeCompare(b.day)),
    by_service: full && groupBy(done, (a) => a.service_id, (a) => ({ name: a.service_name })),
    by_professional: full && groupBy(done, (a) => a.professional_id, (a) => ({ name: a.professional_name, color: a.professional_color })),
    by_payment: full && groupBy(done, (a) => a.payment_method || 'Não indicado', (a) => ({ method: a.payment_method || 'Não indicado' })),
    by_promotion: full && groupBy(done.filter((a) => a.promotion_id), (a) => a.promotion_id, (a) => ({ name: a.promotion_name })),
    lost: { cancelled: all.filter((a) => a.status === 'cancelado').length, no_show: all.filter((a) => a.status === 'faltou').length },
    assessment: questions.filter((q) => q.type === 'stars').map((q) => {
      const v = rated.map((a) => a.answers?.[q.id]).filter((x) => typeof x === 'number');
      return { id: q.id, label: q.label, n: v.length, avg: v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null };
    }),
    reviews: full && rated.filter((a) => a.review).sort((a, b) => b.start_at.localeCompare(a.start_at)).slice(0, 20)
      .map((a) => ({ id: a.id, client_name: a.client_name, service_name: a.service_name, rating: a.rating, review: a.review, date: a.date })),
    ...(full ? {} : { by_service: [], by_professional: [], by_payment: [], by_promotion: [], reviews: [] }),
  });
});

module.exports = router;
