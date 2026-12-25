import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local development: `firebase emulators:start` serves the API at the functions emulator;
// the dev server proxies /api there (same path the Hosting rewrite uses in production).
const project = process.env.VITE_FIREBASE_PROJECT || 'demo-stayplus';
// Offline demo build (npm run build:demo): Firebase client modules are replaced by in-app stand-ins.
const demo = process.env.VITE_DEMO === 'true';
const r = (p) => new URL(p, import.meta.url).pathname;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: demo ? {
      'firebase/app': r('./src/demo/fb-app.js'),
      'firebase/auth': r('./src/demo/fb-auth.js'),
      'firebase/firestore': r('./src/demo/fb-firestore.js'),
      '@capacitor-firebase/messaging': r('./src/demo/fcm.js'),
    } : {},
  },
  server: {
    proxy: {
      '/api': `http://127.0.0.1:5001/${project}/europe-west1/api`,
    },
  },
  build: { chunkSizeWarningLimit: 1200 },
});
