const { Server } = require('socket.io');
const { verify } = require('./auth');

let io = null;

function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: '*' } });
  io.use((socket, next) => {
    try {
      socket.user = verify(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    const { id, role } = socket.user;
    socket.join(`user:${id}`);
    if (role === 'admin' || role === 'staff') socket.join('staff');
  });
}

/** Notifica a gestão e o cliente envolvido de que uma marcação mudou. */
function emitAppointment(event, appointment) {
  if (!io) return;
  io.to('staff').emit('appointment', { event, appointment });
  io.to(`user:${appointment.client_id}`).emit('appointment', { event, appointment });
}

function emitStaff(event, payload) {
  if (io) io.to('staff').emit(event, payload);
}

module.exports = { initRealtime, emitAppointment, emitStaff };
