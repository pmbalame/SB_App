// One-off setup of a Firebase project (or the local emulator):
//   - creates the first platform super admin
//   - writes the platform configuration
//   - creates the first salon (default: Lina Romana Estética) with its admin and counter accounts
//
// Production:  GOOGLE_APPLICATION_CREDENTIALS=key.json GCLOUD_PROJECT=<project-id> node scripts/bootstrap.js
// Emulator:    FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-sbapp node scripts/bootstrap.js --demo
//
// Values come from environment variables (see README "First deployment").
const { db } = require('../src/firebase');
const { hash } = require('../src/auth');
const { createTenant } = require('../src/provision');
const { DEFAULT_PLATFORM } = require('../src/tenant');
const { seedDemo } = require('./demo');

const env = (k, d) => process.env[k] || d;

/** Creates the super admin (if missing), platform config, and the first salon (if missing). */
async function main() {
  const email = env('SUPERADMIN_EMAIL', 'admin@sbapp.local').toLowerCase();
  const exists = await db.collection('platform_admins').where('email', '==', email).limit(1).get();
  if (exists.empty) {
    const pw = env('SUPERADMIN_PASSWORD', 'superadmin123');
    await db.collection('platform_admins').add({ name: 'Administração da plataforma', email, password_hash: hash(pw), active: true });
    console.log(`Super admin created: ${email} / ${pw}`);
  }
  const cfgRef = db.collection('platform').doc('config');
  if (!(await cfgRef.get()).exists) {
    await cfgRef.set({ ...DEFAULT_PLATFORM, app_name: env('APP_NAME', 'SB App'), base_domain: env('BASE_DOMAIN', ''), app_url: env('APP_URL', '') });
    console.log('Platform config created.');
  }
  const slug = env('TENANT_SLUG', 'lina-romana');
  if (!(await db.collection('tenants').doc(slug).get()).exists) {
    const owner = { name: 'Administração', phone: env('ADMIN_PHONE', '840000000'), password: env('ADMIN_PASSWORD', 'admin123'), email: '' };
    await createTenant({ slug, name: env('TENANT_NAME', 'Lina Romana Estética'), plan: 'pro', owner, counterPassword: env('COUNTER_PASSWORD', 'balcao123') });
    console.log(`Salon "${slug}" created. Admin: ${owner.phone} / ${owner.password} · Counter: balcao / ${env('COUNTER_PASSWORD', 'balcao123')}`);
  }
  if (process.argv.includes('--demo')) await seedDemo(slug);
  console.log('Done.');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
