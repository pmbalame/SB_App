// Offline demo stand-in for firebase-admin/firestore (backed by the on-phone store).
const { db, FieldValue } = require('./store.cjs');
module.exports = { getFirestore: () => db, FieldValue };
