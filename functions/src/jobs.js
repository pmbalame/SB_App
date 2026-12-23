// Scheduled jobs (run by the "jobs" Cloud Function every 15 minutes, and callable from tests):
//   - booking reminders to clients (salon setting reminder_hours, e.g. 24 h and 2 h before)
//   - daily billing alerts to salon admins (trial ending, renewal due, overdue)
const { db, col, rows } = require('./firebase');
const { localNow, addDays, addMinutes, today } = require('./util');
const { normalize, getPlatform } = require('./tenant');
const { bookingReminder } = require('./alerts');
const { notifyStaff } = require('./notify');

/**
 * Sends due reminders for one salon. A reminder of h hours is due when the booking starts within
 * h hours; it is skipped when the booking was made less than h hours before it (no "tomorrow"
 * reminder for a booking made this afternoon). Each one is sent once (appointment.reminders_sent).
 */
async function remindersFor(t, at = new Date()) {
  const hours = t.settings.reminder_hours || [];
  if (!hours.length) return 0;
  const tz = t.settings.timezone;
  const now = localNow(tz, at);
  const horizon = addMinutes(now, Math.max(...hours) * 60);
  const days = [now.slice(0, 10), addDays(now.slice(0, 10), 1), addDays(now.slice(0, 10), 2), addDays(now.slice(0, 10), 3)]
    .filter((d) => d <= horizon.slice(0, 10));
  const appts = rows(await col(t.id, 'appointments').where('date', 'in', days).get())
    .filter((a) => ['pendente', 'confirmado'].includes(a.status) && a.start_at > now && a.start_at <= horizon);
  let count = 0;
  for (const a of appts) {
    const done = a.reminders_sent || [];
    const created = a.created_at ? localNow(tz, new Date(a.created_at)) : '';
    const due = hours.filter((h) => !done.includes(h) && a.start_at <= addMinutes(now, h * 60));
    if (!due.length) continue;
    // Send only the closest due reminder (e.g. 2 h, not 24 h + 2 h together); mark all due ones as handled.
    const h = Math.min(...due);
    const tooLate = created && created > addMinutes(a.start_at, -h * 60);
    const client = (await col(t.id, 'users').doc(a.client_id).get()).data();
    if (!tooLate && client?.notify_prefs?.reminders !== false) { await bookingReminder(t.id, a, h); count += 1; }
    await col(t.id, 'appointments').doc(a.id).update({ reminders_sent: [...done, ...due] });
  }
  return count;
}

/**
 * Daily billing alerts for one salon admin team: trial ends in 7/1 days, yearly plan renews in 30/7 days,
 * payment overdue (every 7 days). Remembered in tenant.billing_alerts so each is sent once.
 */
async function billingFor(t, platform) {
  const d = today(t.settings.timezone);
  const sentAlerts = t.billing_alerts || {};
  const alerts = [];
  const days = (to) => Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${d}T12:00:00Z`)) / 864e5);
  const p = t.plan;
  const contact = [platform.support_phone, platform.support_email].filter(Boolean).join(' · ');
  if (p.billing_status === 'trial' && p.trial_ends) {
    const n = days(p.trial_ends);
    if ([7, 1].includes(n)) alerts.push([`trial_${n}_${p.trial_ends}`, `A experiência gratuita termina ${n === 1 ? 'amanhã' : `em ${n} dias`}`, 'Escolha um plano para manter promoções, vales-oferta e personalização.']);
  }
  if (p.billing_status === 'active' && p.paid_until) {
    const n = days(p.paid_until);
    if ([30, 7].includes(n)) alerts.push([`renew_${n}_${p.paid_until}`, `O plano ${p.name} renova em ${n} dias`, `Pago até ${p.paid_until.split('-').reverse().join('/')}.${contact ? ` Pagamentos: ${contact}` : ''}`]);
  }
  if (['overdue', 'unpaid'].includes(p.billing_status) && t.plan.key !== 'trial') {
    const week = Math.floor(days('2000-01-01') / -7); // one alert per week
    alerts.push([`due_${week}`, 'Pagamento do plano em falta', `Regularize o plano ${p.name} para continuar a usar todas as funcionalidades.${contact ? ` ${contact}` : ''}`]);
  }
  const fresh = alerts.filter(([k]) => !sentAlerts[k]);
  for (const [, title, body] of fresh) await notifyStaff(t.id, { title, body, type: 'billing', link: '/gestao/plano' }, ['admin']);
  if (fresh.length) await db.collection('tenants').doc(t.id).update(Object.fromEntries(fresh.map(([k]) => [`billing_alerts.${k}`, d])));
  return fresh.length;
}

/** Runs every job for every active salon. Returns counters (logged by the scheduler). */
async function runJobs(at = new Date()) {
  const platform = await getPlatform({ fresh: true });
  const tenants = rows(await db.collection('tenants').where('status', '==', 'active').get()).map((t) => normalize(t.id, t, platform));
  let reminders = 0;
  let billing = 0;
  for (const t of tenants) {
    try {
      reminders += await remindersFor(t, at);
      billing += await billingFor(t, platform);
    } catch (e) {
      console.error(`jobs failed for ${t.id}`, e);
    }
  }
  return { tenants: tenants.length, reminders, billing };
}

module.exports = { runJobs, remindersFor, billingFor };
