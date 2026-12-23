// End-to-end API tests against the Firestore + Auth emulators.
// Run with: npm test   (wraps `firebase emulators:exec`)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db } = require('../src/firebase');
const { hash } = require('../src/auth');
const { createTenant } = require('../src/provision');
const { addDays, today, weekday } = require('../src/util');
const app = require('../src/app');

let server;
let base;
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

/** Calls the API; returns { status, body }. */
async function call(method, path, { tenant, token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tenant && { 'X-Tenant': tenant }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** Exchanges a custom token for an ID token using the Auth emulator (what the client SDK does). */
async function idToken(customToken) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  const j = await r.json();
  assert.ok(j.idToken, JSON.stringify(j));
  return j.idToken;
}

/** Logs in to a salon and returns an ID token. */
async function login(tenant, phone, password) {
  const r = await call('POST', '/auth/login', { tenant, body: { phone, password } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return idToken(r.body.token);
}

/** The n-th open day from today (Sundays skipped), so different n always give different days. */
function openDay(n) {
  let d = today('Africa/Maputo');
  for (let k = 0; k < n;) { d = addDays(d, 1); if (weekday(d) !== 0) k += 1; }
  return d;
}

const T = 'salao-teste';
const T2 = 'outro-salao';
const tok = {};
let services;
let pros;

before(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await createTenant({ slug: T, name: 'Salão Teste', owner: { name: 'Dona', phone: '840000001', password: 'admin123' }, counterPassword: 'balcao123' });
  await createTenant({ slug: T2, name: 'Outro Salão', owner: { name: 'Outra', phone: '840000002', password: 'admin123' } });
  await db.collection('platform_admins').add({ name: 'Root', email: 'root@test.dev', password_hash: hash('rootroot1'), active: true });
  tok.admin = await login(T, '840000001', 'admin123');
  tok.counter = await login(T, 'balcao', 'balcao123');
  const m = await call('POST', '/staff', { tenant: T, token: tok.admin, body: { name: 'Gerente', phone: '840000010', password: 'gerente1', role: 'manager' } });
  assert.equal(m.status, 201);
  tok.manager = await login(T, '840000010', 'gerente1');
  const r = await call('POST', '/auth/register', { tenant: T, body: { name: 'Cliente Um', phone: '841111111', password: 'cliente1' } });
  assert.equal(r.status, 201);
  tok.client = await idToken(r.body.token);
  services = (await call('GET', '/services', { tenant: T })).body;
  pros = (await call('GET', '/professionals', { tenant: T })).body;
});

after(() => server.close());

test('public: resolve salon by slug and unknown salon 404', async () => {
  const r = await call('GET', `/public/resolve?slug=${T}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Salão Teste');
  assert.equal(r.body.owner_email, undefined);
  assert.equal((await call('GET', '/services', { tenant: 'nao-existe' })).status, 404);
});

test('only clients and the counter can create bookings', async () => {
  const body = { service_id: services[0].id, start_at: `${openDay(3)}T09:00` };
  assert.equal((await call('POST', '/appointments', { tenant: T, token: tok.manager, body })).status, 403);
  assert.equal((await call('POST', '/appointments', { tenant: T, token: tok.admin, body })).status, 403);
  const r = await call('POST', '/appointments', { tenant: T, token: tok.client, body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'pendente');
  assert.equal(r.body.channel, 'app');
});

test('double booking the same professional is rejected', async () => {
  const body = { service_id: services[0].id, professional_id: pros[0].id, start_at: `${openDay(4)}T10:00` };
  assert.equal((await call('POST', '/appointments', { tenant: T, token: tok.client, body })).status, 201);
  const r = await call('POST', '/appointments', { tenant: T, token: tok.counter, body: { ...body, new_client: { name: 'Walk In', phone: '842222222' } } });
  assert.equal(r.status, 409);
  // Without a free professional ("sem preferência") it is also rejected (only one professional exists).
  const r2 = await call('POST', '/appointments', { tenant: T, token: tok.counter, body: { service_id: services[0].id, start_at: `${openDay(4)}T10:30`, new_client: { name: 'Walk In', phone: '842222222' } } });
  assert.equal(r2.status, 409);
});

test('counter books a walk-in; client later registers and keeps the history', async () => {
  const r = await call('POST', '/appointments', { tenant: T, token: tok.counter, body: { service_id: services[1].id, start_at: `${openDay(5)}T11:00`, new_client: { name: 'Dona Ana', phone: '84 333 3333' } } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'confirmado');
  assert.equal(r.body.channel, 'balcao');
  const reg = await call('POST', '/auth/register', { tenant: T, body: { name: 'Ana', phone: '843333333', password: 'segredo1' } });
  assert.equal(reg.status, 201);
  const t = await idToken(reg.body.token);
  const mine = await call('GET', '/appointments', { tenant: T, token: t });
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].internal_notes, undefined);
  // The counter cannot open client cards or change appointments
  assert.equal((await call('GET', `/clients/${r.body.client_id}`, { tenant: T, token: tok.counter })).status, 403);
  assert.equal((await call('PATCH', `/appointments/${r.body.id}`, { tenant: T, token: tok.counter, body: { status: 'concluido' } })).status, 404);
});

test('promotions lower the booked price', async () => {
  const svc = services[2];
  const p = await call('POST', '/promotions', { tenant: T, token: tok.admin, body: { name: 'Natal', type: 'percent', value: 20, service_ids: [svc.id], active: true } });
  assert.equal(p.status, 201);
  const q = await call('GET', `/quote?service_id=${svc.id}&date=${openDay(6)}`, { tenant: T, token: tok.client });
  assert.equal(q.body.price, svc.price * 0.8);
  const r = await call('POST', '/appointments', { tenant: T, token: tok.client, body: { service_id: svc.id, start_at: `${openDay(6)}T14:00` } });
  assert.equal(r.body.price, svc.price * 0.8);
  assert.equal(r.body.promotion_name, 'Natal');
  assert.equal((await call('POST', '/promotions', { tenant: T, token: tok.manager, body: { name: 'x', type: 'fixed', value: 1 } })).status, 403);
});

test('completing gives points, gift card pays, assessment is recorded', async () => {
  const svc = services.find((s) => s.price >= 1000);
  const a = (await call('POST', '/appointments', { tenant: T, token: tok.client, body: { service_id: svc.id, start_at: `${openDay(8)}T15:00` } })).body;
  const g = await call('POST', '/gift-cards', { tenant: T, token: tok.manager, body: { value: svc.price + 100, recipient_phone: '841111111' } });
  assert.equal(g.status, 201);
  const mineCards = await call('GET', '/gift-cards', { tenant: T, token: tok.client });
  assert.equal(mineCards.body.length, 1);
  // Not enough balance on a wrong code
  const bad = await call('PATCH', `/appointments/${a.id}`, { tenant: T, token: tok.manager, body: { status: 'concluido', payment_method: 'Vale-oferta', gift_card_code: 'NOPE' } });
  assert.equal(bad.status, 400);
  const done = await call('PATCH', `/appointments/${a.id}`, { tenant: T, token: tok.manager, body: { status: 'concluido', payment_method: 'Vale-oferta', gift_card_code: g.body.code } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  let card = (await call('GET', `/gift-cards/${g.body.code}`, { tenant: T, token: tok.manager })).body;
  assert.equal(card.balance, 100);
  const me = (await call('GET', '/auth/me', { tenant: T, token: tok.client })).body;
  assert.equal(me.points, Math.floor(svc.price * 0.01));
  // Reverting refunds the gift card and removes the points
  await call('PATCH', `/appointments/${a.id}`, { tenant: T, token: tok.manager, body: { status: 'em_atendimento' } });
  card = (await call('GET', `/gift-cards/${g.body.code}`, { tenant: T, token: tok.manager })).body;
  assert.equal(card.balance, svc.price + 100);
  assert.equal((await call('GET', '/auth/me', { tenant: T, token: tok.client })).body.points, 0);
  await call('PATCH', `/appointments/${a.id}`, { tenant: T, token: tok.manager, body: { status: 'concluido', payment_method: 'M-Pesa' } });
  const rate = await call('POST', `/appointments/${a.id}/rate`, { tenant: T, token: tok.client, body: { rating: 5, review: 'Top', answers: { atendimento: 5, limpeza: 4 } } });
  assert.equal(rate.status, 200);
  assert.equal((await call('POST', `/appointments/${a.id}/rate`, { tenant: T, token: tok.client, body: { rating: 1 } })).status, 400);
  const rep = await call('GET', `/reports?from=${today('Africa/Maputo')}&to=${addDays(today('Africa/Maputo'), 30)}`, { tenant: T, token: tok.admin });
  assert.equal(rep.status, 200);
  assert.equal(rep.body.assessment.find((x) => x.id === 'limpeza').avg, 4);
  assert.equal((await call('GET', '/reports', { tenant: T, token: tok.manager })).status, 403);
});

test('loyalty rewards are redeemed with points', async () => {
  const rw = await call('POST', '/rewards', { tenant: T, token: tok.admin, body: { name: 'Brinde', points_cost: 5, active: true } });
  const client = (await call('GET', '/clients?q=cliente um', { tenant: T, token: tok.manager })).body[0];
  const r = await call('POST', `/clients/${client.id}/redeem`, { tenant: T, token: tok.manager, body: { reward_id: rw.body.id } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.points, client.points - 5);
});

test('salon admin edits settings, branding and assessment; manager cannot', async () => {
  assert.equal((await call('PUT', '/settings', { tenant: T, token: tok.manager, body: { currency: 'USD' } })).status, 403);
  const s = await call('PUT', '/settings', { tenant: T, token: tok.admin, body: { currency: 'MZN', open_time: '07:00', close_time: '20:00' } });
  assert.equal(s.status, 200);
  const b = await call('PUT', '/branding', { tenant: T, token: tok.admin, body: { primary_color: '#aa3366', logo: 'data:image/png;base64,iVBORw0KGgo=' } });
  assert.equal(b.status, 200);
  assert.equal((await call('PUT', '/branding', { tenant: T, token: tok.admin, body: { primary_color: 'red' } })).status, 400);
  const q = await call('PUT', '/assessment', { tenant: T, token: tok.admin, body: { enabled: true, questions: [{ label: 'Simpatia', type: 'stars' }] } });
  assert.equal(q.body.questions[0].id, 'q1');
  const pub = (await call('GET', `/public/tenants/${T}`)).body;
  assert.equal(pub.settings.currency, 'MZN');
  assert.equal(pub.branding.primary_color, '#aa3366');
});

test('tenants are isolated', async () => {
  const r = await call('GET', '/appointments', { tenant: T2, token: tok.client });
  assert.equal(r.status, 403);
  assert.equal((await call('GET', '/clients', { tenant: T2, token: tok.admin })).status, 403);
});

test('platform admin manages salons and domains', async () => {
  const l = await call('POST', '/platform/login', { body: { email: 'root@test.dev', password: 'rootroot1' } });
  assert.equal(l.status, 200);
  const st = await idToken(l.body.token);
  assert.equal((await call('GET', '/platform/tenants', { token: tok.admin })).status, 403);
  const cfg = await call('PUT', '/platform/config', { token: st, body: { base_domain: 'stayplus.co.mz', allow_self_signup: true } });
  assert.equal(cfg.body.base_domain, 'stayplus.co.mz');
  assert.equal((await call('GET', '/public/resolve?host=salao-teste.stayplus.co.mz')).body.id, T);
  const d = await call('POST', '/platform/domains', { token: st, body: { host: 'www.salaoteste.co.mz', tenant_id: T } });
  assert.equal(d.status, 201);
  assert.equal((await call('GET', '/public/resolve?host=www.salaoteste.co.mz')).body.id, T);
  const n = await call('POST', '/platform/tenants', { token: st, body: { name: 'Beleza Nova', owner: { name: 'B', phone: '845555555', password: 'beleza1' } } });
  assert.equal(n.status, 201);
  assert.equal(n.body.tenant_id, 'beleza-nova');
  await call('PUT', '/platform/tenants/beleza-nova', { token: st, body: { status: 'suspended' } });
  // Cached tenant in this process is invalidated on update
  assert.equal((await call('GET', '/services', { tenant: 'beleza-nova' })).status, 403);
  const signup = await call('POST', '/public/signup', { body: { salon_name: 'Self Salon', owner_name: 'S', phone: '846666666', password: 'selfself' } });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.tenant_id, 'self-salon');
});

test('plans: basic salon keeps the system theme and is limited; paying an invoice upgrades it', async () => {
  const st = await idToken((await call('POST', '/platform/login', { body: { email: 'root@test.dev', password: 'rootroot1' } })).body.token);
  const cfg = (await call('GET', '/platform/config', { token: st })).body;
  assert.equal(cfg.plans.premium.setup_fee, 15000);
  assert.ok(cfg.plans.basic.annual_fee > 0 && cfg.plans.basic.annual_fee < cfg.plans.professional.annual_fee);

  const B = 'basico';
  await createTenant({ slug: B, name: 'Básico', plan: 'basic', owner: { name: 'B', phone: '847000000', password: 'basico1' } });
  const adm = await login(B, '847000000', 'basico1');
  const pub = (await call('GET', `/public/tenants/${B}`)).body;
  assert.equal(pub.branding.primary_color, cfg.branding.primary_color); // system theme
  assert.equal(pub.plan.key, 'basic');
  // Logo allowed, colors not
  assert.equal((await call('PUT', '/branding', { tenant: B, token: adm, body: { logo: 'data:image/png;base64,iVBORw0KGgo=' } })).status, 200);
  assert.equal((await call('PUT', '/branding', { tenant: B, token: adm, body: { primary_color: '#112233' } })).status, 402);
  assert.equal((await call('POST', '/promotions', { tenant: B, token: adm, body: { name: 'X', type: 'percent', value: 10 } })).status, 402);
  assert.equal((await call('POST', '/gift-cards', { tenant: B, token: adm, body: { value: 100 } })).status, 402);
  assert.equal((await call('PUT', '/assessment', { tenant: B, token: adm, body: { questions: [] } })).status, 402);
  assert.equal((await call('GET', '/reports?from=2026-01-01&to=2026-12-31', { tenant: B, token: adm })).body.limited, true);
  // Limit: 2 professionals (1 created by the starter catalog)
  assert.equal((await call('POST', '/professionals', { tenant: B, token: adm, body: { name: 'P2' } })).status, 201);
  assert.equal((await call('POST', '/professionals', { tenant: B, token: adm, body: { name: 'P3' } })).status, 402);

  // Salon asks for an upgrade; billing page shows plan status
  const bill = (await call('GET', '/billing', { tenant: B, token: adm })).body;
  assert.equal(bill.plan.billing_status, 'unpaid');
  await call('POST', '/billing/upgrade', { tenant: B, token: adm, body: { plan: 'professional', note: 'Queremos promoções' } });
  const list = (await call('GET', '/platform/tenants', { token: st })).body;
  assert.equal(list.find((t) => t.id === B).upgrade_request.plan, 'professional');

  // Platform invoices the professional plan and records payment -> plan active for a year
  const inv = await call('POST', '/platform/invoices', { token: st, body: { tenant_id: B, plan: 'professional', kind: 'annual' } });
  assert.equal(inv.status, 201);
  const paid = await call('PUT', `/platform/invoices/${inv.body.id}`, { token: st, body: { status: 'paid', payment_method: 'M-Pesa' } });
  assert.equal(paid.body.amount, cfg.plans.professional.annual_fee);
  const after = (await call('GET', '/billing', { tenant: B, token: adm })).body;
  assert.equal(after.plan.base, 'professional');
  assert.equal(after.plan.billing_status, 'active');
  assert.equal(after.invoices[0].status, 'paid');
  assert.equal((await call('PUT', '/branding', { tenant: B, token: adm, body: { primary_color: '#112233', font: 'classic' } })).status, 200);
  assert.equal((await call('GET', `/public/tenants/${B}`)).body.branding.primary_color, '#112233');
  // Reset to the system theme
  await call('PUT', '/branding', { tenant: B, token: adm, body: { reset: true } });
  assert.equal((await call('GET', `/public/tenants/${B}`)).body.branding.primary_color, cfg.branding.primary_color);
  // Premium setup invoice
  const pi = await call('POST', '/platform/invoices', { token: st, body: { tenant_id: B, plan: 'premium', kind: 'setup' } });
  const pp = await call('PUT', `/platform/invoices/${pi.body.id}`, { token: st, body: { status: 'paid' } });
  assert.equal(pp.body.amount, 15000);
  assert.equal((await call('PUT', '/domain', { tenant: B, token: adm, body: { custom_domain: 'basico.co.mz' } })).status, 200);
});

test('notifications: inbox, push devices, reminders and announcements', async () => {
  const { sent } = require('../src/notify');
  const { runJobs } = require('../src/jobs');
  const inbox = async (token) => (await call('GET', '/notifications', { tenant: T, token })).body;
  // Client registers a device; staff registers too
  assert.equal((await call('POST', '/push-tokens', { tenant: T, token: tok.client, body: { token: 'fake-device-token-client-0123456789', platform: 'android' } })).status, 201);
  await call('POST', '/push-tokens', { tenant: T, token: tok.manager, body: { token: 'fake-device-token-manager-0123456789', platform: 'web' } });
  // Client books in the app -> staff alert (inbox + push)
  const before = sent.length;
  const day = openDay(2);
  const r = await call('POST', '/appointments', { tenant: T, token: tok.client, body: { service_id: services[0].id, start_at: `${day}T16:00` } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const mgr = await inbox(tok.manager);
  assert.ok(mgr.items.some((n) => n.type === 'booking' && n.body.includes('Cliente Um')));
  assert.ok(sent.slice(before).some((m) => m.title.includes('pedido') || m.title.includes('marcação')));
  // Staff confirms -> client alert
  await call('PATCH', `/appointments/${r.body.id}`, { tenant: T, token: tok.manager, body: { status: 'confirmado' } });
  let cl = await inbox(tok.client);
  assert.ok(cl.items.some((n) => n.title.startsWith('Marcação confirmada')));
  assert.ok(cl.unread >= 1);
  // Reminder job: 24 h before (run the job as if it were 20 h before the booking)
  const at = new Date(Date.parse(`${day}T16:00:00+02:00`) - 20 * 3600e3);
  const j = await runJobs(at);
  assert.ok(j.reminders >= 1, JSON.stringify(j));
  cl = await inbox(tok.client);
  assert.ok(cl.items.some((n) => n.type === 'reminder'));
  assert.equal((await runJobs(at)).reminders, 0); // sent only once
  // Promotion announcement reaches the client inbox, once per day
  const p = await call('POST', '/promotions', { tenant: T, token: tok.admin, body: { name: 'Semana do cabelo', type: 'percent', value: 10 } });
  const a1 = await call('POST', `/promotions/${p.body.id}/announce`, { tenant: T, token: tok.admin });
  assert.equal(a1.status, 200);
  assert.ok(a1.body.devices >= 1);
  assert.equal((await call('POST', `/promotions/${p.body.id}/announce`, { tenant: T, token: tok.admin })).status, 429);
  cl = await inbox(tok.client);
  assert.ok(cl.items.some((n) => n.broadcast && n.title.includes('Semana do cabelo')));
  // Mark all read; preferences
  await call('POST', '/notifications/read', { tenant: T, token: tok.client, body: { all: true } });
  assert.equal((await inbox(tok.client)).unread, 0);
  const pr = await call('PUT', '/notifications/prefs', { tenant: T, token: tok.client, body: { promos: false } });
  assert.equal(pr.body.promos, false);
  assert.equal((await call('GET', '/auth/me', { tenant: T, token: tok.client })).body.notify_prefs.promos, false);
  // Other users can't read someone else's alert
  const foreign = mgr.items[0].id;
  assert.equal((await call('POST', '/notifications/read', { tenant: T, token: tok.client, body: { id: foreign } })).status, 404);
});
