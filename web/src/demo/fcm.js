// Offline demo stand-in for '@capacitor-firebase/messaging': no push service; alerts stay in the 🔔 inbox.
const off = async () => ({ receive: 'denied' });
export const FirebaseMessaging = {
  isSupported: async () => ({ isSupported: false }),
  checkPermissions: off, requestPermissions: off,
  getToken: async () => ({ token: '' }), deleteToken: async () => {},
  addListener: async () => ({ remove: () => {} }), removeAllListeners: async () => {},
  createChannel: async () => {},
};
