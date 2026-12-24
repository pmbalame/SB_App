// Real-time updates without a socket server: the API bumps small "pulse" documents and
// clients listen to them with Firestore onSnapshot (see firestore.rules for who can read what).
//   tenants/{tid}/pulse/staff       -> admin + manager + counter devices
//   tenants/{tid}/pulse/u_{userId}  -> one client's devices
const { col, FieldValue } = require('./firebase');

/** Minimal appointment summary sent with each event (no internal notes). */
const summary = (a) => ({
  id: a.id, client_id: a.client_id, client_name: a.client_name, service_name: a.service_name,
  professional_name: a.professional_name, start_at: a.start_at, end_at: a.end_at, status: a.status,
  created_by: a.created_by, channel: a.channel,
});

/** Writes one pulse document; failures are logged but never break the API call. */
async function pulse(tid, docId, event, payload) {
  try {
    await col(tid, 'pulse').doc(docId).set({ seq: FieldValue.increment(1), event, payload, at: FieldValue.serverTimestamp() }, { merge: true });
  } catch (e) {
    console.warn('pulse failed', e.message);
  }
}

/** Notifies staff devices and the client involved that an appointment changed. */
function emitAppointment(tid, event, appt) {
  const payload = { event, appointment: summary(appt) };
  const { fireWebhooks, appointmentEvents, appointmentRows } = require('./integrations'); // lazy: avoids a require cycle
  return Promise.all([
    pulse(tid, 'staff', 'appointment', payload),
    pulse(tid, `u_${appt.client_id}`, 'appointment', payload),
    // Integrations: signed webhooks (e.g. to send sales to Primavera). Failures never block the booking.
    ...appointmentEvents(event, appt).map((e) => fireWebhooks(tid, e, appointmentRows([appt])[0]).catch((err) => console.warn('webhook', err.message))),
  ]);
}

/** Notifies staff devices that catalog/settings changed (they reload lists). */
const emitStaff = (tid, event, payload = {}) => pulse(tid, 'staff', event, payload);

/** Notifies every client device of the salon (branding/settings changed). */
const emitPublic = (tid, event, payload = {}) => pulse(tid, 'public', event, payload);

module.exports = { pulse, emitAppointment, emitStaff, emitPublic };
