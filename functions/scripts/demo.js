// Demo data for a salon: named professionals, clients, 60 days of appointments, a promotion,
// loyalty rewards and a gift card. Only for test/staging projects and the emulator.
const fs = require('fs');
const path = require('path');
const { db, col, rows } = require('../src/firebase');
const { hash } = require('../src/auth');
const { today, addDays, addMinutes } = require('../src/util');
const { invalidateTenant } = require('../src/tenant');

/** Positive modulo (JS % keeps the sign of negative numbers). */
const mod = (a, n) => ((a % n) + n) % n;

const PROS = [['Lina Romana', 'Estética facial', '#C9A54C'], ['Ana Matsinhe', 'Cabelo', '#B76E79'],
  ['Joana Cossa', 'Unhas', '#7FA7A0'], ['Celeste Mabunda', 'Massagem e corpo', '#8C7AB8']];
const CLIENTS = ['Maria Sitoe', 'Fátima Nhantumbo', 'Teresa Macuácua', 'Rosa Tembe', 'Luísa Chissano',
  'Helena Mondlane', 'Sónia Bila', 'Graça Langa', 'Isabel Muianga', 'Carla Guambe'];

/** Fills a salon with demo data (skips if it already has clients). */
async function seedDemo(tid) {
  if (!(await col(tid, 'users').where('role', '==', 'client').limit(1).get()).empty) return console.log('Demo data already present.');
  const tz = 'Africa/Maputo';
  const logo = path.join(__dirname, '..', '..', 'web', 'public', 'logo-mark.png');
  if (fs.existsSync(logo)) {
    await db.collection('tenants').doc(tid).set({ branding: { logo: `data:image/png;base64,${fs.readFileSync(logo).toString('base64')}` } }, { merge: true });
  }
  // Replace the placeholder professional with named ones.
  const batch = db.batch();
  (await col(tid, 'professionals').get()).docs.forEach((d) => batch.delete(d.ref));
  PROS.forEach(([name, specialty, color]) => batch.set(col(tid, 'professionals').doc(), { name, specialty, color, active: true }));
  batch.set(col(tid, 'promotions').doc(), { name: 'Dezembro dourado', description: '15% em todos os serviços de unhas', type: 'percent', value: 15, service_ids: [], weekdays: [], starts_on: addDays(today(tz), -5), ends_on: addDays(today(tz), 25), code: '', active: true });
  batch.set(col(tid, 'rewards').doc(), { name: 'Manicure grátis', description: 'Troque os seus pontos por uma manicure', points_cost: 50, active: true });
  batch.set(col(tid, 'rewards').doc(), { name: 'Hidratação oferta', description: '', points_cost: 120, active: true });
  await batch.commit();

  const svcs = rows(await col(tid, 'services').get());
  const nails = svcs.filter((s) => s.category === 'Unhas').map((s) => s.id);
  const promo = (await col(tid, 'promotions').get()).docs[0];
  await promo.ref.update({ service_ids: nails });
  const pros = rows(await col(tid, 'professionals').get());
  const pw = hash('cliente123');
  const clients = [];
  for (const [i, name] of CLIENTS.entries()) {
    const ref = col(tid, 'users').doc();
    const phone = `8410000${String(i).padStart(2, '0')}`;
    const c = { name, name_lower: name.toLowerCase(), phone, email: '', password_hash: i < 3 ? pw : '!', role: 'client', birthdate: `199${i}-0${(i % 9) + 1}-1${i}`, internal_notes: '', points: 0, visits: 0, total_spent: 0, last_visit: '', active: true, created_at: `${addDays(today(tz), -90 + i)}T10:00` };
    await ref.set(c);
    await col(tid, 'logins').doc(phone).set({ user_id: ref.id });
    clients.push({ id: ref.id, ...c });
  }
  const t0 = today(tz);
  let n = 0;
  const writer = db.bulkWriter();
  for (let d = -60; d <= 7; d++) {
    const date = addDays(t0, d);
    if (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) continue;
    pros.forEach((p, pi) => {
      let t = 8 * 60 + pi * 30;
      for (let k = 0; k < 3; k++) {
        const s = svcs[mod(d * 7 + pi * 3 + k, svcs.length)];
        const c = clients[mod(d * 3 + pi + k, clients.length)];
        const start = `${date}T${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
        t += s.duration_min + 30;
        if (t > 18 * 60) break;
        const past = d < 0;
        const status = past ? (k === 2 && mod(d, 9) === 0 ? 'faltou' : 'concluido') : (d === 0 ? 'confirmado' : 'pendente');
        const rating = status === 'concluido' && mod(d + k, 3) === 0 ? 4 + (mod(d + k, 2) === 0 ? 1 : 0) : null;
        writer.set(col(tid, 'appointments').doc(), {
          client_id: c.id, client_name: c.name, client_phone: c.phone, professional_id: p.id, professional_name: p.name, professional_color: p.color,
          service_id: s.id, service_name: s.name, service_category: s.category, duration_min: s.duration_min,
          date, start_at: start, end_at: addMinutes(start, s.duration_min), status, list_price: s.price, discount: 0, price: s.price,
          promotion_id: '', promotion_name: '', payment_method: status === 'concluido' ? ['Numerário', 'M-Pesa', 'e-Mola', 'Cartão'][mod(d + k, 4)] : '',
          gift_card_code: '', gift_card_amount: 0, client_notes: '', internal_notes: '', rating, review: rating === 5 ? 'Excelente atendimento!' : '',
          answers: rating ? { atendimento: rating, pontualidade: 4, limpeza: 5, recomendaria: rating } : {},
          channel: mod(d + k, 2) ? 'app' : 'balcao', created_by: c.id, created_by_role: 'client',
          created_at: `${addDays(date, -2)}T09:00`, updated_at: `${date}T18:00`,
        });
        if (status === 'concluido') { c.visits += 1; c.total_spent += s.price; c.points += Math.floor(s.price * 0.01); if (start > c.last_visit) c.last_visit = start; }
        n += 1;
      }
    });
  }
  clients.forEach((c) => writer.update(col(tid, 'users').doc(c.id), { visits: c.visits, total_spent: c.total_spent, points: c.points, last_visit: c.last_visit }));
  writer.set(col(tid, 'gift_cards').doc('DEMO2026'), { value: 2000, balance: 2000, status: 'active', recipient_name: 'Maria Sitoe', recipient_phone: '841000000', buyer_name: 'Família Sitoe', message: 'Feliz Natal!', expires_on: addDays(t0, 180), created_by: 'demo', created_at: new Date().toISOString(), redemptions: [] });
  await writer.close();
  invalidateTenant(tid);
  console.log(`Demo: ${clients.length} clients (password cliente123 for the first 3), ${n} appointments, 1 promotion, 2 rewards, gift card DEMO2026.`);
}

module.exports = { seedDemo };
