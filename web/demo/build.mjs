// Builds the offline demo backend (functions/src + demo shims) into src/demo/backend.gen.js.
// Run by `npm run build:demo` before the Vite build.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({
  entryPoints: [here('./entry.cjs')],
  outfile: here('../src/demo/backend.gen.js'),
  bundle: true, format: 'esm', platform: 'browser', target: 'es2020', legalComments: 'none',
  alias: {
    express: here('./shims/express.cjs'),
    cors: here('./shims/cors.cjs'),
    crypto: here('./shims/crypto.cjs'),
    'firebase-admin/app': here('./shims/firebase-admin-app.cjs'),
    'firebase-admin/firestore': here('./shims/firebase-admin-firestore.cjs'),
    'firebase-admin/auth': here('./shims/firebase-admin-auth.cjs'),
    'firebase-admin/messaging': here('./shims/firebase-admin-messaging.cjs'),
  },
  // Node globals the server code expects (demo project id = no real push).
  banner: { js: "var process = { env: { GCLOUD_PROJECT: 'demo-stayplus', NODE_ENV: 'production' }, argv: [] };\nvar Buffer = { from: (s) => ({ toString: () => btoa(unescape(encodeURIComponent(String(s)))) }) };" },
  logLevel: 'warning',
});
console.log('demo backend built');
