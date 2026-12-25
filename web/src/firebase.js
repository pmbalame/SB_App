// Firebase client (Auth for sessions, Firestore only to listen to "pulse" docs for real-time refresh).
// Config source, in order: VITE_FIREBASE_CONFIG (JSON, used by the Android build) or
// /__/firebase/init.json, which Firebase Hosting serves automatically for the web version.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const USE_EMULATORS = import.meta.env.VITE_USE_EMULATORS === 'true';
let ready = null;

/** Loads the web config (build-time JSON, emulator demo config or Hosting's init.json). */
async function loadConfig() {
  if (import.meta.env.VITE_DEMO === 'true') return {}; // offline demo: no Firebase project
  if (import.meta.env.VITE_FIREBASE_CONFIG) return JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG);
  if (USE_EMULATORS) return { apiKey: 'demo-key', projectId: import.meta.env.VITE_FIREBASE_PROJECT || 'demo-stayplus', authDomain: 'localhost' };
  const res = await fetch('/__/firebase/init.json');
  if (!res.ok) throw new Error('Firebase config not found');
  return res.json();
}

/**
 * Initializes Firebase once and returns { auth, db }.
 * initializeAuth with IndexedDB persistence works inside the Android WebView (no popup resolver).
 */
export function firebase() {
  ready ||= loadConfig().then((cfg) => {
    const app = initializeApp(cfg);
    const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
    const db = getFirestore(app);
    if (USE_EMULATORS) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    return { auth, db };
  });
  return ready;
}
