// Offline demo backend: the real API (functions/src) running inside the app on the on-phone store.
// Built by demo/build.mjs into src/demo/backend.gen.js (esbuild, browser target).
const store = require('./shims/store.cjs');
const express = require('express'); // the demo shim (aliased at build time)
const app = require('../../functions/src/app');
const { hash } = require('../../functions/src/auth');
const { createTenant } = require('../../functions/src/provision');
const { DEFAULT_PLATFORM, invalidatePlatform } = require('../../functions/src/tenant');
const { seedDemo } = require('../../functions/scripts/demo');
const { runJobs } = require('../../functions/src/jobs');

/** Test accounts shown on the demo login screen. */
const ACCOUNTS = {
  salon: 'demo',
  admin: { phone: '840000000', password: 'admin123' },
  counter: { phone: 'balcao', password: 'balcao123' },
  client: { phone: '841000000', password: 'cliente123' },
  platform: { email: 'admin@stayplus.local', password: 'superadmin123' },
};

/** First run: platform settings, platform admin and the demo salon "Stay+ Salon" with sample data. */
async function seed() {
  const { db } = require('../../functions/src/firebase');
  await db.collection('platform').doc('config').set({ ...DEFAULT_PLATFORM });
  await db.collection('platform_admins').add({ name: 'Administração da plataforma', email: ACCOUNTS.platform.email, password_hash: hash(ACCOUNTS.platform.password), active: true });
  await createTenant({
    slug: ACCOUNTS.salon, name: 'Stay+ Salon', plan: 'professional',
    owner: { name: 'Administração', phone: ACCOUNTS.admin.phone, password: ACCOUNTS.admin.password, email: '' },
    counterPassword: ACCOUNTS.counter.password,
  });
  await seedDemo(ACCOUNTS.salon);
}

let ready = null;
/** Loads saved demo data (or creates it), then runs the scheduled jobs now and every 15 minutes. */
function init() {
  ready ||= (async () => {
    if (!store.load()) await seed();
    const jobs = () => runJobs().catch((e) => console.warn('demo jobs', e));
    jobs();
    setInterval(jobs, 15 * 60 * 1000);
  })();
  return ready;
}

/** Handles one API request: { method, url, headers, body (object) } -> { status, headers, body }. */
async function handle(request) {
  await init();
  return express.dispatch(app, request);
}

/** Erases the demo data; the next start creates it again. */
function reset() { store.reset(); invalidatePlatform(); ready = null; }

module.exports = { init, handle, reset, watch: store.watch, readDoc: store.readDoc, ACCOUNTS };
