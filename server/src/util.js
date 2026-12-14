// As datas são guardadas em hora local do salão no formato "YYYY-MM-DDTHH:MM".
// O fuso horário é definido pela variável TZ (por omissão Africa/Maputo).
const pad = (n) => String(n).padStart(2, '0');

function localNow() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const today = () => localNow().slice(0, 10);

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function fromMinutes(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}
function addMinutes(dt, minutes) {
  const date = dt.slice(0, 10);
  const t = toMinutes(dt.slice(11, 16)) + minutes;
  if (t < 24 * 60) return `${date}T${fromMinutes(t)}`;
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + Math.floor(t / 1440));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${fromMinutes(t % 1440)}`;
}
function weekday(date) {
  return new Date(`${date}T12:00:00`).getDay();
}
function addDays(date, n) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isDateTime = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s || '');
const normPhone = (p) => String(p || '').replace(/[^\d+]/g, '');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = {
  localNow, today, toMinutes, fromMinutes, addMinutes, weekday, addDays,
  isDate, isDateTime, normPhone, HttpError,
};
