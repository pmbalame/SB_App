// What each business event tells whom. Keeps all alert texts (Portuguese, shown to users) in one place.
const { notifyUser, notifyStaff } = require('./notify');

/** "sex., 26 dez. às 14:00" from a salon-local "YYYY-MM-DDTHH:MM". */
function when(startAt) {
  const [d, t] = startAt.split('T');
  const day = new Intl.DateTimeFormat('pt-PT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
  return `${day} às ${t}`;
}

/** A booking was created: the client booked in the app -> staff; the counter booked -> the client. */
function bookingCreated(tid, a) {
  const what = `${a.service_name} · ${when(a.start_at)}`;
  if (a.channel === 'app') {
    return notifyStaff(tid, {
      title: a.status === 'pendente' ? 'Novo pedido de marcação' : 'Nova marcação',
      body: `${a.client_name} · ${what}`, type: 'booking', link: '/gestao/agenda', data: { appointment_id: a.id },
    });
  }
  return notifyUser(tid, a.client_id, {
    title: 'Marcação registada', body: `${what} com ${a.professional_name}.`, type: 'booking', link: '/', data: { appointment_id: a.id },
  });
}

/**
 * A booking changed. `prev` is the appointment before the change, `by` the user who changed it.
 * Staff changes are told to the client; a client cancelling is told to the staff.
 */
function bookingChanged(tid, prev, a, by) {
  const what = `${a.service_name} · ${when(a.start_at)}`;
  if (by.role === 'client') {
    if (a.status === 'cancelado') {
      return notifyStaff(tid, { title: 'Marcação cancelada pela cliente', body: `${a.client_name} · ${what}`, type: 'cancel', link: '/gestao/agenda', data: { appointment_id: a.id } });
    }
    return null;
  }
  const to = (n) => notifyUser(tid, a.client_id, { link: '/', data: { appointment_id: a.id }, ...n });
  if (prev.status !== a.status) {
    if (a.status === 'confirmado') return to({ title: 'Marcação confirmada ✓', body: `${what} com ${a.professional_name}.`, type: 'booking' });
    if (a.status === 'cancelado') return to({ title: 'Marcação cancelada pelo salão', body: `${what}. Contacte o salão para remarcar.`, type: 'cancel' });
    if (a.status === 'concluido') {
      return to({ title: 'Obrigada pela visita! Como correu?', body: `Avalie o serviço ${a.service_name} — demora 30 segundos.`, type: 'assessment', link: `/historico?avaliar=${a.id}` });
    }
  }
  if (prev.start_at !== a.start_at && !['cancelado', 'concluido'].includes(a.status)) {
    return to({ title: 'Marcação alterada', body: `Novo horário: ${what} com ${a.professional_name}.`, type: 'booking' });
  }
  return null;
}

/** A client rated a service: the salon admin is told (low ratings are flagged). */
function bookingRated(tid, a) {
  const low = a.rating <= 2;
  return notifyStaff(tid, {
    title: low ? `⚠ Avaliação baixa: ${'★'.repeat(a.rating)}` : `Nova avaliação: ${'★'.repeat(a.rating)}`,
    body: `${a.client_name} · ${a.service_name}${a.review ? ` — “${a.review.slice(0, 80)}”` : ''}`,
    type: low ? 'alert' : 'review', link: '/gestao/relatorios',
  }, ['admin']);
}

/** Reminder before a booking (hours = 24, 2, ...). */
function bookingReminder(tid, a, hours) {
  return notifyUser(tid, a.client_id, {
    title: hours >= 24 ? 'Lembrete: marcação amanhã' : `Lembrete: marcação daqui a ${hours} h`,
    body: `${a.service_name} · ${when(a.start_at)} com ${a.professional_name}.`, type: 'reminder', link: '/', data: { appointment_id: a.id },
  });
}

module.exports = { when, bookingCreated, bookingChanged, bookingRated, bookingReminder };
