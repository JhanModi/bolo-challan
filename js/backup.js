// Backups: the only copy of his data lives on one phone, so backups must be
// one tap and must survive WhatsApp. Android's share sheet refuses .json
// files, so backups travel as .txt (the content is still JSON).
import { APP_VERSION } from './config.js';
import { sanitizeCustomers, sanitizePayments } from './customers.js';

export const BACKUP_APP = 'bolo-challan';

export function buildBackup({ settings, catalog, counter, challans, events, customers = [], payments = [] }) {
  return {
    app: BACKUP_APP, format: 1, appVersion: APP_VERSION, exportedAt: new Date().toISOString(),
    settings, catalog, counter, challans, events, customers, payments,
  };
}

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const PAYMENTS = ['cash', 'upi', 'credit'];
const dateKeyOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Returns { ok, error, data }. Checks enough that a bad file can't wipe good data. */
export function validateBackup(data) {
  if (!data || typeof data !== 'object') return { ok: false, error: 'not-json' };
  if (data.app !== BACKUP_APP) return { ok: false, error: 'not-backup' };
  if (!Array.isArray(data.challans) || !Array.isArray(data.catalog)) return { ok: false, error: 'missing-parts' };
  for (const c of data.challans) {
    if (!isNum(c?.no) || !isNum(c?.ts) || !isNum(c?.total) || !Array.isArray(c?.lines)) return { ok: false, error: 'bad-challan' };
    for (const l of c.lines) if (!isNum(l?.qty) || !isNum(l?.price) || !isNum(l?.amount)) return { ok: false, error: 'bad-line' };
  }
  for (const it of data.catalog) if (!it?.id || !isNum(it?.price)) return { ok: false, error: 'bad-item' };
  // values that end up in HTML attributes/classes must be plain: a crafted file can't inject markup
  const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
  const challans = data.challans.map((c) => ({
    ...c,
    payment: PAYMENTS.includes(c.payment) ? c.payment : 'cash',
    customer: str(c.customer, 40),
    customerId: str(c.customerId, 60) || undefined,
    dueBefore: isNum(c.dueBefore) ? c.dueBefore : undefined,
    date: typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : dateKeyOf(c.ts),
    lines: c.lines.map((l) => ({ ...l, hue: Number(l.hue) || 0, gu: str(l.gu), en: str(l.en), unit: l.unit === 'pc' ? 'pc' : 'kg', itemId: str(l.itemId) })),
  }));
  const catalog = data.catalog.map((it) => ({
    ...it, id: str(String(it.id)), gu: str(it.gu), en: str(it.en), unit: it.unit === 'pc' ? 'pc' : 'kg', hue: Number(it.hue) || 0,
    aliases: Array.isArray(it.aliases) ? it.aliases.filter((a) => typeof a === 'string').map((a) => a.slice(0, 40)) : [],
  }));
  const maxNo = challans.filter((c) => !c.demo).reduce((m, c) => Math.max(m, c.no), 0);
  const counter = Math.max(isNum(data.counter) ? data.counter : 0, maxNo); // never reuse a number
  const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
  // customers and payments arrived in v0.4: older backups have none (rebuilt from the bills' names)
  const customers = sanitizeCustomers(data.customers);
  const payments = sanitizePayments(data.payments);
  return { ok: true, data: { ...data, settings, challans, catalog, counter, customers, payments, events: Array.isArray(data.events) ? data.events.filter((e) => e && typeof e === 'object') : [] } };
}

export function parseBackupText(text) {
  try { return validateBackup(JSON.parse(text)); } catch { return { ok: false, error: 'not-json' }; }
}

/**
 * Hand a text file to the phone's share sheet (WhatsApp, Drive, Gmail…).
 * Falls back to a download where sharing files isn't supported (desktop).
 * Returns 'shared' | 'downloaded' | 'cancelled'.
 */
export async function shareTextFile(filename, text, title) {
  const file = new File([text], filename, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text: title });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename.replace(/\.txt$/, '.json');
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return 'downloaded';
}
