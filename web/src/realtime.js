import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL, getToken } from './api';

let socket = null;
const listeners = new Set();
const statusListeners = new Set();
let connected = false;

export function connectRealtime() {
  if (socket || !getToken()) return;
  socket = io(API_URL || undefined, { auth: { token: getToken() }, transports: ['websocket', 'polling'] });
  const setConn = (v) => { connected = v; statusListeners.forEach((f) => f(v)); };
  socket.on('connect', () => setConn(true));
  socket.on('disconnect', () => setConn(false));
  socket.onAny((event, payload) => listeners.forEach((f) => f(event, payload)));
}
export function disconnectRealtime() {
  socket?.disconnect();
  socket = null;
  connected = false;
  statusListeners.forEach((f) => f(false));
}

/** Chama `handler(event, payload)` em cada evento recebido do servidor. */
export function useRealtime(handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const f = (e, p) => ref.current(e, p);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
}
export function useConnected() {
  const [c, setC] = useState(connected);
  useEffect(() => { statusListeners.add(setC); return () => statusListeners.delete(setC); }, []);
  return c;
}
