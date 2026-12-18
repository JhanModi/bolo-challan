// IndexedDB: everything lives on the phone, so billing works with no internet.
//   challans  keyPath "no"   - one record per challan (prices snapshotted per line)
//   meta      keyPath "key"  - settings, catalog, challan counter
//   events    autoIncrement  - parse log: what the parser guessed vs what was saved (eval data)
//   customers keyPath "id"   - saved customers (name, phone, old balance from the paper ledger)
//   payments  keyPath "id"   - money a customer paid towards his dues (જમા)

import { DEMO_NO_BASE } from './config.js';

const DB_NAME = 'bolo-challan';
const VERSION = 2; // 2: customers + payments
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('challans')) db.createObjectStore('challans', { keyPath: 'no' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('customers')) db.createObjectStore('customers', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('payments')) db.createObjectStore('payments', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // a newer version of the app (another tab) needs to upgrade the database: let it
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const result = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function getAll(store) {
  const db = await open();
  return result(db.transaction(store).objectStore(store).getAll());
}

export async function getMeta(key, fallback) {
  const db = await open();
  const row = await result(db.transaction('meta').objectStore('meta').get(key));
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  const db = await open();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  return done(tx);
}

export async function put(store, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

export async function putMany(store, values) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const v of values) os.put(v);
  return done(tx);
}

export async function remove(store, keys) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  for (const k of keys) tx.objectStore(store).delete(k);
  return done(tx);
}

/** Next challan number + save, in one transaction, so two quick saves can't share a number. */
export async function saveChallan(challan, events) {
  const db = await open();
  const tx = db.transaction(['meta', 'challans', 'events'], 'readwrite');
  const meta = tx.objectStore('meta');
  const row = await result(meta.get('counter'));
  // highest real (non-demo) number on the phone, in case the counter is ever behind
  const last = await result(tx.objectStore('challans').openCursor(IDBKeyRange.upperBound(DEMO_NO_BASE, true), 'prev'));
  const no = Math.max(row?.value ?? 0, last?.key ?? 0) + 1;
  meta.put({ key: 'counter', value: no });
  const saved = { ...challan, no };
  tx.objectStore('challans').add(saved); // add, not put: never overwrite a bill
  const ev = tx.objectStore('events');
  for (const e of events) ev.put({ ...e, challanNo: no });
  await done(tx);
  return saved;
}

/** Replace everything in one transaction: a restore either fully happens or not at all. */
export async function replaceAll({ challans, events, meta, customers = [], payments = [] }) {
  const db = await open();
  const stores = ['challans', 'events', 'meta', 'customers', 'payments'];
  const tx = db.transaction(stores, 'readwrite');
  for (const s of stores) tx.objectStore(s).clear();
  for (const c of customers) tx.objectStore('customers').put(c);
  for (const p of payments) tx.objectStore('payments').put(p);
  const cs = tx.objectStore('challans');
  for (const c of challans) cs.put(c);
  const es = tx.objectStore('events');
  for (const e of events) es.put(e);
  const ms = tx.objectStore('meta');
  for (const [key, value] of Object.entries(meta)) ms.put({ key, value });
  return done(tx);
}

export async function clearStores(stores) {
  const db = await open();
  const tx = db.transaction(stores, 'readwrite');
  for (const s of stores) tx.objectStore(s).clear();
  return done(tx);
}
