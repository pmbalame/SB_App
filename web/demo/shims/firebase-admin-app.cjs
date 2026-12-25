// Offline demo stand-in for firebase-admin/app.
let apps = [];
module.exports = { initializeApp: () => { apps = [{}]; return apps[0]; }, getApps: () => apps };
