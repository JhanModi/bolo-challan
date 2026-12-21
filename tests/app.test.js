import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { computeReport } from '../js/report.js';
import { validateBackup, buildBackup } from '../js/backup.js';
import { validUpi, upiLink } from '../js/challan.js';
import { amountOf } from '../js/format.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

// ------------------------------------------------------------ money

test('line amounts round half up in exact paise', () => {
  assert.equal(amountOf(0.7, 45), 32);    // 31.50, which plain floats make 31.4999…
  assert.equal(amountOf(0.25, 110), 28);  // 27.50
  assert.equal(amountOf(0.25, 42), 11);   // 10.50
  assert.equal(amountOf(2, 42), 84);
  assert.equal(amountOf(0.455, 110), 50); // "₹50 of besan" comes back to ₹50
  assert.equal(amountOf(0, 42), 0);
});

// ------------------------------------------------------------ report

const at = (y, m, d, h = 10) => new Date(y, m, d, h).getTime();
const bill = (no, ts, total, extra = {}) => ({
  no, ts, total, payment: 'cash', voided: false,
  lines: [{ itemId: 'wheat', gu: 'ઘઉં', en: 'Wheat', unit: 'kg', qty: total / 42, price: 42, amount: total }], ...extra,
});

test('report: voided bills are excluded, services are not flour', () => {
  const cs = [
    bill(1, at(2025, 2, 3), 420, { durationMs: 12000, sources: { voice: 1, text: 0, tap: 0 } }),
    bill(2, at(2025, 2, 4), 84, { voided: true }),
    { no: 3, ts: at(2025, 2, 5), total: 60, payment: 'upi', voided: false, durationMs: 20000, sources: { voice: 0, text: 0, tap: 1 },
      lines: [{ itemId: 'grinding', gu: 'દળામણ', en: 'Grinding', unit: 'kg', service: true, qty: 10, price: 6, amount: 60 }] },
    { no: 4, ts: at(2025, 2, 6), total: 84, payment: 'credit', voided: false, durationMs: 8000, sources: { voice: 2, text: 1, tap: 0 },
      lines: [{ itemId: 'wheat', gu: 'ઘઉં', en: 'Wheat', unit: 'kg', qty: 2, price: 42, amount: 84 }] },
  ];
  const r = computeReport(cs, [], CAT, 2025, 2);
  assert.equal(r.count, 3);
  assert.equal(r.total, 564);
  assert.equal(r.flourKg, 12);            // 10 + 2 kg of wheat; the 10 kg of grinding is a service
  assert.equal(r.pay.upi.amount, 60);
  assert.equal(r.pay.credit.count, 1);
  assert.equal(r.speed.median, 12000);    // of 8 s, 12 s, 20 s
  assert.deepEqual([r.inputs.voice, r.inputs.text, r.inputs.tap, r.inputs.total], [3, 1, 1, 5]);
  assert.equal(r.partial, false);
});

test('report: a month in progress is compared with the same days of last month', () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const py = m === 0 ? y - 1 : y;
  const pm = m === 0 ? 11 : m - 1;
  const lastDay = new Date(py, pm + 1, 0).getDate();
  const cs = [bill(1, at(y, m, 1), 100), bill(2, at(py, pm, 1), 70)];
  if (now.getDate() < lastDay) cs.push(bill(3, at(py, pm, lastDay), 999)); // after "today's" date: not compared
  const r = computeReport(cs, [], CAT, y, m);
  assert.equal(r.partial, true);
  assert.equal(r.total, 100);
  assert.equal(r.prevTotal, 70);
});

// ------------------------------------------------------------ backup

const goodBackup = () => buildBackup({
  settings: { shopName: 'Test' }, catalog: CAT, counter: 2,
  challans: [bill(1, at(2025, 2, 3), 84), bill(5, at(2025, 2, 4), 42), bill(900001, at(2025, 2, 4), 42, { demo: true })],
  events: [{ ts: 1, source: 'voice' }],
});

test('backup: valid file restores, counter never goes back', () => {
  const r = validateBackup(JSON.parse(JSON.stringify(goodBackup())));
  assert.equal(r.ok, true);
  assert.equal(r.data.counter, 5);        // max(counter 2, highest real bill 5); demo numbers ignored
  assert.equal(r.data.challans.length, 3);
});

test('backup: rejects files that are not backups or are broken', () => {
  assert.equal(validateBackup(null).ok, false);
  assert.equal(validateBackup({ app: 'other' }).ok, false);
  const b = goodBackup();
  b.challans[0].lines[0].amount = '84';
  assert.equal(validateBackup(b).ok, false);
  const c = goodBackup();
  c.catalog = [{ id: 'x' }];
  assert.equal(validateBackup(c).ok, false);
});

test('backup: values that reach HTML are made plain', () => {
  const b = goodBackup();
  b.challans[0].payment = 'cash"><img src=x onerror=alert(1)>';
  b.challans[0].lines[0].hue = '1;background:url(x)';
  b.catalog[0] = { ...b.catalog[0], hue: '"><script>', unit: 'evil' };
  const r = validateBackup(b);
  assert.equal(r.ok, true);
  assert.equal(r.data.challans[0].payment, 'cash');
  assert.equal(r.data.challans[0].lines[0].hue, 0);
  assert.equal(r.data.catalog[0].hue, 0);
  assert.equal(r.data.catalog[0].unit, 'kg');
});

// ------------------------------------------------------------ UPI

test('UPI ids are checked before a QR is drawn', () => {
  for (const ok of ['shop@okaxis', 'ganesh.flour-mill@ybl', '9876543210@paytm']) assert.ok(validUpi(ok), ok);
  for (const bad of ['', 'bad', 'x@', '@upi', 'a b@upi']) assert.ok(!validUpi(bad), bad);
  assert.equal(upiLink({ upiId: 'bad' }, 100, 1), null);
  const link = upiLink({ upiId: 'shop@okaxis', payee: 'Ganesh Flour Mill' }, 112, 7);
  assert.match(link, /^upi:\/\/pay\?pa=shop@okaxis&pn=Ganesh%20Flour%20Mill&am=112\.00&cu=INR&tn=Challan%200007$/);
});

// ------------------------------------------------------------ offline

test('every app file is in the offline cache list', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const shell = new Set([...sw.matchAll(/'([^']+\.(?:js|css|html|png|svg|webmanifest))'/g)].map((m) => m[1]));
  const js = readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`);
  for (const f of [...js, 'index.html', 'css/app.css', 'vendor/qrcode.js', 'manifest.webmanifest']) assert.ok(shell.has(f), `${f} missing from sw.js SHELL`);
});

// ------------------------------------------------------------ PIN lock

import { hashSecret, checkSecret, newSalt, newRecoveryCode, formatRecovery, pinSettings, pinIsOn, NO_PIN, verifyPin } from '../js/lock.js';

test('PIN: salted hash, checked correctly, never stored in the clear', async () => {
  const salt = newSalt();
  const h = await hashSecret('4821', salt);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(await checkSecret('4821', salt, h), true);
  assert.equal(await checkSecret('4822', salt, h), false);
  assert.notEqual(await hashSecret('4821', newSalt()), h); // same PIN, different salt -> different hash
  assert.equal(await checkSecret('4821', null, h), false);
  const s = await pinSettings('4821', '12345678');
  assert.ok(pinIsOn(s));
  assert.ok(!JSON.stringify(s).includes('4821') && !JSON.stringify(s).includes('12345678'));
  assert.equal(await checkSecret('12345678', s.recSalt, s.recHash), true);
  assert.ok(!pinIsOn({ ...s, ...NO_PIN }));
});

test('PIN asked before deleting all data: same tries and wait as the lock screen', async () => {
  const store = new Map();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  });
  try {
    const s = await pinSettings('2580', '12345678');
    assert.equal(await verifyPin('2580', s), '');                    // right: nothing to show
    assert.match(await verifyPin('1111', s), /4 tries left|4 પ્રયાસ/);
    for (let i = 0; i < 4; i++) await verifyPin('1111', s);           // 5 wrong in all
    const wait = await verifyPin('2580', s);                         // even the right PIN waits now
    assert.match(wait, /30|seconds|સેકન્ડ/);
    store.clear();
    assert.equal(await verifyPin('2580', s), '');
    assert.notEqual(await verifyPin('2580', { ...s, ...NO_PIN }), ''); // no PIN set: never "right"
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage;
  }
});

test('recovery code: 8 digits, shown as 4-4', () => {
  const c = newRecoveryCode();
  assert.match(c, /^\d{8}$/);
  assert.match(formatRecovery(c), /^\d{4}-\d{4}$/);
});

// ------------------------------------------------------------ Google Drive rules

import { planUpload, bestBackup, backupName, signIn, signOut, deleteAllFiles } from '../js/gdrive.js';

const f = (day, counter, id = day) => ({ id, name: backupName(day), modifiedTime: `${day}T20:00:00Z`, appProperties: { counter: String(counter) } });

test('Drive: a phone with fewer bills never overwrites Drive (new or reset phone)', () => {
  const files = [f('2026-12-17', 412), f('2026-12-16', 400)];
  const plan = planUpload({ files, localCounter: 0, day: '2026-12-18', keep: 30 });
  assert.equal(plan.action, 'remote-newer');
  assert.equal(plan.best.id, '2026-12-17');
});

test('Drive: today\'s file is updated, a new day creates a file, old days are pruned', () => {
  const files = [f('2026-12-18', 415), f('2026-12-17', 412), f('2026-12-16', 400), f('2026-12-15', 390)];
  const same = planUpload({ files, localCounter: 420, day: '2026-12-18', keep: 3 });
  // keep 3 = today + the 2 newest other days
  assert.deepEqual([same.action, same.id, same.prune.map((x) => x.id)], ['upload', '2026-12-18', ['2026-12-15']]);
  const next = planUpload({ files: files.slice(1), localCounter: 420, day: '2026-12-19', keep: 3 });
  assert.deepEqual([next.id, next.prune.map((x) => x.id)], [null, ['2026-12-15']]);
  assert.equal(planUpload({ files: [], localCounter: 0, day: '2026-12-18' }).action, 'upload'); // first ever backup
});

test('Drive: restore offers the backup with the most bills', () => {
  // a newer file with fewer bills (e.g. from a reset phone) must not win
  assert.equal(bestBackup([f('2026-12-18', 3, 'reset'), f('2026-12-17', 412, 'good')]).id, 'good');
  assert.equal(bestBackup([]), null);
});

test('Drive: "Delete all data" deletes every file in the app folder, page by page', async () => {
  const calls = [];
  let failDelete = null;
  const savedFetch = globalThis.fetch;
  globalThis.window = { google: { accounts: { oauth2: {
    initTokenClient: ({ callback }) => ({ requestAccessToken: () => callback({ access_token: 'tok', expires_in: 3600 }) }),
    hasGrantedAllScopes: () => true,
    revoke: (tok, done) => { calls.push(`revoke ${tok}`); done?.(); },
  } } } };
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const method = opts.method || 'GET';
    calls.push(`${method} ${u.pathname.split('/').pop()}${u.searchParams.get('pageToken') ? ` page ${u.searchParams.get('pageToken')}` : ''}`);
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    if (method === 'GET') {
      assert.equal(u.searchParams.get('spaces'), 'appDataFolder');            // only this app's hidden folder
      return Response.json(u.searchParams.get('pageToken') ? { files: [{ id: 'c' }] } : { files: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'p2' });
    }
    const id = u.pathname.split('/').pop();
    if (id === failDelete) return new Response('', { status: 500 });
    return new Response(null, { status: id === 'b' ? 404 : 204 });              // b: already gone, fine
  };
  try {
    await signIn('owner@example.com');
    assert.equal(await deleteAllFiles(), 3);
    assert.deepEqual(calls, ['GET files', 'GET files page p2', 'DELETE a', 'DELETE b', 'DELETE c']);
    failDelete = 'c';                                                         // Google fails halfway: say so
    await assert.rejects(deleteAllFiles(), /drive-500/);
    signOut();
    assert.equal(calls.at(-1), 'revoke tok');
    await assert.rejects(deleteAllFiles(), /no-token/);                        // signed out: nothing is sent
  } finally {
    globalThis.fetch = savedFetch;
    delete globalThis.window;
  }
});
