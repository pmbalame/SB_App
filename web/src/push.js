// Push notifications on every platform through Firebase Cloud Messaging:
//   Android / iOS -> @capacitor-firebase/messaging (native FCM token)
//   Web (browser / installed PWA) -> same plugin with a VAPID key and our service worker (public/sw.js)
// The device token is sent to the API (POST /push-tokens) so the server can reach this device.
import { Capacitor } from '@capacitor/core';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { api } from './api';
import { firebase } from './firebase';

const native = Capacitor.isNativePlatform();
const VAPID = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';
const KEY = 'sb_push_token';
let listening = false;

/** True when this device/browser can receive push at all. */
export async function pushSupported() {
  if (native) return true;
  if (!VAPID || !('serviceWorker' in navigator) || !('Notification' in window) || !import.meta.env.PROD) return false;
  try { return (await FirebaseMessaging.isSupported()).isSupported; } catch { return false; }
}

/** Current permission: 'granted' | 'denied' | 'prompt' | 'unsupported'. */
export async function pushPermission() {
  if (!(await pushSupported())) return 'unsupported';
  try {
    const { receive } = await FirebaseMessaging.checkPermissions();
    return receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'prompt';
  } catch { return 'unsupported'; }
}

/** Gets this device's FCM token and registers it with the API for the signed-in user. */
async function register() {
  if (!native) await firebase(); // the web plugin uses the default Firebase app
  if (Capacitor.getPlatform() === 'android') {
    await FirebaseMessaging.createChannel({ id: 'alerts', name: 'Alertas e marcações', importance: 5, visibility: 1, vibration: true }).catch(() => {});
  }
  const opts = native ? {} : { vapidKey: VAPID, serviceWorkerRegistration: await navigator.serviceWorker.ready };
  const { token } = await FirebaseMessaging.getToken(opts);
  if (!token) return false;
  await api('/push-tokens', { method: 'POST', body: { token, platform: Capacitor.getPlatform() } });
  localStorage.setItem(KEY, token);
  return true;
}

/** Opens the screen a notification points to (handled by <PushNavigator/> in App.jsx). */
const openLink = (link) => link && window.dispatchEvent(new CustomEvent('sb:navigate', { detail: link }));

/** Native listeners: tapping a notification opens its screen; refreshed tokens are re-registered. */
async function listen() {
  if (listening || !native) return;
  listening = true;
  await FirebaseMessaging.addListener('notificationActionPerformed', (e) => openLink(e.notification?.data?.link));
  await FirebaseMessaging.addListener('tokenReceived', () => register().catch(() => {}));
}

/**
 * Asks for permission (must run from a tap on iOS / Safari) and registers the device.
 * Returns the resulting permission.
 */
export async function enablePush() {
  if (!(await pushSupported())) return 'unsupported';
  const { receive } = await FirebaseMessaging.requestPermissions();
  if (receive !== 'granted') return receive === 'denied' ? 'denied' : 'prompt';
  await listen();
  await register();
  return 'granted';
}

/** Called after login: registers silently when permission was already given (no prompt). */
export async function resumePush() {
  try {
    if ((await pushPermission()) !== 'granted') return;
    await listen();
    await register();
  } catch (e) { console.warn('push', e.message); }
}

/** Called on logout: this device stops receiving the user's alerts. */
export async function disablePush() {
  const token = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  try {
    if (token) await api('/push-tokens', { method: 'DELETE', body: { token } });
    if (await pushSupported()) await FirebaseMessaging.deleteToken();
  } catch { /* already signed out or offline */ }
}

// Web: the service worker asks the open page to navigate when a notification is clicked.
if (!native && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open') openLink(e.data.link); });
}
