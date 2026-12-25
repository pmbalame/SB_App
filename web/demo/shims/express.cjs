// Offline demo: a tiny Express-compatible router so the real API routes (functions/src) run inside
// the app. Supports what the server uses: express(), express.Router(), express.json(),
// app/router.use(path?, ...handlers), get/post/put/patch/delete with ":params", async handlers
// (rejections go to the error handler, like Express 5) and 4-argument error handlers.

/** Compiles "/clients/:id" into a regex; `end` = whole path (routes) or prefix (use). */
function compile(path, end) {
  const keys = [];
  const segs = String(path || '/').replace(/\/+$/, '').split('/').map((s) => {
    if (s.startsWith(':')) { keys.push(s.slice(1)); return '([^/]+)'; }
    return s.replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
  });
  const body = segs.join('/');
  return { keys, regex: new RegExp(`^${body}${end ? '/?$' : '(?=/|$)'}`, 'i') };
}

/** Runs one handler; async rejections and throws become next(err). */
function call(fn, err, req, res, next) {
  try {
    if (err) return fn.length === 4 ? fn(err, req, res, next) : next(err);
    if (fn.length === 4) return next();
    const r = fn(req, res, next);
    if (r && typeof r.then === 'function') r.then(undefined, (e) => next(e || new Error('Rejected')));
  } catch (e) {
    next(e);
  }
  return undefined;
}

function Router() {
  const stack = [];
  function router(req, res, out) { router.handle(req, res, out); }

  router.handle = (req, res, out) => {
    let idx = 0;
    const basePath = req.path;
    const baseParams = req.params || {};
    const next = (err) => {
      req.path = basePath;
      if (err === 'route') err = undefined;
      if (err === 'router') return out();
      while (idx < stack.length) {
        const L = stack[idx++];
        if (L.method && L.method !== req.method) continue;
        if (L.method && err) continue; // routes don't handle errors here
        const m = L.regex.exec(basePath);
        if (!m) continue;
        req.params = { ...baseParams };
        L.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(m[i + 1]); });
        if (!L.method && m[0]) req.path = basePath.slice(m[0].length) || '/';
        return call(L.handle, err, req, res, next);
      }
      return out(err);
    };
    next();
  };

  /** Route with one or more handlers (middlewares then the final handler). */
  const route = (method) => (path, ...fns) => {
    const { keys, regex } = compile(path, true);
    const handle = (req, res, next) => {
      let i = 0;
      const step = (err) => {
        if (err) return next(err);
        if (i >= fns.length) return next();
        return call(fns[i++], undefined, req, res, step);
      };
      step();
    };
    stack.push({ method, keys, regex, handle });
    return router;
  };
  ['get', 'post', 'put', 'patch', 'delete'].forEach((m) => { router[m] = route(m.toUpperCase()); });
  router.use = (...args) => {
    const path = typeof args[0] === 'string' ? args.shift() : '/';
    const { keys, regex } = compile(path, false);
    args.flat().forEach((handle) => stack.push({ method: null, keys, regex, handle }));
    return router;
  };
  return router;
}

function express() {
  const app = Router();
  app.disable = () => app;
  app.set = () => app;
  return app;
}
express.Router = Router;
express.json = () => (req, res, next) => next(); // bodies arrive already parsed

/**
 * Runs a request through an app: returns { status, headers, body } (body = string).
 * `request` = { method, url, headers, body }.
 */
express.dispatch = (app, request) => new Promise((resolve) => {
  const u = new URL(request.url, 'http://local');
  const query = {};
  u.searchParams.forEach((v, k) => {
    if (k in query) query[k] = [].concat(query[k], v); else query[k] = v;
  });
  const headers = Object.fromEntries(Object.entries(request.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const req = {
    method: (request.method || 'GET').toUpperCase(), url: u.pathname + u.search, originalUrl: u.pathname + u.search,
    path: u.pathname, query, headers, body: request.body ?? {}, params: {}, hostname: 'localhost', ip: '127.0.0.1',
    get: (n) => headers[String(n).toLowerCase()], header: (n) => headers[String(n).toLowerCase()],
  };
  let done = false;
  const res = {
    statusCode: 200, headers: {},
    status(c) { this.statusCode = c; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.headers, k); else this.headers[k.toLowerCase()] = String(v); return this; },
    setHeader(k, v) { return this.set(k, v); },
    header(k, v) { return this.set(k, v); },
    get(k) { return this.headers[k.toLowerCase()]; },
    type(t) { return this.set('content-type', t); },
    json(o) { this.set('content-type', 'application/json'); return this.end(JSON.stringify(o)); },
    send(b) {
      if (b !== null && typeof b === 'object') return this.json(b);
      if (!this.headers['content-type']) this.set('content-type', 'text/html; charset=utf-8');
      return this.end(b == null ? '' : String(b));
    },
    end(b) { if (!done) { done = true; resolve({ status: this.statusCode, headers: this.headers, body: b ?? '' }); } return this; },
  };
  app.handle(req, res, (err) => {
    if (err) res.status(err.status || 500).json({ error: err.message || 'Erro interno.' });
    else res.status(404).json({ error: 'Rota não encontrada.' });
  });
});

module.exports = express;
