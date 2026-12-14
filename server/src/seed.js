// Dados iniciais: serviços e profissionais. Com --demo cria também clientes e marcações de exemplo.
process.env.TZ = process.env.TZ || 'Africa/Maputo';
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { today, addDays, addMinutes } = require('./util');

const services = [
  ['Corte e escova', 'Cabelo', 1000, 60], ['Escova', 'Cabelo', 600, 45], ['Coloração', 'Cabelo', 2500, 120],
  ['Hidratação profunda', 'Cabelo', 1200, 60], ['Tranças', 'Cabelo', 2000, 180],
  ['Manicure', 'Unhas', 500, 45], ['Pedicure', 'Unhas', 700, 60], ['Unhas de gel', 'Unhas', 1500, 90],
  ['Limpeza de pele', 'Rosto', 2000, 75], ['Design de sobrancelhas', 'Rosto', 400, 30],
  ['Extensão de pestanas', 'Rosto', 2500, 120], ['Maquilhagem', 'Rosto', 2000, 60],
  ['Massagem relaxante', 'Corpo', 2500, 60], ['Depilação a cera (pernas)', 'Corpo', 900, 45],
];
const pros = [
  ['Lina Romana', 'Estética facial', '#C9A54C'], ['Ana Matsinhe', 'Cabelo', '#B76E79'],
  ['Joana Cossa', 'Unhas', '#7FA7A0'], ['Celeste Mabunda', 'Massagem e corpo', '#8C7AB8'],
];

if (!db.prepare('SELECT 1 FROM services').get()) {
  const ins = db.prepare('INSERT INTO services (name, category, price, duration_min) VALUES (?,?,?,?)');
  services.forEach((s) => ins.run(...s));
  console.log(`${services.length} serviços criados.`);
}
if (!db.prepare('SELECT 1 FROM professionals').get()) {
  const ins = db.prepare('INSERT INTO professionals (name, specialty, color) VALUES (?,?,?)');
  pros.forEach((p) => ins.run(...p));
  console.log(`${pros.length} profissionais criadas.`);
}

if (process.argv.includes('--demo') && !db.prepare("SELECT 1 FROM users WHERE role='client'").get()) {
  const hash = bcrypt.hashSync('cliente123', 10);
  const names = ['Maria Sitoe', 'Fátima Nhantumbo', 'Teresa Macuácua', 'Rosa Tembe', 'Luísa Chissano',
    'Helena Mondlane', 'Sónia Bila', 'Graça Langa', 'Isabel Muianga', 'Carla Guambe'];
  const clientIds = names.map((n, i) => db.prepare(
    "INSERT INTO users (name, phone, email, password_hash, role, birthdate) VALUES (?,?,?,?,'client',?)",
  ).run(n, `8410000${String(i).padStart(2, '0')}`, null, hash, `199${i}-0${(i % 9) + 1}-1${i}`).lastInsertRowid);

  const svc = db.prepare('SELECT * FROM services').all();
  const proIds = db.prepare('SELECT id FROM professionals').all().map((p) => p.id);
  const ins = db.prepare(`INSERT INTO appointments (client_id, professional_id, service_id, start_at, end_at, status, price, payment_method, rating)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const pay = ['Numerário', 'M-Pesa', 'e-Mola', 'Cartão'];
  let seed = 7;
  const rnd = (n) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * n); };
  const t = today();
  for (let d = -45; d <= 7; d++) {
    const date = addDays(t, d);
    if (new Date(`${date}T12:00`).getDay() === 0) continue;
    proIds.forEach((pid) => {
      let hour = 8 + rnd(2);
      for (let k = 0; k < 3 + rnd(3); k++) {
        const s = svc[rnd(svc.length)];
        const start = `${date}T${String(hour).padStart(2, '0')}:${rnd(2) ? '00' : '30'}`;
        const end = addMinutes(start, s.duration_min);
        if (end.slice(11) > '19:00') break;
        let status = d < 0 ? (rnd(12) === 0 ? 'faltou' : rnd(15) === 0 ? 'cancelado' : 'concluido') : d === 0 ? 'confirmado' : rnd(3) ? 'confirmado' : 'pendente';
        if (d === 0 && start.slice(11) < '11:00') status = 'concluido';
        const client = clientIds[rnd(clientIds.length)];
        ins.run(client, pid, s.id, start, end, status, s.price, status === 'concluido' ? pay[rnd(4)] : null,
          status === 'concluido' && rnd(2) ? 4 + rnd(2) : null);
        hour = Number(end.slice(11, 13)) + 1;
      }
    });
  }
  db.exec(`UPDATE users SET points = (SELECT CAST(COALESCE(SUM(price),0) / 100 AS INTEGER) FROM appointments
    WHERE client_id = users.id AND status = 'concluido') WHERE role = 'client'`);
  console.log('Clientes e marcações de demonstração criados (palavra-passe dos clientes: cliente123).');
}
