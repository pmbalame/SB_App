// Offline demo stand-in for 'firebase/auth': keeps the session token (from the in-app API) in
// localStorage and reports sign-in changes like Firebase Auth does.
const KEY = 'stayplus_demo_session';
const listeners = new Set();
const decode = (t) => { try { return JSON.parse(decodeURIComponent(escape(atob(t.slice(5))))); } catch { return {}; } };

const makeUser = (token) => (token ? {
  uid: decode(token).uid,
  getIdToken: async () => token,
  getIdTokenResult: async () => ({ token, claims: decode(token) }),
} : null);

const auth = { currentUser: makeUser(localStorage.getItem(KEY)) };
const notify = () => listeners.forEach((f) => f(auth.currentUser));

export const initializeAuth = () => auth;
export const getAuth = () => auth;
export const indexedDBLocalPersistence = {};
export const connectAuthEmulator = () => {};
export function onIdTokenChanged(a, cb) {
  listeners.add(cb);
  setTimeout(() => cb(auth.currentUser), 0);
  return () => listeners.delete(cb);
}
export const onAuthStateChanged = onIdTokenChanged;
export async function signInWithCustomToken(a, token) {
  localStorage.setItem(KEY, token);
  auth.currentUser = makeUser(token);
  notify();
  return { user: auth.currentUser };
}
export async function signOut() {
  localStorage.removeItem(KEY);
  auth.currentUser = null;
  notify();
}
