// Single firebase-admin instance shared by the whole API.
// In the emulator FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set automatically.
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

if (!getApps().length) initializeApp();

const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
const auth = getAuth();

/** Shortcut to a tenant sub-collection: col(tid, 'services') -> tenants/{tid}/services. */
const col = (tid, name) => db.collection('tenants').doc(tid).collection(name);

/** Converts a Firestore snapshot to a plain object that includes its `id`. */
const withId = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);

/** Maps a query snapshot to plain objects with ids. */
const rows = (qs) => qs.docs.map((d) => ({ id: d.id, ...d.data() }));

module.exports = { db, auth, col, withId, rows, FieldValue };
