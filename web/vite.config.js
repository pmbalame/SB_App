import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local development: `firebase emulators:start` serves the API at the functions emulator;
// the dev server proxies /api there (same path the Hosting rewrite uses in production).
const project = process.env.VITE_FIREBASE_PROJECT || 'demo-stayplus';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': `http://127.0.0.1:5001/${project}/europe-west1/api`,
    },
  },
  build: { chunkSizeWarningLimit: 1200 },
});
