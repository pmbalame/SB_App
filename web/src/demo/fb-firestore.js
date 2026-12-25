// Offline demo stand-in for 'firebase/firestore': the app only listens to "pulse" documents for
// live refresh; here they are watched directly in the in-app store.
import backend from './backend.gen.js';

export const getFirestore = () => ({});
export const connectFirestoreEmulator = () => {};
export const doc = (db, ...path) => ({ path: path.join('/') });
export function onSnapshot(ref, next) {
  const snap = (d) => ({ exists: () => d !== undefined, data: () => d });
  setTimeout(() => next(snap(backend.readDoc(ref.path))), 0);
  return backend.watch(ref.path, (d) => next(snap(d)));
}
