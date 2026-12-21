// Field diagnostics: you won't be standing in the shop when something breaks.
// Errors are kept on the phone (last 50); "Report a problem" packs them with
// app state into a text file he can send you on WhatsApp.
import { APP_VERSION, BUILD } from './config.js';
import * as db from './db.js';

const MAX_ERRORS = 50;
let lastToast = 0;

export async function logError(kind, message, stack) {
  try {
    const list = await db.getMeta('errors', []);
    list.push({ ts: Date.now(), kind, message: String(message).slice(0, 500), stack: String(stack || '').slice(0, 1500), v: APP_VERSION });
    await db.setMeta('errors', list.slice(-MAX_ERRORS));
  } catch { /* storage itself is broken: nothing more we can do */ }
}

/** Catch everything that slips through, store it, tell him once (not every time). */
export function installErrorHandlers(onError) {
  const report = (kind, message, stack) => {
    logError(kind, message, stack);
    if (Date.now() - lastToast > 15000) { lastToast = Date.now(); onError?.(); }
  };
  window.addEventListener('error', (e) => report('error', e.message, e.error?.stack));
  window.addEventListener('unhandledrejection', (e) => report('promise', e.reason?.message || e.reason, e.reason?.stack));
}

export async function buildDiagnostics({ note, settings, catalog, challans, events, defaultCatalog, customers = [], payments = [], heard = [] }) {
  const real = challans.filter((c) => !c.demo);
  const learned = catalog.map((c) => {
    const base = defaultCatalog.find((d) => d.id === c.id);
    const extra = (c.aliases || []).filter((a) => !base?.aliases.includes(a));
    return extra.length ? { id: c.id, learned: extra } : null;
  }).filter(Boolean);
  const voice = events.filter((e) => !e.demo).slice(-60);
  let persisted = null;
  let estimate = null;
  try { persisted = await navigator.storage?.persisted?.(); estimate = await navigator.storage?.estimate?.(); } catch { /* ignore */ }
  return {
    kind: 'bolo-challan-diagnostics',
    createdAt: new Date().toISOString(),
    note: note || '',
    app: { version: APP_VERSION, build: BUILD, url: location.href, standalone: matchMedia('(display-mode: standalone)').matches },
    device: { ua: navigator.userAgent, lang: navigator.language, online: navigator.onLine, screen: `${screen.width}x${screen.height}`, speech: !!(window.SpeechRecognition || window.webkitSpeechRecognition) },
    storage: { persisted, usage: estimate?.usage, quota: estimate?.quota },
    settings: { shopName: settings.shopName, lang: settings.lang, speechLang: settings.speechLang, handsFree: settings.handsFree !== false, upiSet: !!settings.upiId, lastBackupAt: settings.lastBackupAt || null, pinOn: !!settings.pinHash, driveOn: !!settings.driveEmail, lastDriveAt: settings.lastDriveAt || null },
    counts: { challans: real.length, voided: real.filter((c) => c.voided).length, demo: challans.length - real.length, events: events.length, lastChallanAt: real[0]?.ts || null, customers: customers.filter((c) => !c.demo).length, payments: payments.filter((p) => !p.demo).length },
    learnedWords: learned,
    prices: catalog.map((c) => ({ id: c.id, price: c.price, active: c.active !== false })),
    recentLines: voice.map((e) => ({ ts: e.ts, source: e.source, heard: e.transcript, alts: e.alts, raw: e.raw, guess: e.guess, final: e.final, flagged: e.flagged, edited: e.edited })),
    // everything the mic heard lately and what it was taken as (a command, an order, shop talk):
    // shows how Chrome writes "કસ્ટમર" / "પેમેન્ટ" on his phone when a command doesn't work
    heard: heard.slice(-60),
    errors: await db.getMeta('errors', []),
  };
}
