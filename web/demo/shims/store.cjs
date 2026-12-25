// Offline demo: a small in-memory Firestore that lives on the phone and is saved in localStorage.
// It implements the subset of the firebase-admin Firestore API the server code uses
// (collections, docs, where/orderBy/limit, transactions, batches, FieldValue helpers), so the real
// API routes run unchanged inside the app.

const KEY = 'stayplus_demo_db_v1';
const cols = new Map(); // collection path -> Map(id -> data)
const watchers = new Map(); // doc path -> Set(callback)
let saveTimer = null;

// ---------- persistence ----------

/** Loads the saved database; returns false when there is none (first run). */
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    Object.entries(obj).forEach(([c, docs]) => cols.set(c, new Map(Object.entries(docs))));
    return true;
  } catch {
    return false;
  }
}

/** Saves the database shortly after changes (batched). */
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const obj = {};
    cols.forEach((m, c) => { if (m.size) obj[c] = Object.fromEntries(m); });
    try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) { console.warn('demo save failed', e); }
  }, 300);
}

/** Deletes all demo data (used by "Repor dados de demonstração"). */
function reset() { cols.clear(); localStorage.removeItem(KEY); }

// ---------- helpers ----------

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
let counter = 0;
const autoId = () => {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 20; i += 1) s += c[Math.floor(Math.random() * c.length)];
  counter += 1;
  return s;
};

/** Sentinel values (FieldValue.increment etc.). */
class Sentinel { constructor(op, value) { this.op = op; this.value = value; } }
const FieldValue = {
  increment: (n) => new Sentinel('inc', n),
  arrayUnion: (...v) => new Sentinel('union', v),
  arrayRemove: (...v) => new Sentinel('remove', v),
  delete: () => new Sentinel('delete'),
  serverTimestamp: () => new Sentinel('now'),
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Applies a sentinel to the current value of a field. */
function resolve(cur, v) {
  if (!(v instanceof Sentinel)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out = {};
      Object.entries(v).forEach(([k, x]) => { if (x !== undefined) out[k] = resolve(undefined, x); });
      return out;
    }
    return clone(v);
  }
  switch (v.op) {
    case 'inc': return (Number(cur) || 0) + v.value;
    case 'union': return [...(Array.isArray(cur) ? cur : []), ...v.value.filter((x) => !(cur || []).some((y) => same(x, y)))].map(clone);
    case 'remove': return (Array.isArray(cur) ? cur : []).filter((x) => !v.value.some((y) => same(x, y)));
    case 'now': return new Date().toISOString();
    default: return undefined;
  }
}

/** Sets a dotted path ("credits.balance") inside an object. */
function setPath(obj, path, v) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
    o = o[parts[i]];
  }
  const last = parts[parts.length - 1];
  if (v instanceof Sentinel && v.op === 'delete') delete o[last];
  else {
    const r = resolve(o[last], v);
    if (r === undefined) delete o[last]; else o[last] = r;
  }
}

/** Deep merge for set(..., { merge: true }). */
function merge(target, src) {
  Object.entries(src).forEach(([k, v]) => {
    if (v === undefined) return;
    if (v instanceof Sentinel) { setPath(target, k, v); return; }
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) merge(target[k], v);
    else target[k] = resolve(undefined, v);
  });
}

const getField = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

// ---------- raw operations ----------

function colMap(path, create) {
  let m = cols.get(path);
  if (!m && create) { m = new Map(); cols.set(path, m); }
  return m;
}
const split = (docPath) => { const i = docPath.lastIndexOf('/'); return [docPath.slice(0, i), docPath.slice(i + 1)]; };
const readDoc = (docPath) => { const [c, id] = split(docPath); return clone(colMap(c)?.get(id)); };

/** Notifies listeners of a document (used by the app's real-time "pulse" listeners). */
function emit(docPath) {
  const ws = watchers.get(docPath);
  if (ws) { const d = readDoc(docPath); setTimeout(() => ws.forEach((f) => f(d)), 0); }
}

function writeDoc(docPath, data) {
  const [c, id] = split(docPath);
  if (data === null) colMap(c)?.delete(id); else colMap(c, true).set(id, data);
  scheduleSave();
  emit(docPath);
}

function doSet(path, data, opts = {}) {
  const cur = readDoc(path);
  if (opts.merge && cur) { merge(cur, data); writeDoc(path, cur); return; }
  const fresh = {};
  merge(fresh, data);
  writeDoc(path, fresh);
}
function doUpdate(path, data) {
  const cur = readDoc(path);
  if (!cur) { const e = new Error(`No document to update: ${path}`); e.code = 5; throw e; }
  Object.entries(data).forEach(([k, v]) => setPath(cur, k, v));
  writeDoc(path, cur);
}
function doCreate(path, data) {
  if (readDoc(path)) { const e = new Error(`Document already exists: ${path}`); e.code = 6; throw e; }
  doSet(path, data);
}

// ---------- snapshots ----------

class DocSnap {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this._d = data; this.exists = data !== undefined; }
  data() { return clone(this._d); }
  get(f) { return getField(this._d, f); }
}
class QuerySnap {
  constructor(docs) { this.docs = docs; this.size = docs.length; this.empty = !docs.length; }
  forEach(f) { this.docs.forEach(f); }
}

// ---------- references and queries ----------

class Query {
  constructor(path, filters = [], order = [], lim = null) { this._path = path; this._f = filters; this._o = order; this._l = lim; }
  where(field, op, value) { return new Query(this._path, [...this._f, [field, op, value]], this._o, this._l); }
  orderBy(field, dir = 'asc') { return new Query(this._path, this._f, [...this._o, [field, dir]], this._l); }
  limit(n) { return new Query(this._path, this._f, this._o, n); }
  select() { return this; }
  _run() {
    const m = colMap(this._path);
    if (!m) return [];
    let list = [...m.entries()].filter(([, d]) => this._f.every(([f, op, v]) => {
      const x = getField(d, f);
      switch (op) {
        case '==': return same(x, v);
        case '!=': return !same(x, v);
        case '<': return x !== undefined && x < v;
        case '<=': return x !== undefined && x <= v;
        case '>': return x !== undefined && x > v;
        case '>=': return x !== undefined && x >= v;
        case 'in': return v.some((y) => same(x, y));
        case 'array-contains': return Array.isArray(x) && x.some((y) => same(y, v));
        default: return false;
      }
    }));
    // Firestore drops docs missing an ordered/inequality field; sort like Firestore.
    this._o.forEach(([f]) => { list = list.filter(([, d]) => getField(d, f) !== undefined); });
    if (this._o.length) {
      list.sort(([, a], [, b]) => {
        for (const [f, dir] of this._o) {
          const x = getField(a, f); const y = getField(b, f);
          if (x < y) return dir === 'desc' ? 1 : -1;
          if (x > y) return dir === 'desc' ? -1 : 1;
        }
        return 0;
      });
    } else list.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (this._l != null) list = list.slice(0, this._l);
    return list.map(([id, d]) => new DocSnap(new DocRef(`${this._path}/${id}`), clone(d)));
  }
  async get() { return new QuerySnap(this._run()); }
}

class CollectionRef extends Query {
  constructor(path) { super(path); this.path = path; this.id = path.split('/').pop(); }
  doc(id) { return new DocRef(`${this.path}/${id || autoId()}`); }
  async add(data) { const ref = this.doc(); doSet(ref.path, data); return ref; }
}

class DocRef {
  constructor(path) { this.path = path; this.id = path.split('/').pop(); }
  collection(name) { return new CollectionRef(`${this.path}/${name}`); }
  get parent() { return new CollectionRef(split(this.path)[0]); }
  async get() { return new DocSnap(this, readDoc(this.path)); }
  async set(data, opts) { doSet(this.path, data, opts); }
  async update(data) { doUpdate(this.path, data); }
  async create(data) { doCreate(this.path, data); }
  async delete() { writeDoc(this.path, null); }
}

// ---------- transactions and batches ----------
// Everything runs on one thread, so a transaction just queues its writes and applies them at the end.

class WriteQueue {
  constructor() { this.ops = []; }
  set(ref, data, opts) { this.ops.push(() => doSet(ref.path, data, opts)); return this; }
  update(ref, data) { this.ops.push(() => doUpdate(ref.path, data)); return this; }
  create(ref, data) { this.ops.push(() => doCreate(ref.path, data)); return this; }
  delete(ref) { this.ops.push(() => writeDoc(ref.path, null)); return this; }
  async commit() { this.ops.forEach((f) => f()); this.ops = []; }
}
class Transaction extends WriteQueue {
  async get(refOrQuery) { return refOrQuery.get(); }
}

const db = {
  collection: (p) => new CollectionRef(p),
  doc: (p) => new DocRef(p),
  batch: () => new WriteQueue(),
  // bulkWriter: writes apply immediately (single thread); close() resolves when done.
  bulkWriter: () => ({ set: (ref, d, o) => doSet(ref.path, d, o), update: (ref, d) => doUpdate(ref.path, d), create: (ref, d) => doCreate(ref.path, d), delete: (ref) => writeDoc(ref.path, null), close: async () => {}, flush: async () => {} }),
  settings: () => {},
  async runTransaction(fn) {
    const tx = new Transaction();
    const out = await fn(tx);
    await tx.commit();
    return out;
  },
};

/** Watches one document (the app's real-time listeners); calls back with its data on each change. */
function watch(docPath, cb) {
  if (!watchers.has(docPath)) watchers.set(docPath, new Set());
  watchers.get(docPath).add(cb);
  return () => watchers.get(docPath)?.delete(cb);
}

module.exports = { db, FieldValue, load, reset, watch, readDoc };
