// Cloud Functions entry point. Firebase Hosting rewrites /api/** to this "api" function
// (see firebase.json), so the web app and the Android app use https://<site>/api/...
// To change the region, update it here AND in firebase.json ("rewrites").
const { onRequest } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');

setGlobalOptions({ region: 'europe-west1', maxInstances: 10 });

exports.api = onRequest({ memory: '512MiB', timeoutSeconds: 60, concurrency: 80 }, require('./src/app'));
