// Express application (also used directly by the tests). Express 5 forwards async errors
// to the error handler at the bottom, so route handlers can simply throw HttpError.
const express = require('express');
const cors = require('cors');
const { requireTenant } = require('./tenant');

const app = express();
app.disable('x-powered-by');
app.use(cors()); // the Android app (https://localhost origin) calls the API cross-origin
app.use(express.json({ limit: '1mb' })); // logos are sent as data URLs

const api = express.Router();
api.get('/health', (req, res) => res.json({ ok: true }));
api.use('/public', require('./routes/public')); // no tenant needed
api.use('/platform', require('./routes/platform')); // super admin
api.use('/v1', require('./routes/api_v1')); // data API for Power BI / DHIS2 / Primavera (API key)
// Everything below needs the "X-Tenant" header (the salon being used).
api.use(requireTenant);
api.use('/auth', require('./routes/auth'));
api.use(require('./routes/catalog'));
api.use(require('./routes/appointments'));
api.use(require('./routes/marketing'));
api.use(require('./routes/notifications'));
api.use(require('./routes/ads').router);
api.use(require('./routes/integrations'));
api.use(require('./routes/management')); // must stay last: it applies requireAuth to the rest
app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

/** Turns thrown errors into JSON: HttpError keeps its status, anything else is a logged 500. */
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erro interno do servidor.' : err.message });
});

module.exports = app;
