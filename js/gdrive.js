// Google Drive backup, with no server (₹0).
//
// Sign-in uses Google Identity Services' token flow in the browser. Files go to
// the Drive "appDataFolder": a hidden folder in HIS Drive that only this app
// (this OAuth client) can read. Not the developer, not other apps.
//
// One file per day ("bolo-challan-2026-12-18.json.gz"), the newest 30 kept,
// so one bad day can never overwrite every good backup. Each file carries its
// challan counter, and a phone with fewer bills than Drive never uploads over
// it (a new or reset phone offers to restore instead).
//
// Limits of a server-less app: Google gives a browser an access token for one
// hour and only from a tap (a popup). So backups run on a tap ("Back up to
// Google", one tap a day) and silently after each bill while that hour lasts.
import { GOOGLE_CLIENT_ID, DRIVE_KEEP } from './config.js';

const SCOPES = ['https://www.googleapis.com/auth/drive.appdata', 'https://www.googleapis.com/auth/userinfo.email'];
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const PREFIX = 'bolo-challan-';

export const driveConfigured = () => !!GOOGLE_CLIENT_ID;

// ---------------------------------------------------------------- pure rules (tested)

export const backupName = (day, gz = true) => `${PREFIX}${day}.json${gz ? '.gz' : ''}`;
const counterOf = (f) => Number(f?.appProperties?.counter) || 0;

/** The backup to restore: the most bills, newest on a tie. `files` newest first. */
export function bestBackup(files) {
  let best = null;
  for (const f of files) if (!best || counterOf(f) > counterOf(best)) best = f;
  return best;
}

/**
 * Decide what an upload does. `files` are Drive's backups, newest first.
 *   { action: 'remote-newer', best }    Drive has more bills: don't overwrite, offer restore
 *   { action: 'upload', id, prune }     id = today's file to update (null = create);
 *                                       prune = old files beyond `keep`
 */
export function planUpload({ files, localCounter, day, keep = DRIVE_KEEP }) {
  const best = bestBackup(files);
  if (best && counterOf(best) > localCounter) return { action: 'remote-newer', best };
  const today = files.find((f) => f.name.startsWith(`${PREFIX}${day}.`));
  const others = files.filter((f) => f !== today);
  return { action: 'upload', id: today?.id || null, prune: others.slice(Math.max(0, keep - 1)) };
}

// ---------------------------------------------------------------- sign-in

let token = null; // { value, exp }
let gisPromise = null;

/** Load Google's sign-in library (only when Drive is used). */
export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisPromise = null; s.remove(); reject(new Error('gis-load')); };
      document.head.append(s);
    });
  }
  return gisPromise;
}

export const hasToken = () => !!token && token.exp > Date.now() + 60000;
export const forgetToken = () => { token = null; };

/**
 * Get an access token. Must start from a tap: Google opens a small window
 * (it closes by itself once he has agreed before). Errors: 'gis-load',
 * 'popup_closed', 'popup_failed_to_open', 'access_denied', 'scope-denied'.
 */
export async function signIn(email) {
  if (hasToken()) return token.value;
  await loadGis();
  const oauth2 = window.google.accounts.oauth2;
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES.join(' '),
      login_hint: email || undefined,
      callback: (r) => {
        if (r.error) { reject(new Error(r.error)); return; }
        if (!oauth2.hasGrantedAllScopes(r, ...SCOPES)) { reject(new Error('scope-denied')); return; }
        token = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3599) * 1000 };
        resolve(token.value);
      },
      error_callback: (e) => reject(new Error(e?.type || 'popup_failed_to_open')),
    });
    client.requestAccessToken({ prompt: email ? '' : 'select_account', login_hint: email || undefined });
  });
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
}

// ---------------------------------------------------------------- Drive API

async function api(url, opts = {}) {
  if (!hasToken()) throw new Error('no-token');
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token.value}`, ...(opts.headers || {}) } });
  if (res.status === 401) { token = null; throw new Error('no-token'); }
  if (!res.ok) throw new Error(`drive-${res.status}`);
  return res;
}

export async function accountEmail() {
  const r = await api('https://www.googleapis.com/oauth2/v3/userinfo');
  return (await r.json()).email || null;
}

/** Backups in his Drive, newest first. */
export async function listBackups() {
  const q = encodeURIComponent(`name contains '${PREFIX}' and trashed = false`);
  const fields = encodeURIComponent('files(id,name,modifiedTime,size,appProperties)');
  const r = await api(`${API}/files?spaces=appDataFolder&q=${q}&orderBy=${encodeURIComponent('modifiedTime desc')}&pageSize=100&fields=${fields}`);
  return (await r.json()).files || [];
}

const canGzip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
const gzip = (text) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const gunzip = (blob) => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();

async function putFile({ id, name, text, appProperties }) {
  const gz = canGzip();
  const media = gz ? await gzip(text) : new Blob([text], { type: 'application/json' });
  const boundary = `bolo${Math.random().toString(36).slice(2)}`;
  const meta = id ? { appProperties } : { name: gz ? name : name.replace(/\.gz$/, ''), parents: ['appDataFolder'], appProperties };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${gz ? 'application/gzip' : 'application/json'}\r\n\r\n`,
    media,
    `\r\n--${boundary}--`,
  ]);
  const url = id ? `${UPLOAD}/files/${id}?uploadType=multipart&fields=id,modifiedTime` : `${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`;
  const r = await api(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  return r.json();
}

/**
 * Upload today's backup. Returns { status: 'uploaded' } or
 * { status: 'remote-newer', best } when Drive holds more bills than this phone.
 */
export async function uploadBackup({ text, counter, challans, day, appVersion }) {
  const files = await listBackups();
  const plan = planUpload({ files, localCounter: counter, day });
  if (plan.action === 'remote-newer') return { status: 'remote-newer', best: plan.best };
  const name = backupName(day);
  const appProperties = { counter: String(counter), challans: String(challans), v: String(appVersion) };
  // a file of the other format (plain vs gzip) for today is simply replaced
  const sameName = files.find((f) => f.id === plan.id);
  if (sameName && sameName.name.endsWith('.gz') !== canGzip()) { await api(`${API}/files/${plan.id}`, { method: 'DELETE' }); plan.id = null; }
  await putFile({ id: plan.id, name, text, appProperties });
  for (const f of plan.prune) await api(`${API}/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
  return { status: 'uploaded' };
}

/**
 * Delete every file this app keeps in his Drive (its hidden app folder), for "Delete
 * all data". Returns how many there were. Throws if any can't be deleted, so the
 * phone's data is only erased once Google's is gone.
 */
export async function deleteAllFiles() {
  const ids = [];
  let page = '';
  do {
    const fields = encodeURIComponent('nextPageToken,files(id)');
    const r = await api(`${API}/files?spaces=appDataFolder&pageSize=100&fields=${fields}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    const j = await r.json();
    ids.push(...(j.files || []).map((f) => f.id));
    page = j.nextPageToken || '';
  } while (page);
  for (const id of ids) {
    await api(`${API}/files/${id}`, { method: 'DELETE' }).catch((e) => { if (e.message !== 'drive-404') throw e; }); // already gone
  }
  return ids.length;
}

export async function downloadBackup(file) {
  const r = await api(`${API}/files/${file.id}?alt=media`);
  const blob = await r.blob();
  return file.name.endsWith('.gz') ? gunzip(blob) : blob.text();
}
