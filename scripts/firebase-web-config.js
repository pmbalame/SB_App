#!/usr/bin/env node
// Prints the Firebase *web* config of a project as one-line JSON (used to build the Android app).
// Creates a Web App in the project first if it has none.
// Usage: node scripts/firebase-web-config.js <project-id>   (needs GOOGLE_APPLICATION_CREDENTIALS or `firebase login`)
const { execFileSync } = require('child_process');

const project = process.argv[2];
if (!project) { console.error('usage: firebase-web-config.js <project-id>'); process.exit(1); }

/** Runs a firebase CLI command with --json and returns its "result". */
function fb(...args) {
  const out = execFileSync('npx', ['--yes', 'firebase-tools', ...args, '--project', project, '--json', '--non-interactive'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const j = JSON.parse(out);
  if (j.status !== 'success') throw new Error(out);
  return j.result;
}

let apps = fb('apps:list', 'WEB');
if (!apps.length) {
  fb('apps:create', 'WEB', 'stayplus-salon-web');
  apps = fb('apps:list', 'WEB');
}
const r = fb('apps:sdkconfig', 'WEB', apps[0].appId);
// Depending on the CLI version the config is in sdkConfig or inside fileContents.
let cfg = r.sdkConfig;
if (!cfg && r.fileContents) cfg = JSON.parse(r.fileContents.slice(r.fileContents.indexOf('{'), r.fileContents.lastIndexOf('}') + 1));
if (!cfg?.apiKey) throw new Error('Could not read the web config');
process.stdout.write(JSON.stringify({ apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId, appId: cfg.appId, storageBucket: cfg.storageBucket, messagingSenderId: cfg.messagingSenderId }));
