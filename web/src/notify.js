import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const native = Capacitor.isNativePlatform();
let toastFn = () => {};
export const registerToast = (f) => { toastFn = f; };

export async function askNotificationPermission() {
  try {
    if (native) await LocalNotifications.requestPermissions();
    else if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch { /* sem suporte */ }
}

/** Mostra aviso dentro da app e, se a app estiver em segundo plano, uma notificação do sistema. */
export function notify(title, body) {
  toastFn(title, body);
  try {
    if (native) {
      LocalNotifications.schedule({ notifications: [{ id: Date.now() % 2147483647, title, body }] });
    } else if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/logo-192.png' });
    }
  } catch { /* ignorar */ }
}

export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.15;
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.start(t); o.stop(t + 0.4);
    });
  } catch { /* ignorar */ }
}
