// Appointments: availability, booking, staff workflow, cancellation and post-service assessment.
// Who may book: clients (for themselves) and the shared "counter" account (walk-in clients).
// Admins and managers run the agenda (confirm, reschedule, complete) but do not create bookings.
const router = require('express').Router();
const { db, col, rows, withId, FieldValue } = require('../firebase');
const { requireAuth, requireRole, isStaff, BOOKING_ROLES } = require('../auth');
const { createUserTx } = require('../provision');
const { activePromotions, quote } = require('../pricing');
const { emitAppointment } = require('../realtime');
const alerts = require('../alerts');
const { reserveCredit, afterCreditUsed } = require('../billing');
const {
  HttpError, check, addMinutes, toMinutes, fromMinutes, weekday, isDate, isDateTime, localNow, normLogin, round2,
} = require('../util');

const STATUSES = ['pendente', 'confirmado', 'em_atendimento', 'concluido', 'cancelado', 'faltou'];
const INACTIVE = ['cancelado', 'faltou']; // these no longer block the professional's time
const GIFT = 'Vale-oferta';

/** True when two appointments of the same professional overlap in time. */
const overlaps = (a, start, end) => !INACTIVE.includes(a.status) && a.start_at < end && a.end_at > start;

/** Loads all appointments of one day (optionally inside a transaction). */
function dayQuery(tid, date) {
  return col(tid, 'appointments').where('date', '==', date);
}

/** Throws if [start, end) is outside opening hours or on a closed weekday. */
function checkOpeningHours(settings, start, end) {
  const date = start.slice(0, 10);
  check(!settings.closed_weekdays.includes(weekday(date)), 'O salão está encerrado neste dia.');
  check(start.slice(11) >= settings.open_time && end.slice(0, 10) === date && end.slice(11) <= settings.close_time,
    `Fora do horário de funcionamento (${settings.open_time}–${settings.close_time}).`);
}

/** Free start times for a service on a date, each with the professionals that are free then. */
async function availability(tenant, date, serviceId, professionalId) {
  const st = tenant.settings;
  const svc = withId(await col(tenant.id, 'services').doc(serviceId).get());
  check(svc?.active, 'Serviço não encontrado.', 404);
  if (st.closed_weekdays.includes(weekday(date))) return [];
  let pros = rows(await col(tenant.id, 'professionals').where('active', '==', true).get());
  if (professionalId) pros = pros.filter((p) => p.id === professionalId);
  const day = rows(await dayQuery(tenant.id, date).get());
  const now = localNow(st.timezone);
  const out = [];
  for (let m = toMinutes(st.open_time); m + svc.duration_min <= toMinutes(st.close_time); m += st.slot_minutes) {
    const start = `${date}T${fromMinutes(m)}`;
    if (start <= now) continue;
    const end = addMinutes(start, svc.duration_min);
    const free = pros.filter((p) => !day.some((a) => a.professional_id === p.id && overlaps(a, start, end)));
    if (free.length) out.push({ time: fromMinutes(m), professionals: free.map((p) => p.id) });
  }
  return out;
}

router.get('/availability', requireAuth, async (req, res) => {
  const { date, service_id, professional_id } = req.query;
  check(isDate(date), 'Data inválida.');
  res.json(await availability(req.tenant, date, String(service_id), professional_id ? String(professional_id) : null));
});

/** Price quote for a service on a date, applying the best promotion (and promo code if given). */
router.get('/quote', requireAuth, async (req, res) => {
  const svc = withId(await col(req.tid, 'services').doc(String(req.query.service_id)).get());
  check(svc?.active, 'Serviço não encontrado.', 404);
  const date = isDate(req.query.date) ? req.query.date : localNow(req.tenant.settings.timezone).slice(0, 10);
  res.json(quote(svc, await activePromotions(req.tenant), date, req.query.code));
});

/**
 * Lists appointments. Clients only see their own. Staff/counter can filter by
 * client_id, from/to (start date-time range), status (comma list) and professional_id.
 * Firestore is queried on one field and the rest is filtered in memory (no composite indexes needed).
 */
router.get('/appointments', requireAuth, async (req, res) => {
  const q = req.query;
  let ref = col(req.tid, 'appointments');
  const clientId = req.user.role === 'client' ? req.user.id : q.client_id;
  if (clientId) ref = ref.where('client_id', '==', String(clientId));
  else {
    check(q.from || q.to, 'Indique um intervalo de datas.');
    if (q.from) ref = ref.where('start_at', '>=', String(q.from));
    if (q.to) ref = ref.where('start_at', '<', String(q.to));
  }
  let list = rows(await ref.get());
  if (clientId && q.from) list = list.filter((a) => a.start_at >= q.from);
  if (clientId && q.to) list = list.filter((a) => a.start_at < q.to);
  if (q.status) {
    const st = String(q.status).split(',');
    list = list.filter((a) => st.includes(a.status));
  }
  if (q.professional_id) list = list.filter((a) => a.professional_id === q.professional_id);
  list.sort((a, b) => (q.order === 'desc' ? b.start_at.localeCompare(a.start_at) : a.start_at.localeCompare(b.start_at)));
  list = list.slice(0, Math.min(Number(q.limit) || 500, 2000));
  if (req.user.role === 'client') list = list.map(({ internal_notes, ...a }) => a); // eslint-disable-line no-unused-vars
  res.json(list);
});

/** Creates a booking (client for self, counter for a walk-in client). Conflict-safe via a per-day lock. */
router.post('/appointments', requireAuth, requireRole(...BOOKING_ROLES), async (req, res) => {
  const { tenant, tid, user } = req;
  const st = tenant.settings;
  const b = req.body;
  const counter = user.role === 'counter';
  check(isDateTime(b.start_at), 'Indique a data e a hora.');
  const svc = withId(await col(tid, 'services').doc(String(b.service_id || '-')).get());
  check(svc?.active, 'Escolha um serviço válido.');
  const pros = rows(await col(tid, 'professionals').where('active', '==', true).get()).sort((a, b2) => a.name.localeCompare(b2.name));
  const start = b.start_at;
  const end = addMinutes(start, svc.duration_min);
  const date = start.slice(0, 10);
  const now = localNow(st.timezone);
  // Walk-ins may start right now (15 min tolerance); app bookings must be in the future.
  check(start > (counter ? addMinutes(now, -15) : now), 'Escolha uma hora futura.');
  checkOpeningHours(st, start, end);
  const price = quote(svc, await activePromotions(tenant), date, b.promo_code);

  const appt = await db.runTransaction(async (tx) => {
    // --- reads (Firestore requires all reads before writes) ---
    const lockRef = col(tid, 'day_locks').doc(date);
    await tx.get(lockRef); // serializes all bookings of the same day
    const useCredit = await reserveCredit(tx, tenant); // prepaid plan: 1 booking = 1 credit
    const day = rows(await tx.get(dayQuery(tid, date)));
    let client = user;
    if (counter) {
      if (b.client_id) {
        client = withId(await tx.get(col(tid, 'users').doc(String(b.client_id))));
        check(client?.role === 'client', 'Cliente não encontrado.');
      } else {
        check(b.new_client?.name?.trim() && normLogin(b.new_client?.phone).length >= 8, 'Indique o nome e o telefone do cliente.');
        const login = await tx.get(col(tid, 'logins').doc(normLogin(b.new_client.phone)));
        client = login.exists ? withId(await tx.get(col(tid, 'users').doc(login.data().user_id))) : null;
        check(!client || client.role === 'client', 'Este telefone pertence a uma conta da equipa.');
      }
    }
    let pro;
    if (b.professional_id) {
      pro = pros.find((p) => p.id === String(b.professional_id));
      check(pro, 'Profissional inválida.');
      if (day.some((a) => a.professional_id === pro.id && overlaps(a, start, end)))
        throw new HttpError(409, 'Esta profissional já tem uma marcação nesse horário.');
    } else {
      pro = pros.find((p) => !day.some((a) => a.professional_id === p.id && overlaps(a, start, end)));
      if (!pro) throw new HttpError(409, 'Não há profissionais disponíveis nesse horário.');
    }
    // --- writes ---
    if (!client) client = createUserTx(tx, tid, { name: b.new_client.name, phone: b.new_client.phone, role: 'client' });
    tx.set(lockRef, { seq: FieldValue.increment(1) }, { merge: true });
    useCredit();
    const ref = col(tid, 'appointments').doc();
    const data = {
      client_id: client.id, client_name: client.name, client_phone: client.phone,
      professional_id: pro.id, professional_name: pro.name, professional_color: pro.color,
      service_id: svc.id, service_name: svc.name, service_category: svc.category, duration_min: svc.duration_min,
      date, start_at: start, end_at: end,
      status: counter || st.auto_confirm ? 'confirmado' : 'pendente',
      list_price: price.list_price, discount: price.discount, price: price.price,
      promotion_id: price.promotion_id, promotion_name: price.promotion_name,
      payment_method: '', gift_card_code: '', gift_card_amount: 0,
      client_notes: String(b.client_notes || '').slice(0, 500), internal_notes: '',
      rating: null, review: '', answers: {},
      channel: counter ? 'balcao' : 'app', created_by: user.id, created_by_role: user.role,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    tx.set(ref, data);
    return { id: ref.id, ...data };
  });
  await Promise.all([
    emitAppointment(tid, 'created', appt), alerts.bookingCreated(tid, appt),
    tenant.plan.billing === 'prepaid' ? afterCreditUsed(tid).catch((e) => console.warn('credits', e.message)) : null,
  ]); // finish before replying (functions pause after the response)
  res.status(201).json(appt);
});

/** Loyalty points earned for a paid amount, per the salon's points_per_currency setting. */
const pointsFor = (settings, price) => Math.floor((Number(price) || 0) * (Number(settings.points_per_currency) || 0));

/** What a completed appointment adds to the client's totals (zero when not completed). */
const contribution = (settings, a) => (a.status === 'concluido'
  ? { visits: 1, spent: Number(a.price) || 0, points: pointsFor(settings, a.price) }
  : { visits: 0, spent: 0, points: 0 });

/**
 * Updates an appointment.
 * - Client: may only cancel their own pending/confirmed booking before it starts.
 * - Admin/manager: status workflow, price, payment, notes, reschedule (conflict-checked).
 *   Completing updates loyalty points + client totals and redeems a gift card when paid with "Vale-oferta".
 */
router.patch('/appointments/:id', requireAuth, async (req, res) => {
  const { tid, tenant, user } = req;
  const st = tenant.settings;
  const ref = col(tid, 'appointments').doc(req.params.id);
  const b = req.body;

  if (!isStaff(user)) {
    const appt = withId(await ref.get());
    check(appt && user.role === 'client' && appt.client_id === user.id, 'Marcação não encontrada.', 404);
    check(b.status === 'cancelado' && ['pendente', 'confirmado'].includes(appt.status), 'Só pode cancelar marcações pendentes ou confirmadas.');
    check(appt.start_at > localNow(st.timezone), 'Esta marcação já começou.');
    await ref.update({ status: 'cancelado', updated_at: new Date().toISOString() });
    const full = { ...appt, status: 'cancelado' };
    await Promise.all([emitAppointment(tid, 'updated', full), alerts.bookingChanged(tid, appt, full, user)]);
    return res.json(full);
  }

  let prev = null; // appointment before the change (for the client alert)
  const full = await db.runTransaction(async (tx) => {
    const appt = withId(await tx.get(ref));
    check(appt, 'Marcação não encontrada.', 404);
    prev = appt;
    const next = { ...appt };
    if (b.status !== undefined) {
      check(STATUSES.includes(b.status), 'Estado inválido.');
      next.status = b.status;
    }
    for (const k of ['payment_method', 'internal_notes', 'client_notes']) if (b[k] !== undefined) next[k] = String(b[k] || '');
    if (b.price !== undefined) next.price = round2(b.price);
    if (b.gift_card_code !== undefined) next.gift_card_code = String(b.gift_card_code || '').trim().toUpperCase();

    // Reschedule / change professional or service
    const svcChanged = b.service_id !== undefined && String(b.service_id) !== appt.service_id;
    if (svcChanged) {
      const svc = withId(await tx.get(col(tid, 'services').doc(String(b.service_id))));
      check(svc, 'Serviço inválido.');
      Object.assign(next, { service_id: svc.id, service_name: svc.name, service_category: svc.category, duration_min: svc.duration_min });
    }
    if (b.start_at !== undefined) { check(isDateTime(b.start_at), 'Data inválida.'); next.start_at = b.start_at; }
    next.end_at = addMinutes(next.start_at, next.duration_min);
    next.date = next.start_at.slice(0, 10);
    if (b.professional_id !== undefined && String(b.professional_id) !== appt.professional_id) {
      const pro = withId(await tx.get(col(tid, 'professionals').doc(String(b.professional_id))));
      check(pro, 'Profissional inválida.');
      Object.assign(next, { professional_id: pro.id, professional_name: pro.name, professional_color: pro.color });
    }
    const moved = next.start_at !== appt.start_at || next.end_at !== appt.end_at || next.professional_id !== appt.professional_id;
    if (next.start_at !== appt.start_at) next.reminders_sent = []; // new time -> reminders again
    let lockRef = null;
    if (moved && !INACTIVE.includes(next.status)) {
      lockRef = col(tid, 'day_locks').doc(next.date);
      await tx.get(lockRef);
      const day = rows(await tx.get(dayQuery(tid, next.date)));
      if (day.some((a) => a.id !== appt.id && a.professional_id === next.professional_id && overlaps(a, next.start_at, next.end_at)))
        throw new HttpError(409, 'Conflito de horário com outra marcação desta profissional.');
    }

    // Gift card ("Vale-oferta") redemption / refund
    const wasPaidByGift = appt.status === 'concluido' && appt.gift_card_amount > 0;
    const paysByGift = next.status === 'concluido' && next.payment_method === GIFT;
    if (wasPaidByGift && paysByGift) {
      check(next.price === appt.price && next.gift_card_code === appt.gift_card_code,
        'Este serviço já foi pago com vale-oferta. Para alterar o valor, mude primeiro o estado.');
    }
    let giftRef = null;
    let gift = null;
    if (wasPaidByGift !== paysByGift) {
      const code = paysByGift ? next.gift_card_code : appt.gift_card_code;
      check(code, 'Indique o código do vale-oferta.');
      giftRef = col(tid, 'gift_cards').doc(code);
      gift = withId(await tx.get(giftRef));
      check(gift, 'Vale-oferta não encontrado.');
      if (paysByGift) {
        check(gift.status === 'active', 'Este vale-oferta já não está ativo.');
        check(!gift.expires_on || gift.expires_on >= next.date, 'Este vale-oferta expirou.');
        check(gift.balance >= next.price, `Saldo do vale insuficiente (${gift.balance} ${st.currency}).`);
      }
    }

    // Client totals + loyalty points (completing adds, un-completing removes)
    const before = contribution(st, appt);
    const after = contribution(st, next);
    const clientRef = col(tid, 'users').doc(appt.client_id);
    const client = (before.visits || after.visits) ? withId(await tx.get(clientRef)) : null;

    // --- writes ---
    if (lockRef) tx.set(lockRef, { seq: FieldValue.increment(1) }, { merge: true });
    if (giftRef) {
      const amount = paysByGift ? next.price : appt.gift_card_amount;
      const balance = round2(gift.balance + (paysByGift ? -amount : amount));
      tx.update(giftRef, {
        balance, status: balance <= 0 ? 'used' : 'active',
        redemptions: FieldValue.arrayUnion({ appointment_id: appt.id, amount: paysByGift ? amount : -amount, at: new Date().toISOString() }),
      });
      next.gift_card_amount = paysByGift ? amount : 0;
    }
    if (client) {
      const pts = Math.max(0, (client.points || 0) + after.points - before.points);
      tx.update(clientRef, {
        points: pts,
        visits: Math.max(0, (client.visits || 0) + after.visits - before.visits),
        total_spent: round2(Math.max(0, (client.total_spent || 0) + after.spent - before.spent)),
        ...(after.visits && next.start_at > (client.last_visit || '') ? { last_visit: next.start_at } : {}),
      });
    }
    next.updated_at = new Date().toISOString();
    const { id, ...data } = next;
    tx.set(ref, data);
    return { id, ...data };
  });
  await Promise.all([emitAppointment(tid, 'updated', full), alerts.bookingChanged(tid, prev, full, user)]);
  res.json(full);
});

/**
 * Post-service assessment by the client: overall 1–5 stars, optional comment and answers to the
 * salon's questionnaire ({ questionId: 1..5 | "text" }). Allowed once per completed appointment.
 */
router.post('/appointments/:id/rate', requireAuth, async (req, res) => {
  const ref = col(req.tid, 'appointments').doc(req.params.id);
  const appt = withId(await ref.get());
  check(appt && appt.client_id === req.user.id, 'Marcação não encontrada.', 404);
  check(appt.status === 'concluido', 'Só pode avaliar serviços concluídos.');
  check(!appt.rating, 'Este serviço já foi avaliado. Obrigado!');
  const rating = Math.round(Number(req.body.rating));
  check(rating >= 1 && rating <= 5, 'Avaliação entre 1 e 5 estrelas.');
  const answers = {};
  for (const q of req.tenant.assessment.questions || []) {
    const v = req.body.answers?.[q.id];
    if (v === undefined || v === '') continue;
    answers[q.id] = q.type === 'text' ? String(v).slice(0, 500) : Math.min(5, Math.max(1, Math.round(Number(v)) || 1));
  }
  const upd = { rating, review: String(req.body.review || '').slice(0, 1000), answers, rated_at: new Date().toISOString() };
  await ref.update(upd);
  const full = { ...appt, ...upd };
  await Promise.all([emitAppointment(req.tid, 'rated', full), alerts.bookingRated(req.tid, full)]);
  res.json(full);
});

module.exports = router;
