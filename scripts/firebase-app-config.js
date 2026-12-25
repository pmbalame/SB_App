#!/usr/bin/env node
// Prints (or writes) the Firebase config of the project's Web, Android or iOS app, creating the app
// in the Firebase project first if it doesn't exist. Used by the GitHub workflows to build the apps.
//   node scripts/firebase-app-config.js <project-id> web            -> one-line JSON for VITE_FIREBASE_CONFIG
//   node scripts/firebase-app-config.js <project-id> android <out>  -> google-services.json
//   node scripts/firebase-app-config.js <project-id> ios <out>      -> GoogleService-Info.plist
// Needs GOOGLE_APPLICATION_CREDENTIALS (service account) or a `firebase login` session.
const fs = require('fs');
const { execFileSync } = require('child_process');

const [project, platform = 'web', out] = process.argv.slice(2);
const APP_ID = 'com.stayplus.salon'; // Android package / iOS bundle id (see capacitor.config.json)
if (!project || !['web', 'android', 'ios'].includes(platform)) {
  console.error('usage: firebase-app-config.js <project-id> <web|android|ios> [out-file]');
  process.exit(1);
}

/** Runs a firebase CLI command with --json and returns its "result". */
function fb(...args) {
  const res = execFileSync('npx', ['--yes', 'firebase-tools', ...args, '--project', project, '--json', '--non-interactive'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const j = JSON.parse(res);
  if (j.status !== 'success') throw new Error(res);
  return j.result;
}

const P = platform.toUpperCase();
/** The app of this platform (for Android/iOS: the one with our package/bundle id). */
const find = () => fb('apps:list', P).find((a) => platform === 'web' || a.packageName === APP_ID || a.bundleId === APP_ID);
let app = find();
if (!app) {
  const extra = platform === 'android' ? ['--package-name', APP_ID] : platform === 'ios' ? ['--bundle-id', APP_ID] : [];
  fb('apps:create', P, 'Stay+ Salon', ...extra);
  app = find();
}
const r = fb('apps:sdkconfig', P, app.appId);

if (platform === 'web') {
  // Depending on the CLI version the config is in sdkConfig or inside fileContents.
  let cfg = r.sdkConfig;
  if (!cfg && r.fileContents) cfg = JSON.parse(r.fileContents.slice(r.fileContents.indexOf('{'), r.fileContents.lastIndexOf('}') + 1));
  if (!cfg?.apiKey) throw new Error('Could not read the web config');
  const json = JSON.stringify({ apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId, appId: cfg.appId, storageBucket: cfg.storageBucket, messagingSenderId: cfg.messagingSenderId });
  if (out) fs.writeFileSync(out, json); else process.stdout.write(json);
} else {
  if (!r.fileContents) throw new Error(`Could not read the ${platform} config`);
  if (out) fs.writeFileSync(out, r.fileContents); else process.stdout.write(r.fileContents);
}
