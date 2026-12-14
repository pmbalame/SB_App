const router = require('express').Router();
const { db, getSettings } = require('../db');
const { requireAuth, isStaff } = require('../auth');
const { emitAppointment } = require('../realtime');
const {
  HttpError, addMinutes, toMinutes, fromMinutes, weekday, isDate, isDateTime, localNow, normPhone,
} = require('../util');

const ACTIVE = "status NOT IN ('cancelado','faltou')";
const STATUSES = ['pendente', 'confirmado', 'em_atendimento', 'concluido', 'cancelado', 'faltou'];

const SELECT_FULL = `
  SELECT a.*, s.name AS service_name, s.category AS service_category, s.duration_min,
         p.name AS professional_name, p.color AS professional_color,
         u.name AS client_name, u.phone AS client_phone
  FROM appointments a
  JOIN services s ON s.id = a.service_id
  JOIN users u ON u.id = a.client_id
  LEFT JOIN professionals p ON p.id = a.professional_id`;

const getFull = (id) => db.prepare(`${SELECT_FULL} WHERE a.id = ?`).get(id);

function hasConflict(professionalId, start, end, ignoreId = 0) {
  return !!db.prepare(
    `SELECT 1 FROM appointments WHERE professional_id = ? AND ${ACTIVE} AND id != ?
     AND start_at < ? AND end_at > ? LIMIT 1`,
  ).get(professionalId, ignoreId, end, start);
}

function checkOpeningHours(start, end) {
  const st = getSettings();
  const date = start.slice(0, 10);
  if (st.closed_weekdays.includes(weekday(date))) throw new HttpError(400, 'O salão está encerrado neste dia.');
  if (start.slice(11) < st.open_time || end.slice(0, 10) !== date || end.slice(11) > st.close_time)
    throw new HttpError(400, `Fora do horário de funcionamento (${st.open_time}–${st.close_time}).`);
}

/** Horários livres para um serviço num dia (opcionalmente para uma profissional). */
function availability(date, serviceId, professionalId) {
  const st = getSettings();
  const service = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(serviceId);
  if (!service) throw new HttpError(404, 'Serviço não encontrado.');
  if (st.closed_weekdays.includes(weekday(date))) return [];
  const pros = professionalId
    ? db.prepare('SELECT id, name FROM professionals WHERE id = ? AND active = 1').all(professionalId)
    : db.prepare('SELECT id, name FROM professionals WHERE active = 1').all();
  const now = localNow();
  const slots = [];
  for (let m = toMinutes(st.open_time); m + service.duration_min <= toMinutes(st.close_time); m += st.slot_minutes) {
    const start = `${date}T${fromMinutes(m)}`;
    if (start <= now) continue;
    const end = addMinutes(start, service.duration_min);
    const free = pros.filter((p) => !hasConflict(p.id, start, end));
    if (free.length) slots.push({ time: fromMinutes(m), professionals: free.map((p) => p.id) });
  }
  return slots;
}

router.get('/availability', requireAuth, (req, res) => {
  const { date, service_id, professional_id } = req.query;
  if (!isDate(date)) throw new HttpError(400, 'Data inválida.');
  res.json(availability(date, Number(service_id), professional_id ? Number(professional_id) : null));
});

// Lista: cliente vê só as suas; gestão filtra por intervalo/estado/cliente/profissional.
router.get('/appointments', requireAuth, (req, res) => {
  const where = [];
  const params = [];
  if (!isStaff(req.user)) {
    where.push('a.client_id = ?');
    params.push(req.user.id);
  } else if (req.query.client_id) {
    where.push('a.client_id = ?');
    params.push(req.query.client_id);
  }
  if (req.query.from) { where.push('a.start_at >= ?'); params.push(req.query.from); }
  if (req.query.to) { where.push('a.start_at < ?'); params.push(req.query.to); }
  if (req.query.status) {
    const st = String(req.query.status).split(',').filter((s) => STATUSES.includes(s));
    if (st.length) { where.push(`a.status IN (${st.map(() => '?').join(',')})`); params.push(...st); }
  }
  if (req.query.professional_id) { where.push('a.professional_id = ?'); params.push(req.query.professional_id); }
  const order = req.query.order === 'desc' ? 'DESC' : 'ASC';
  const limit = Math.min(Number(req.query.limit) || 500, 2000);
  res.json(db.prepare(`${SELECT_FULL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY a.start_at ${order} LIMIT ${limit}`).all(...params));
});

router.post('/appointments', requireAuth, (req, res) => {
  const staff = isStaff(req.user);
  const b = req.body;
  if (!isDateTime(b.start_at)) throw new HttpError(400, 'Indique a data e a hora.');
  const service = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(b.service_id);
  if (!service) throw new HttpError(400, 'Escolha um serviço válido.');

  // Cliente da marcação
  let clientId = req.user.id;
  if (staff) {
    if (b.client_id) clientId = Number(b.client_id);
    else if (b.new_client?.name && b.new_client?.phone) {
      const phone = normPhone(b.new_client.phone);
      const ex = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
      clientId = ex ? ex.id : db.prepare("INSERT INTO users (name, phone, password_hash, role) VALUES (?, ?, '!', 'client')")
        .run(b.new_client.name.trim(), phone).lastInsertRowid;
    } else throw new HttpError(400, 'Escolha o cliente.');
  }

  const start = b.start_at;
  const end = addMinutes(start, service.duration_min);
  if (!staff) {
    if (start <= localNow()) throw new HttpError(400, 'Escolha uma hora futura.');
    checkOpeningHours(start, end);
  }

  let proId = b.professional_id ? Number(b.professional_id) : null;
  if (proId) {
    if (hasConflict(proId, start, end)) throw new HttpError(409, 'Esta profissional já tem uma marcação nesse horário.');
  } else {
    const free = db.prepare('SELECT id FROM professionals WHERE active = 1 ORDER BY id').all()
      .find((p) => !hasConflict(p.id, start, end));
    if (!free) throw new HttpError(409, 'Não há profissionais disponíveis nesse horário.');
    proId = free.id;
  }

  const info = db.prepare(`INSERT INTO appointments
    (client_id, professional_id, service_id, start_at, end_at, status, price, client_notes, internal_notes, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    clientId, proId, service.id, start, end,
    staff ? (b.status && STATUSES.includes(b.status) ? b.status : 'confirmado') : 'pendente',
    staff && b.price != null ? Number(b.price) : service.price,
    b.client_notes || null, staff ? b.internal_notes || null : null, req.user.id,
  );
  const appt = getFull(info.lastInsertRowid);
  emitAppointment('created', appt);
  res.status(201).json(appt);
});

function pointsFor(price) {
  return Math.floor(price * getSettings().points_per_currency);
}

router.patch('/appointments/:id', requireAuth, (req, res) => {
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(req.params.id);
  if (!appt) throw new HttpError(404, 'Marcação não encontrada.');
  const staff = isStaff(req.user);
  const b = req.body;

  if (!staff) {
    if (appt.client_id !== req.user.id) throw new HttpError(404, 'Marcação não encontrada.');
    if (b.status !== 'cancelado' || !['pendente', 'confirmado'].includes(appt.status))
      throw new HttpError(400, 'Só pode cancelar marcações pendentes ou confirmadas.');
    if (appt.start_at <= localNow()) throw new HttpError(400, 'Esta marcação já começou.');
    db.prepare("UPDATE appointments SET status = 'cancelado', updated_at = datetime('now') WHERE id = ?").run(appt.id);
  } else {
    const next = { ...appt };
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) throw new HttpError(400, 'Estado inválido.');
      next.status = b.status;
    }
    for (const k of ['price', 'payment_method', 'internal_notes', 'client_notes']) if (b[k] !== undefined) next[k] = b[k];
    if (b.professional_id !== undefined) next.professional_id = b.professional_id ? Number(b.professional_id) : null;
    if (b.service_id !== undefined || b.start_at !== undefined) {
      const svc = db.prepare('SELECT * FROM services WHERE id = ?').get(b.service_id ?? appt.service_id);
      if (!svc) throw new HttpError(400, 'Serviço inválido.');
      if (b.start_at !== undefined && !isDateTime(b.start_at)) throw new HttpError(400, 'Data inválida.');
      next.service_id = svc.id;
      next.start_at = b.start_at ?? appt.start_at;
      next.end_at = addMinutes(next.start_at, svc.duration_min);
    }
    const reschedule = next.start_at !== appt.start_at || next.end_at !== appt.end_at || next.professional_id !== appt.professional_id;
    if (reschedule && next.professional_id && !['cancelado', 'faltou'].includes(next.status)
      && hasConflict(next.professional_id, next.start_at, next.end_at, appt.id))
      throw new HttpError(409, 'Conflito de horário com outra marcação desta profissional.');

    const tx = db.transaction(() => {
      db.prepare(`UPDATE appointments SET status=?, price=?, payment_method=?, internal_notes=?, client_notes=?,
        professional_id=?, service_id=?, start_at=?, end_at=?, updated_at=datetime('now') WHERE id=?`)
        .run(next.status, Number(next.price) || 0, next.payment_method || null, next.internal_notes || null,
          next.client_notes || null, next.professional_id, next.service_id, next.start_at, next.end_at, appt.id);
      // Pontos de fidelização: atribuídos ao concluir, retirados se a conclusão for anulada.
      const was = appt.status === 'concluido' ? pointsFor(appt.price) : 0;
      const now = next.status === 'concluido' ? pointsFor(Number(next.price) || 0) : 0;
      if (now !== was) db.prepare('UPDATE users SET points = MAX(0, points + ?) WHERE id = ?').run(now - was, appt.client_id);
    });
    tx();
  }
  const full = getFull(appt.id);
  emitAppointment('updated', full);
  res.json(full);
});

router.post('/appointments/:id/rate', requireAuth, (req, res) => {
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ? AND client_id = ?').get(req.params.id, req.user.id);
  if (!appt) throw new HttpError(404, 'Marcação não encontrada.');
  if (appt.status !== 'concluido') throw new HttpError(400, 'Só pode avaliar serviços concluídos.');
  const rating = Math.round(Number(req.body.rating));
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Avaliação entre 1 e 5 estrelas.');
  db.prepare('UPDATE appointments SET rating = ?, review = ? WHERE id = ?').run(rating, req.body.review || null, appt.id);
  const full = getFull(appt.id);
  emitAppointment('rated', full);
  res.json(full);
});

module.exports = router;
