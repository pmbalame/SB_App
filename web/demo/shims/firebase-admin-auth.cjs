// Offline demo stand-in for firebase-admin/auth. A "token" is just the base64 of the user's claims:
// the app keeps it as its session and sends it back as the bearer token. Fine for a single-phone demo.
const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = (t) => JSON.parse(decodeURIComponent(escape(atob(t))));
module.exports = {
  getAuth: () => ({
    createCustomToken: async (uid, claims = {}) => `demo.${enc({ uid, ...claims })}`,
    verifyIdToken: async (token) => {
      if (!String(token).startsWith('demo.')) throw new Error('invalid token');
      return dec(token.slice(5));
    },
  }),
};
