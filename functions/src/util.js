// Date/time helpers. Appointment times are stored as salon-local strings "YYYY-MM-DDTHH:MM",
// so every tenant keeps its own time zone (tenant.settings.timezone) and comparisons are plain string compares.
const pad = (n) => String(n).padStart(2, '0');

/** Local date-time ("YYYY-MM-DDTHH:MM") in the given IANA time zone, now or at a given instant. */
function localNow(tz = 'Africa/Maputo', at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Today's local date ("YYYY-MM-DD") in the given time zone. */
const today = (tz) => localNow(tz).slice(0, 10);

/** "HH:MM" -> minutes since midnight. */
function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight -> "HH:MM". */
const fromMinutes = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** Adds whole days to a "YYYY-MM-DD" date (noon anchor avoids DST edge cases). */
function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Adds minutes to a local date-time string, rolling over to the next day when needed. */
function addMinutes(dt, minutes) {
  const t = toMinutes(dt.slice(11, 16)) + minutes;
  const date = addDays(dt.slice(0, 10), Math.floor(t / 1440));
  return `${date}T${fromMinutes(((t % 1440) + 1440) % 1440)}`;
}

/** Day of week (0 = Sunday) of a "YYYY-MM-DD" date. */
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isDateTime = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s || '');

/**
 * Normalizes a login identifier: phone numbers keep only digits and "+",
 * text identifiers (e.g. the "balcao" counter user) are lower-cased.
 */
function normLogin(v) {
  const s = String(v || '').trim();
  return /[a-z]/i.test(s) ? s.toLowerCase().replace(/[^a-z0-9._-]/g, '') : s.replace(/[^\d+]/g, '');
}

/** URL-safe tenant slug: "Salão Bela Vista" -> "salao-bela-vista". */
const slugify = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Error carrying an HTTP status; the Express error handler turns it into a JSON response. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Throws a 400 HttpError when `cond` is falsy. */
function check(cond, message, status = 400) {
  if (!cond) throw new HttpError(status, message);
}

/** Random human-friendly code (no 0/O/1/I) used for gift cards. */
function randomCode(len = 8) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

/** Rounds money to 2 decimals. */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** "1 500 MT" style amount for alert texts. */
const money = (v, cur = 'MT') => `${new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 2 }).format(Number(v) || 0)} ${cur}`;

module.exports = {
  money,
  localNow, today, toMinutes, fromMinutes, addMinutes, addDays, weekday, isDate, isDateTime,
  normLogin, slugify, HttpError, check, randomCode, round2,
};
