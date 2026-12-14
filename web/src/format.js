let currency = 'MT';
export const setCurrency = (c) => { currency = c || 'MT'; };
export const money = (v) =>
  `${Number(v || 0).toLocaleString('pt-PT', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;

const pad = (n) => String(n).padStart(2, '0');
export const toDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => toDate(new Date());
export const nowStr = () => { const d = new Date(); return `${toDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const addDays = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return toDate(d); };

const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function fmtDate(s, { weekday = false } = {}) {
  const d = new Date(`${s.slice(0, 10)}T12:00:00`);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return weekday ? `${WEEK[d.getDay()]}, ${base}` : base;
}
export const fmtDateTime = (s) => `${fmtDate(s)} · ${s.slice(11, 16)}`;
export const weekdayShort = (s) => WEEK[new Date(`${s}T12:00:00`).getDay()].slice(0, 3);
export const dayNum = (s) => Number(s.slice(8, 10));
export const monthShort = (s) => MONTHS[Number(s.slice(5, 7)) - 1];
export const fmtDuration = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ''}` : `${m} min`);

export const STATUS = {
  pendente: 'Pendente',
  confirmado: 'Confirmado',
  em_atendimento: 'Em atendimento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
  faltou: 'Faltou',
};
export const PAYMENT_METHODS = ['Numerário', 'M-Pesa', 'e-Mola', 'Cartão', 'Transferência'];
