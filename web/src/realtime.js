// Real-time refresh: listens to the salon's "pulse" documents in Firestore. The API bumps them on
// every change; each change calls the registered handlers with (event, payload).
import { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { firebase } from './firebase';

const listeners = new Set();
const statusListeners = new Set();
let unsubs = [];
let connected = false;

/** Updates the "Tempo real" indicator for every component that shows it. */
const setConn = (v) => { connected = v; statusListeners.forEach((f) => f(v)); };

/**
 * Starts listening for a signed-in user. Staff and the counter follow "staff"; clients follow
 * their own "u_<id>" doc; everyone follows "public" (branding/catalog changes).
 */
export async function connectRealtime(tenantId, user) {
  disconnectRealtime();
  if (!tenantId || !user || user.superadmin) return;
  const { db } = await firebase();
  const docs = [user.role === 'client' ? `u_${user.id}` : 'staff', 'public'];
  unsubs = docs.map((id) => {
    let first = true;
    return onSnapshot(doc(db, 'tenants', tenantId, 'pulse', id), (snap) => {
      setConn(true);
      if (first) { first = false; return; } // initial state, not a change
      const d = snap.data();
      if (d) listeners.forEach((f) => f(d.event, d.payload || {}));
    }, () => setConn(false));
  });
}

/** Stops all listeners (logout). */
export function disconnectRealtime() {
  unsubs.forEach((u) => u());
  unsubs = [];
  setConn(false);
}

/** Calls `handler(event, payload)` on each real-time event while the component is mounted. */
export function useRealtime(handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const f = (e, p) => ref.current(e, p);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
}

/** True while the real-time connection is up. */
export function useConnected() {
  const [c, setC] = useState(connected);
  useEffect(() => { statusListeners.add(setC); return () => statusListeners.delete(setC); }, []);
  return c;
}
