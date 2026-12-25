// Offline demo stand-in for 'firebase/app'.
export const initializeApp = (cfg) => ({ options: cfg || {} });
export const getApps = () => [];
export const getApp = () => ({ options: {} });
