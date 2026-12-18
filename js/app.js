// Bolo Challan: speak -> confirm -> challan -> monthly report.
import { DEFAULT_CATALOG } from './catalog.js';
import { pickBestParse, resolveQuantity, tokenize, matchItem, CONFIDENT } from './parser.js';
import * as db from './db.js';
import { t, setLang, getLang, locale } from './i18n.js';
import { esc, money, amountOf, qtyText, itemName, pad, dateKey, dayLabel, timeText, monthText, dateTimeText, dateText, agoText } from './format.js';
import { icon, LOGO } from './icons.js';
import { $, $$, toast, openSheet, topSheet, confirmDialog, download } from './ui.js';
import { createRecognizer, speechSupported } from './speech.js';
import { receiptHTML, shareChallan, challanImage, printChallan, validUpi } from './challan.js';
import { computeReport, reportHTML, mountDailyChart, monthCSV } from './report.js';
import { makeDemo } from './demo.js';
import { APP_VERSION, BUILD, BACKUP_REMIND_DAYS, DEMO_NO_BASE, MAX_BILL_MS, LOCK_AFTER_MS, DRIVE_REMIND_HOURS } from './config.js';
import { showLock, isLocked, pinIsOn, pinSettings, NO_PIN, newRecoveryCode, formatRecovery, checkSecret, keypadHTML, bindKeypad } from './lock.js';
import * as drive from './gdrive.js';
import { buildBackup, parseBackupText, shareTextFile } from './backup.js';
import { installErrorHandlers, logError, buildDiagnostics } from './diagnostics.js';
import {
  readCustomerSpeech, looksLikeName, customerInOrder, matchCustomer, matchAny, sameName, tidyName, newCustomer, newPayment,
  summarize, balanceOf, customerDetail, cleanPhone, waNumber, rupees, MAX_NAME,
} from './customers.js';

const DEFAULT_SETTINGS = {
  lang: 'gu', shopName: 'Flour Mill Store', phone: '', address: '', upiId: '', payee: '', speechLang: 'gu-IN',
  pricesEdited: false, setupDone: false, lastBackupAt: null, devMode: false,
  ...NO_PIN, driveEmail: null, lastDriveAt: null,
};
const VIEWS = ['bill', 'history', 'customers', 'report', 'settings'];
const CART_KEY = 'bolo-cart-v1';
const EXAMPLES = [
  'અઢીસો ચણાનો લોટ બે કિલો ઘઉંનો લોટ',
  'પાંચ કિલો બાજરી અને અડધો કિલો રવો',
  'પચાસ રૂપિયાનો ચણાનો લોટ',
  'સવા કિલો મકાઇ ને ચણાનો લોટ',
];
const MAX_PRICE = 100000;
const DAY = 86400000;

const now = new Date();
const state = {
  settings: { ...DEFAULT_SETTINGS },
  catalog: [],
  cart: loadCart(),
  challans: [],
  events: [],
  customers: [],
  payments: [],
  custId: null,      // customer page open (#customers/<id>)
  custQuery: '',
  custSort: 'due',
  ledgerAll: false,
  ledgerLimit: 60,
  view: 'bill',
  month: { y: now.getFullYear(), m: now.getMonth() },
  query: '',
  limit: 80,
  dailyView: 'chart',
  saving: false,
  persisted: null,
};

let rec = null;
let uidSeq = 0;
const uid = () => `${Date.now().toString(36)}${(uidSeq++).toString(36)}`;
const itemById = (id) => state.catalog.find((c) => c.id === id);
const lineAmount = (l) => { const it = itemById(l.itemId); return it && l.qty ? amountOf(l.qty, it.price) : 0; };
// a priced item that comes to ₹0 ("પચાસ દળામણ" read as 50 g) is never right
const isZero = (l) => { const it = itemById(l.itemId); return !!(it && l.qty && it.price > 0 && lineAmount(l) === 0); };
const needsReview = (l) => l.flags.length > 0 || !itemById(l.itemId) || !l.qty || isZero(l);
const bigLimit = (it) => (it?.unit === 'pc' ? 100 : it?.service ? 500 : 50);
/** Shown per-line amounts: the same item on two lines is one line on the challan, so
 *  round cumulatively (₹28 + ₹27 for 2 x 250 g besan = ₹55): lines always add up to the total. */
function shownAmounts(lines) {
  const cum = new Map();
  const out = new Map();
  for (const l of lines) {
    const it = itemById(l.itemId);
    if (!it || !l.qty) continue;
    const before = cum.get(l.itemId) || 0;
    const after = Math.round((before + l.qty) * 1000) / 1000;
    cum.set(l.itemId, after);
    out.set(l.uid, amountOf(after, it.price) - amountOf(before, it.price));
  }
  return out;
}
/** Same item twice = one line on the challan: merge exactly as saving does, so the cart total = the bill. */
function mergedLines(lines) {
  const merged = new Map();
  for (const l of lines) if (itemById(l.itemId) && l.qty) merged.set(l.itemId, Math.round(((merged.get(l.itemId) || 0) + l.qty) * 1000) / 1000);
  return [...merged].map(([id, qty]) => { const it = itemById(id); return { it, qty, amount: amountOf(qty, it.price) }; });
}
const buzz = (ms = 12) => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); }; // he can feel it over the chakki
const round3 = (n) => Math.round(n * 1000) / 1000;
const realChallans = () => state.challans.filter((c) => !c.demo);

function emptyCart() { return { lines: [], payment: 'cash', customer: '', customerId: null, startedAt: null }; }
function loadCart() {
  try {
    const c = JSON.parse(localStorage.getItem(CART_KEY));
    if (c && Array.isArray(c.lines)) return { ...emptyCart(), ...c };
  } catch { /* fresh cart */ }
  return emptyCart();
}
const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch { /* full: cart is not critical */ } };

// ================================================================ boot

async function init() {
  window.__boloStarted = true; // js/boot.js watchdog: the modules loaded
  installErrorHandlers(() => toast(t('error_toast'), 'error'));
  try {
    await load();
  } catch (err) {
    console.error(err);
    logError('boot', err?.message, err?.stack);
    renderFatal();
    return;
  }
  window.addEventListener('hashchange', route);
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  setInterval(checkIdle, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkIdle(); });
  window.addEventListener('online', renderStatus);
  window.addEventListener('offline', renderStatus);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => logError('sw', e?.message, e?.stack));
    watchUpdates();
  }
  state.persisted = await ensurePersistent();
}

/** (Re)load everything from IndexedDB and redraw: at start, after restore, after erase. */
async function load() {
  state.settings = { ...DEFAULT_SETTINGS, ...(await db.getMeta('settings', {})) };
  state.catalog = (await db.getMeta('catalog', null)) || DEFAULT_CATALOG.map((c) => ({ ...c, aliases: [...c.aliases] }));
  await reloadData();
  // phones that already have real bills (v0.1) skip the setup screen
  if (!state.settings.setupDone && realChallans().length) { state.settings.setupDone = true; persistSettings(); }
  setLang(state.settings.lang);
  lockApp(); // before anything is drawn: the lock screen covers the app
  renderShell();
  route();
}

// ---------------------------------------------------------------- updates
// A new version installs itself in the background (sw.js), but the open page
// keeps running the old code until it reloads, and an installed app that is only
// ever resumed may not reload for days. So: look for a new version whenever the
// app comes back to the front, and once one has taken over, restart quietly the
// next time he leaves the app (the cart is kept). Never while a bill is saving,
// a sheet is open, the mic is on, or Google's window or the share sheet is up
// (those also send the app to the background).

const UPDATE_CHECK_MS = 10 * 60 * 1000;
let updateReady = false;
let holds = 0;
let lastUpdateCheck = Date.now();

async function holdRestart(fn) { holds++; try { return await fn(); } finally { holds--; } }
const safeToRestart = () => !holds && !state.saving && !driveBusy && !topSheet() && !rec?.active;

function watchUpdates() {
  const sw = navigator.serviceWorker;
  let controlled = !!sw.controller; // the very first install also takes over: that isn't an update
  sw.addEventListener('controllerchange', () => { if (controlled) updateReady = true; controlled = true; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (updateReady && safeToRestart()) location.reload();
    } else if (Date.now() - lastUpdateCheck > UPDATE_CHECK_MS) {
      lastUpdateCheck = Date.now();
      sw.getRegistration().then((r) => r?.update()).catch(() => {});
    }
  });
}

// ---------------------------------------------------------------- PIN lock

let lastActive = Date.now();

function checkIdle() {
  if (pinIsOn(state.settings) && !isLocked() && Date.now() - lastActive > LOCK_AFTER_MS) lockApp();
}

function lockApp() {
  if (!pinIsOn(state.settings) || isLocked()) return;
  if (rec?.active) rec.abort();
  while (topSheet()) topSheet().close('lock');
  showLock({
    settings: state.settings,
    onUnlock: ({ recovered }) => {
      lastActive = Date.now();
      if (recovered) {
        // the recovery code opens the app and removes the old PIN: he sets a new one now
        Object.assign(state.settings, NO_PIN);
        persistSettings();
        toast(t('recovery_ok'), 'ok');
        if (state.view === 'settings') renderSettings();
        openPinSheet('set');
      } else if (state.view === 'bill' && matchMedia('(pointer: fine)').matches) {
        $('#order-input')?.focus({ preventScroll: true });
      }
    },
  });
}

/** mode: 'set' | 'change' | 'remove' */
function openPinSheet(mode) {
  const steps = { set: ['new', 'again'], change: ['current', 'new', 'again'], remove: ['current'] }[mode];
  const labels = { current: 'pin_current', new: 'pin_new', again: 'pin_again' };
  let i = 0;
  let first = '';
  let pad = null;
  const s = openSheet({
    title: t({ set: 'pin_set', change: 'pin_change', remove: 'pin_remove' }[mode]),
    className: 'sheet-pin',
    body: `<div class="pin-step"></div><div class="pin-pad">${keypadHTML()}</div>`,
    onClose: () => pad?.destroy(),
  });
  const label = s.el.querySelector('.pin-step');
  const show = () => { label.textContent = t(labels[steps[i]]); };
  show();
  pad = bindKeypad(s.el.querySelector('.pin-pad'), {
    onComplete: async (v) => {
      const step = steps[i];
      if (step === 'current' && !(await checkSecret(v, state.settings.pinSalt, state.settings.pinHash))) { pad.reset(t('pin_wrong'), true); return; }
      if (step === 'new') first = v;
      if (step === 'again' && v !== first) { i = steps.indexOf('new'); show(); pad.reset(t('pin_mismatch'), true); return; }
      i += 1;
      if (i < steps.length) { show(); pad.reset(); return; }
      if (mode === 'remove') {
        Object.assign(state.settings, NO_PIN);
        await persistSettings();
        s.close('ok');
        toast(t('pin_removed'), 'ok');
      } else {
        const code = newRecoveryCode();
        Object.assign(state.settings, await pinSettings(first, code));
        await persistSettings();
        s.close('ok');
        showRecoveryCode(code);
      }
      lastActive = Date.now();
      if (state.view === 'settings') renderSettings();
    },
  });
}

function showRecoveryCode(code) {
  const text = formatRecovery(code);
  const s = openSheet({
    title: t('recovery_title'),
    body: `<p>${esc(t('recovery_body'))}</p><div class="recovery-code">${esc(text)}</div>
      <div class="row-actions"><button class="btn btn-ghost" data-act="share">${icon('chat', 18)} ${esc(t('recovery_share'))}</button>
      <button class="btn btn-primary" data-close data-primary>${icon('check', 18)} ${esc(t('recovery_done'))}</button></div>`,
  });
  s.el.querySelector('[data-act="share"]').addEventListener('click', async () => {
    const msg = `${state.settings.shopName} · Bolo Challan · ${t('recovery_title')}: ${text}`;
    try {
      if (navigator.share) { await navigator.share({ text: msg }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(msg); toast(t('copied'), 'ok'); } catch { /* the code is on screen */ }
  });
}

async function reloadData() {
  state.challans = (await db.getAll('challans')).sort((a, b) => b.ts - a.ts || b.no - a.no);
  state.events = await db.getAll('events');
  state.customers = await db.getAll('customers');
  state.payments = await db.getAll('payments');
  await linkCustomers().catch((e) => logError('customers', e?.message, e?.stack));
}

/** Bills that name a customer who isn't saved (from before v0.4, or an old backup): save them as customers. */
async function linkCustomers() {
  const ids = new Set(state.customers.map((c) => c.id));
  const orphans = state.challans.filter((c) => c.customer && (!c.customerId || !ids.has(c.customerId))).sort((a, b) => a.ts - b.ts);
  if (!orphans.length) return;
  const created = [];
  const updated = [];
  for (const ch of orphans) {
    const pool = [...state.customers, ...created].filter((c) => !!c.demo === !!ch.demo);
    let cust = pool.find((c) => sameName(c.name, ch.customer));
    if (!cust) {
      cust = newCustomer({ name: ch.customer, createdAt: ch.ts, demo: ch.demo });
      if (!cust.name) continue;
      created.push(cust);
    }
    updated.push({ ...ch, customerId: cust.id });
  }
  if (created.length) await db.putMany('customers', created);
  if (updated.length) await db.putMany('challans', updated);
  state.customers.push(...created);
  const byNo = new Map(updated.map((c) => [c.no, c]));
  state.challans = state.challans.map((c) => byNo.get(c.no) || c);
}

/** Ask the browser not to evict our IndexedDB under storage pressure. */
async function ensurePersistent() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return null; }
}

const persistSettings = () => db.setMeta('settings', state.settings).catch((e) => logError('db', e?.message, e?.stack));
const persistCatalog = () => db.setMeta('catalog', state.catalog).catch((e) => logError('db', e?.message, e?.stack));

function renderFatal() {
  $('#app').innerHTML = `<div class="fatal">${LOGO}<h1>${esc(t('fatal_title'))}</h1><p>${esc(t('fatal_body'))}</p><button class="btn btn-primary btn-lg" id="fatal-reload">${icon('enter', 18)} ${esc(t('reload'))}</button></div>`;
  $('#fatal-reload').addEventListener('click', () => location.reload());
}

// ================================================================ shell + routing

function renderShell() {
  const nav = [['bill', 'bill', 'nav_bill'], ['history', 'receipt', 'nav_history'], ['customers', 'users', 'nav_customers'], ['report', 'chart', 'nav_report'], ['settings', 'sliders', 'nav_settings']];
  $('#app').innerHTML = `
    <header class="topbar">
      <a class="brand" href="#bill" aria-label="${esc(t('app_name'))}">${LOGO}<span class="brand-text"><b class="brand-shop">${esc(state.settings.shopName)}</b><span class="brand-app">${esc(t('app_name'))}</span></span></a>
      <div class="topbar-right"><span id="net-status"></span><span id="today-chip" class="today-chip"></span>
        <button class="icon-btn help-btn" data-action="help" aria-label="${esc(t('help'))}">${icon('help', 22)}</button></div>
    </header>
    <nav class="tabbar" aria-label="Main">
      ${nav.map(([v, ic, k]) => `<a class="tab" href="#${v}" data-view="${v}">${icon(ic, 22)}<span>${esc(t(k))}</span></a>`).join('')}
    </nav>
    <main id="main">
      ${[...VIEWS, 'setup'].map((v) => `<section id="view-${v}" class="view" hidden></section>`).join('')}
    </main>`;
  renderStatus();
  renderToday();
}

function route() {
  const setup = !state.settings.setupDone;
  document.body.dataset.setup = setup ? '1' : '';
  if (setup) {
    state.view = 'setup';
  } else {
    const [v, arg] = location.hash.replace('#', '').split('/');
    state.view = VIEWS.includes(v) ? v : 'bill';
    const id = v === 'customers' && arg ? decodeURIComponent(arg) : null;
    if (id !== state.custId) { state.ledgerAll = false; state.ledgerLimit = 60; }
    state.custId = id;
  }
  for (const name of [...VIEWS, 'setup']) $(`#view-${name}`).hidden = name !== state.view;
  $$('.tab').forEach((a) => a.setAttribute('aria-current', a.dataset.view === state.view ? 'page' : 'false'));
  document.body.dataset.view = state.view;
  if (rec?.active && state.view !== 'bill') rec.abort();
  ({ bill: renderBill, history: renderHistory, customers: renderCustomers, report: renderReport, settings: renderSettings, setup: renderSetup })[state.view]();
  window.scrollTo({ top: 0 });
}

function renderStatus() {
  const el = $('#net-status');
  if (el) el.innerHTML = navigator.onLine ? '' : `<span class="pill pill-warn" title="${esc(t('offline'))}">${icon('wifiOff', 14)}<span class="hide-sm">${esc(t('offline'))}</span></span>`;
}

function renderToday() {
  const key = dateKey();
  const today = state.challans.filter((c) => c.date === key && !c.voided);
  const el = $('#today-chip');
  if (el) el.innerHTML = `<span class="muted">${esc(t('today_sales'))}</span> <b>${money(today.reduce((s, c) => s + c.total, 0))}</b> <span class="muted">· ${today.length}</span>`;
}

// ================================================================ BILL view

function renderBill() {
  const supported = speechSupported();
  const showExamples = realChallans().length < 5;
  $('#view-bill').innerHTML = `
    <div class="bill-grid">
      <section class="voice-area">
        <div id="backup-banner"></div>
        <div class="voice-card" id="voice-card" data-state="${supported ? 'idle' : 'unsupported'}">
          <button class="mic" id="mic" data-action="mic" aria-label="${esc(t('mic_idle'))}" ${supported ? '' : 'aria-disabled="true"'}>
            <span class="mic-ring"></span><span class="mic-ring r2"></span>
            <span class="mic-ico mic-ico-on">${icon('mic', 34)}</span><span class="mic-ico mic-ico-stop">${icon('stop', 30)}</span>
          </button>
          <div class="voice-text" aria-live="polite">
            <div class="voice-status" id="voice-status">${esc(supported ? t('mic_idle') : t('mic_unsupported'))}</div>
            <div class="voice-live" id="voice-live">${esc(supported ? t('mic_hint') : t('mic_unsupported_hint'))}</div>
          </div>
        </div>
        <form class="type-row" id="type-form" autocomplete="off">
          <label class="sr-only" for="order-input">${esc(t('type_label'))}</label>
          <span class="type-ico">${icon('keyboard', 18)}</span>
          <input id="order-input" type="text" maxlength="300" placeholder="${esc(t('type_placeholder'))}" enterkeyhint="done" autocapitalize="off" spellcheck="false" />
          <button class="btn btn-soft" type="submit">${icon('plus', 18)}<span>${esc(t('add'))}</span></button>
        </form>
        ${showExamples ? `<div class="examples" id="examples">
          <span class="muted">${esc(t('try_examples'))}</span>
          ${EXAMPLES.map((ex) => `<button class="chip chip-example" data-action="example" data-text="${esc(ex)}">${esc(ex)}</button>`).join('')}
        </div>` : ''}
      </section>
      <aside class="cart-panel" id="cart-panel" aria-label="${esc(t('cart_title'))}"></aside>
      <section class="products-area">
        <div class="section-head"><h2>${esc(t('products'))}</h2><span class="muted">${esc(t('products_hint'))}</span></div>
        <div class="product-grid" id="product-grid">${productTiles()}</div>
      </section>
    </div>`;
  $('#type-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#order-input');
    const text = input.value.trim();
    if (!text) { saveChallan(); return; }
    handleUtterance([text], 'text');
    input.value = '';
  });
  renderBackupBanner();
  renderCart();
  if (matchMedia('(pointer: fine)').matches) $('#order-input').focus({ preventScroll: true });
}

const googleOn = () => drive.driveConfigured() && !!state.settings.driveEmail;

function backupDue() {
  const real = realChallans();
  if (!real.length) return null;
  const since = state.settings.lastBackupAt || real[real.length - 1].ts;
  const hours = (Date.now() - since) / 3600000;
  const limit = googleOn() ? DRIVE_REMIND_HOURS : BACKUP_REMIND_DAYS * 24;
  return hours >= limit ? { days: Math.floor(hours / 24), never: !state.settings.lastBackupAt, google: googleOn() } : null;
}

function renderBackupBanner() {
  const el = $('#backup-banner');
  if (!el) return;
  const due = backupDue();
  const msg = !due ? '' : due.never ? t('backup_never') : due.days >= 1 ? t('backup_due', { n: due.days }) : t('backup_today');
  el.innerHTML = due ? `<div class="banner banner-warn">${icon('shield', 18)}<span>${esc(msg)}</span>
    ${due.google
      ? `<button class="btn btn-sm btn-soft" data-action="drive-backup">${icon('cloud', 16)} ${esc(t('backup_google'))}</button>`
      : `<button class="btn btn-sm btn-soft" data-action="backup">${icon('upload', 16)} ${esc(t('backup_send'))}</button>`}</div>` : '';
  if (due?.google && navigator.onLine) drive.loadGis().catch(() => {}); // ready before the tap
}

function productTiles(compact = false) {
  return state.catalog.filter((c) => c.active !== false).map((c) => `
    <button class="tile ${compact ? 'tile-compact' : ''}" data-action="${compact ? 'choose-item' : 'tap-item'}" data-id="${esc(c.id)}" style="--h:${Number(c.hue) || 0}">
      <span class="tile-swatch" aria-hidden="true"></span>
      <span class="tile-name">${esc(itemName(c, getLang()))}</span>
      <span class="tile-sub">${esc(getLang() === 'en' ? c.gu : c.en)}</span>
      <span class="tile-price">${money(c.price)}<small>${esc(t(c.unit === 'pc' ? 'per_pc' : 'per_kg'))}</small></span>
    </button>`).join('');
}

function renderCart() {
  const panel = $('#cart-panel');
  if (!panel) return;
  const { lines, payment } = state.cart;
  const total = mergedLines(lines).reduce((s, m) => s + m.amount, 0);
  const pending = lines.filter(needsReview).length;
  shown = shownAmounts(lines);
  $('#examples')?.toggleAttribute('hidden', lines.length > 0);
  document.body.classList.toggle('has-cart', lines.length > 0);

  panel.innerHTML = `
    <div class="cart-head">
      <h2>${esc(t('cart_title'))}</h2>
      ${lines.length ? `<span class="count-pill">${lines.length}</span><button class="btn-link" data-action="clear-cart">${esc(t('clear'))}</button>` : ''}
    </div>
    <div class="cart-lines">
      ${lines.length ? lines.map(lineHTML).join('') : `<div class="cart-empty">${icon('bill', 28)}<b>${esc(t('cart_empty_title'))}</b><span>${esc(t('cart_empty_body'))}</span></div>`}
    </div>
    ${lines.length ? `
    <div class="cart-meta">
      <div class="seg" role="radiogroup" aria-label="${esc(t('payment'))}">
        ${['cash', 'upi', 'credit'].map((p) => `<button class="seg-btn ${payment === p ? 'is-on' : ''}" role="radio" aria-checked="${payment === p}" data-action="payment" data-p="${p}">${esc(t('pay_' + p))}</button>`).join('')}
      </div>
      ${cartCustomerHTML()}
    </div>` : ''}
    <div class="savebar ${lines.length ? '' : 'is-empty'}">
      <div class="savebar-total"><span>${esc(t('total'))}</span><b>${money(total)}</b><small>${esc(t('items_count', { n: lines.length }))}</small></div>
      ${pending
        ? `<button class="btn btn-save is-warn" data-action="goto-review">${icon('alert', 20)}<span>${esc(t('review_first', { n: pending }))}</span></button>`
        : `<button class="btn btn-save" data-action="save" ${lines.length ? '' : 'disabled'}>${icon('check', 20)}<span>${esc(t('save_challan'))}</span><kbd class="hide-touch">Enter</kbd></button>`}
    </div>`;

  saveCart();
}

let shown = new Map();
function lineHTML(l) {
  const it = itemById(l.itemId);
  const unit = it?.unit ?? 'kg';
  const review = needsReview(l);
  const missing = l.itemId && !it;
  const unsure = l.flags.includes('item') || missing;
  let tag = '';
  if (l.byAmount) tag = `<em>${esc(t('by_amount', { n: l.byAmount }))}</em>`;
  else if (l.assumedUnit && l.qty) tag = `<em>${esc(t(unit === 'kg' && l.parsedQty?.value >= 50 ? 'assumed_grams' : 'assumed_kg'))}</em>`;
  const heard = l.source !== 'tap' && l.raw
    ? `<div class="line-heard">${icon(l.source === 'voice' ? 'mic' : 'keyboard', 13)}<span>“${esc(l.raw)}”</span>${tag}</div>` : '';

  let reviewBox = '';
  if (review) {
    const parts = [];
    if (unsure || !it) {
      const ids = [...new Set([l.itemId, ...(l.alts || [])].filter((id) => id && itemById(id)))].slice(0, 4);
      parts.push(`<div class="rv-q">${esc(missing ? t('item_missing') : t('review_item'))}</div><div class="chips">
        ${ids.map((id) => `<button class="chip chip-pick" data-action="set-item" data-id="${esc(id)}">${esc(itemName(itemById(id), getLang()))}</button>`).join('')}
        <button class="chip chip-more" data-action="change-item">${esc(t('all_items'))} ${icon('down', 14)}</button></div>`);
    }
    // "પચાસ ઘઉં" / custom 250 with kg selected: offer both readings as one tap each
    const gk = it && unit === 'kg' && !unsure && ((l.flags.includes('unit') && l.assumedUnit && l.parsedQty?.value) || (l.flags.includes('big') && l.qty >= 50));
    const gkVal = gk ? (l.assumedUnit && l.parsedQty?.value ? l.parsedQty.value : l.qty) : 0;
    if (gk) {
      parts.push(`<div class="rv-q">${esc(t('review_g_or_kg'))}</div><div class="chips">
        <button class="chip chip-pick" data-action="set-qty" data-q="${gkVal / 1000}" data-ok="1">${esc(qtyText(gkVal / 1000, 'kg'))}</button>
        <button class="chip chip-pick" data-action="set-qty" data-q="${gkVal}" data-ok="1">${esc(qtyText(gkVal, 'kg'))}</button></div>`);
    }
    if (!gk && (!l.qty || l.flags.includes('qty') || isZero(l))) {
      if (isZero(l)) parts.push(`<div class="rv-q">${esc(t('review_zero'))}</div>`);
      const opts = unit === 'pc' ? [1, 2, 3, 5] : [0.25, 0.5, 1, 2, 5];
      parts.push(`<div class="rv-q">${esc(t('review_qty'))}</div><div class="chips">
        ${opts.map((q) => `<button class="chip chip-pick" data-action="set-qty" data-q="${q}">${esc(qtyText(q, unit))}</button>`).join('')}
        <button class="chip chip-more" data-action="edit-qty">${esc(t('custom_qty'))}</button></div>`);
    }
    const msg = l.flags.includes('dup') ? 'review_dup' : l.flags.includes('big') ? 'review_big' : l.flags.includes('unit') ? 'review_unit' : l.flags.includes('ambiguous') ? 'review_ambiguous' : null;
    if (msg && !gk && l.qty && it && !unsure) parts.push(`<div class="rv-q">${esc(t(msg))}</div>`);
    const canConfirm = it && l.qty && !isZero(l);
    reviewBox = `<div class="line-review">${icon('alert', 16, 'rv-ico')}<div class="rv-body">${parts.join('')}</div>
      ${canConfirm ? `<button class="btn btn-ok" data-action="confirm-line">${icon('check', 16)} ${esc(t('ok_correct'))}</button>` : ''}</div>`;
  }

  return `
  <div class="line ${review ? 'is-review' : ''}" data-uid="${esc(l.uid)}" style="--h:${Number(it?.hue) || 0}">
    <div class="line-top">
      <span class="dot" aria-hidden="true"></span>
      <button class="line-name ${it ? '' : 'is-unknown'}" data-action="change-item">${esc(it ? itemName(it, getLang()) : t('unknown_item'))}${unsure && it ? ' ?' : ''}</button>
      <span class="line-amt">${l.qty && it ? money(shown.get(l.uid) ?? lineAmount(l)) : '—'}</span>
    </div>
    <div class="line-bottom">
      <button class="qty-pill" data-action="edit-qty">${esc(qtyText(l.qty, unit))}</button>
      ${it ? `<span class="line-rate">× ${money(it.price)}${esc(t(unit === 'pc' ? 'per_pc' : 'per_kg'))}</span>` : '<span class="line-rate"></span>'}
      <span class="stepper">
        <button class="icon-btn" data-action="dec" aria-label="−" ${l.qty ? '' : 'disabled'}>${icon('minus', 18)}</button>
        <button class="icon-btn" data-action="inc" aria-label="+">${icon('plus', 18)}</button>
        <button class="icon-btn icon-btn-danger" data-action="remove" aria-label="${esc(t('remove'))}">${icon('trash', 18)}</button>
      </span>
    </div>
    ${heard}
    ${reviewBox}
  </div>`;
}

// ---------------------------------------------------------------- adding lines

function markStarted() { if (!state.cart.lines.length) state.cart.startedAt = Date.now(); }

function handleUtterance(alternatives, source) {
  const said = customerFromSpeech(alternatives, source);
  if (said === true) return;
  if (said?.rest) alternatives = [said.rest]; // a saved customer was named inside the order
  const parse = pickBestParse(alternatives, state.catalog);
  if (!parse.lines.length) {
    setVoice('error', t('nothing_understood'), parse.transcript);
    return;
  }
  markStarted();
  for (const l of parse.lines) {
    state.cart.lines.push({
      uid: uid(), itemId: l.itemId, qty: l.qty, source, raw: l.raw, transcript: parse.transcript,
      heardAlts: source === 'voice' ? alternatives.slice(0, 3) : undefined,
      words: tokenize(l.raw).filter((x) => x.t === 'word').map((x) => x.tok).join(' '),
      alts: l.alts, flags: [...l.flags], assumedUnit: l.assumedUnit, byAmount: l.byAmount, parsedQty: l.parsedQty,
      guess: { itemId: l.itemId, qty: l.qty }, flagged: l.needsReview, edited: false,
    });
  }
  buzz(parse.lines.some((l) => l.needsReview) ? [20, 60, 20] : 15);
  if (source === 'voice') setVoice('done', t('heard'), parse.transcript);
  renderCart();
  const first = state.cart.lines.find(needsReview);
  if (first && !matchMedia('(pointer: fine)').matches) scrollToLine(first.uid);
}

function addTapped(itemId, qty) {
  markStarted();
  // tapping the same item again adds to the existing tapped line
  const same = state.cart.lines.find((l) => l.source === 'tap' && l.itemId === itemId);
  if (same) setLineQty(same, same.qty + qty);
  else {
    const line = { uid: uid(), itemId, qty: null, source: 'tap', raw: '', words: '', alts: [], flags: [], guess: { itemId, qty }, flagged: false, edited: false };
    setLineQty(line, qty);
    state.cart.lines.push(line);
  }
  buzz();
  renderCart();
}

const findLine = (u) => state.cart.lines.find((l) => l.uid === u);

function setLineItem(line, itemId) {
  const it = itemById(itemId);
  if (!it) return;
  const wasUnsure = line.flags.includes('item') || !itemById(line.itemId);
  const pairingDoubt = line.flags.includes('ambiguous') || line.flags.includes('dup');
  const before = line.itemId;
  line.itemId = itemId;
  line.flags = line.flags.filter((f) => f !== 'item');
  if (line.parsedQty && line.guess.qty === line.qty) {
    // re-read what he said in this item's unit and price (pieces vs kilos, ₹ amounts)
    const q = resolveQuantity(line.parsedQty, it.unit, it.price, !!it.service);
    line.qty = q.qty;
    line.byAmount = q.byAmount;
    line.flags = [...line.flags.filter((f) => !['qty', 'big', 'unit', 'ambiguous'].includes(f)), ...q.flags];
  }
  if (before !== itemId) line.edited = true;
  // learn: next time these words mean this item. Only from a line the parser was
  // unsure about, that had its own quantity (so the words really named an item),
  // and never words that already clearly mean a different item.
  if (line.source !== 'tap' && line.words && wasUnsure && line.parsedQty && !pairingDoubt) learnAlias(it, line.words);
}

function learnAlias(item, words) {
  const w = words.trim();
  if (!w || [...w].length < 2 || /\d/.test(w) || w.split(' ').length > 3 || w.length > 40) return;
  const known = [item.gu, item.en, ...(item.aliases || [])].map((a) => a.toLowerCase());
  if (known.includes(w.toLowerCase())) return;
  const other = matchItem(w.split(' '), state.catalog.filter((c) => c.id !== item.id));
  if (other.itemId && other.score >= CONFIDENT) return;
  const setAliases = (fn) => { state.catalog = state.catalog.map((c) => (c.id === item.id ? { ...c, aliases: fn(c.aliases || []) } : c)); persistCatalog(); };
  setAliases((a) => [...a, w]);
  toast(t('learned_word', { w, item: itemName(item, getLang()) }), 'ok', { label: t('undo'), onClick: () => setAliases((a) => a.filter((x) => x !== w)) });
}

function setLineQty(line, qty) {
  if (!(qty > 0)) return;
  line.qty = round3(qty);
  line.byAmount = null;
  line.assumedUnit = false;
  line.flags = line.flags.filter((f) => !['qty', 'big', 'unit', 'ambiguous'].includes(f));
  // 250 typed with "kg" selected is 250 kg: ask, unless he already said it's right
  if (line.qty > bigLimit(itemById(line.itemId)) && !line.bigOk) line.flags.push('big');
  if (line.source !== 'tap') line.edited = true;
}

function stepQty(line, dir) {
  const it = itemById(line.itemId);
  const q = line.qty || 0;
  let step;
  if (it?.unit === 'pc') step = 1;
  else step = q < 1 || (dir < 0 && q <= 1) ? 0.05 : q < 5 || (dir < 0 && q <= 5) ? 0.25 : 1;
  const next = round3(q + dir * step);
  if (next <= 0) return;
  setLineQty(line, next);
}

/** Voice/typed lines he throws away are parser misses: keep them in the eval log. */
function logDiscarded(lines) {
  const evs = lines.filter((l) => l.source !== 'tap').map((l) => ({
    ts: Date.now(), source: l.source, transcript: l.transcript, alts: l.heardAlts, raw: l.raw, words: l.words,
    guess: l.guess, final: null, flagged: l.flagged, edited: true,
  }));
  if (!evs.length) return;
  state.events.push(...evs);
  db.putMany('events', evs).catch((e) => logError('db', e?.message, e?.stack));
}

function removeLine(line) {
  state.cart.lines = state.cart.lines.filter((l) => l !== line);
  logDiscarded([line]);
  renderCart();
}

function clearCart() {
  logDiscarded(state.cart.lines);
  state.cart = emptyCart();
  renderCart();
}

function scrollToLine(u) {
  const el = document.querySelector(`.line[data-uid="${CSS.escape(u)}"]`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.classList.add('flash');
  setTimeout(() => el?.classList.remove('flash'), 900);
}

// ---------------------------------------------------------------- sheets

function openQtySheet(itemId, line) {
  const it = itemById(itemId);
  if (!it) { if (line) openItemSheet(line); return; }
  const opts = it.unit === 'pc' ? [1, 2, 3, 4, 5, 10] : [0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const inGrams = line?.qty && it.unit === 'kg' && line.qty < 1;
  const s = openSheet({
    title: `${itemName(it, getLang())} · ${money(it.price)}${t(it.unit === 'pc' ? 'per_pc' : 'per_kg')}`,
    body: `
      <div class="qty-grid">${opts.map((q) => `<button class="qty-chip" data-q="${q}">${esc(qtyText(q, it.unit))}<small>${money(amountOf(q, it.price))}</small></button>`).join('')}</div>
      <form class="custom-qty" autocomplete="off">
        <label class="sr-only" for="cq">${esc(t('custom_qty'))}</label>
        <input id="cq" type="number" inputmode="decimal" min="0" step="any" placeholder="${esc(t('custom_qty'))}" value="${line?.qty ? (inGrams ? Math.round(line.qty * 1000) : line.qty) : ''}" />
        ${it.unit === 'pc' ? `<span class="unit-fixed">${esc(t('pcs'))}</span>` : `
        <div class="seg seg-sm" role="radiogroup">
          <button type="button" class="seg-btn ${inGrams ? 'is-on' : ''}" data-u="g">${esc(t('grams'))}</button>
          <button type="button" class="seg-btn ${inGrams ? '' : 'is-on'}" data-u="kg">${esc(t('kg'))}</button>
        </div>`}
        <button class="btn btn-primary" type="submit" aria-label="${esc(t('add'))}">${icon('check', 18)}</button>
      </form>`,
  });
  const apply = (q) => {
    if (!(q > 0) || q > 10000) { toast(t('qty_invalid'), 'error'); return; }
    if (line) { setLineQty(line, q); renderCart(); } else addTapped(itemId, q);
    s.close('ok');
  };
  s.el.querySelectorAll('.qty-chip').forEach((b) => b.addEventListener('click', () => apply(Number(b.dataset.q))));
  s.el.querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => {
    s.el.querySelectorAll('[data-u]').forEach((x) => x.classList.toggle('is-on', x === b));
  }));
  s.el.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseFloat(s.el.querySelector('#cq').value);
    const u = s.el.querySelector('[data-u].is-on')?.dataset.u;
    apply(u === 'g' ? v / 1000 : v);
  });
}

function openItemSheet(line) {
  const s = openSheet({ title: t('pick_item_title'), wide: true, body: `<div class="product-grid product-grid-compact">${productTiles(true)}</div>` });
  s.el.querySelectorAll('[data-action="choose-item"]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state.cart.lines.includes(line)) { s.close('gone'); return; }
    setLineItem(line, b.dataset.id);
    s.close('ok');
    renderCart();
  }));
}

function openHelp() {
  const steps = [['mic', 'help_1_t', 'help_1'], ['alert', 'help_2_t', 'help_2'], ['receipt', 'help_3_t', 'help_3'], ['ban', 'help_4_t', 'help_4'], ['users', 'help_8_t', 'help_8'], ['shield', 'help_5_t', 'help_5'], ['lock', 'help_7_t', 'help_7'], ['bug', 'help_6_t', 'help_6']];
  const s = openSheet({
    title: t('help_title'),
    body: `<ol class="help-list">${steps.map(([ic, h, b], i) => `<li><span class="help-ico">${icon(ic, 20)}</span><div><b>${esc(t(h))}</b> ${esc(t(b))}
        ${i === 0 ? `<div class="help-ex">${EXAMPLES.slice(0, 2).map((x) => `<span>“${esc(x)}”</span>`).join('')}</div><div class="muted small">${esc(t('help_money'))}</div>` : ''}</div></li>`).join('')}</ol>
      <div class="row-actions"><button class="btn btn-ghost" data-act="problem">${icon('bug', 18)} ${esc(t('report_problem'))}</button><button class="btn btn-primary" data-close data-primary>${icon('check', 18)} ${esc(t('close'))}</button></div>`,
  });
  s.el.querySelector('[data-act="problem"]').addEventListener('click', () => { s.close('problem'); openProblemSheet(); });
}

function openProblemSheet() {
  const s = openSheet({
    title: t('report_problem'),
    body: `<label class="field"><span>${esc(t('problem_note'))}</span><textarea id="problem-note" rows="3" maxlength="500"></textarea></label>
      <p class="muted small">${esc(t('problem_hint'))}</p>
      <button class="btn btn-primary btn-block btn-lg" data-act="send" data-primary>${icon('upload', 18)} ${esc(t('problem_send'))}</button>`,
  });
  s.el.querySelector('[data-act="send"]').addEventListener('click', async () => {
    const d = await buildDiagnostics({
      note: s.el.querySelector('#problem-note').value.trim(), settings: state.settings, catalog: state.catalog,
      challans: state.challans, events: state.events, defaultCatalog: DEFAULT_CATALOG, customers: state.customers, payments: state.payments,
    });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const res = await shareTextFile(`bolo-challan-problem-${stamp}.txt`, JSON.stringify(d, null, 1), `${state.settings.shopName} · ${t('report_problem')}`);
    if (res !== 'cancelled') s.close('sent');
  });
}

// ---------------------------------------------------------------- voice

function setVoice(mode, status, live) {
  const card = $('#voice-card');
  if (!card) return;
  card.dataset.state = mode;
  $('#voice-status').textContent = status;
  $('#voice-live').textContent = live ? `“${live}”` : mode === 'idle' ? t('mic_hint') : mode === 'listening' ? t('mic_listening_hint') : '';
  $('#mic').setAttribute('aria-label', mode === 'listening' ? t('mic_listening') : t('mic_idle'));
}

let voiceFor = 'order'; // 'order' (main mic) or 'customer' (mic next to the customer)
const custListening = (on) => $$('.cust-mic').forEach((b) => b.classList.toggle('is-listening', on));

function toggleMic(target = 'order') {
  if (!speechSupported()) { toast(t('mic_unsupported_hint')); if (target === 'order') $('#order-input')?.focus(); else openCustomerPicker(); return; }
  if (!rec) {
    rec = createRecognizer({
      lang: state.settings.speechLang,
      onStart: () => {
        buzz();
        const forCustomer = voiceFor === 'customer';
        setVoice('listening', t(forCustomer ? 'customer_listening' : 'mic_listening'));
        custListening(forCustomer);
      },
      onInterim: (txt) => setVoice('listening', t(voiceFor === 'customer' ? 'customer_listening' : 'mic_listening'), txt),
      onFinal: (alts) => {
        if (state.view !== 'bill') return;
        if (voiceFor === 'customer') customerFromSpeech(alts, 'voice', { direct: true });
        else handleUtterance(alts, 'voice');
      },
      onError: (code) => {
        if (code === 'aborted') return;
        const k = { 'not-allowed': 'mic_denied', 'service-not-allowed': 'mic_denied', 'no-speech': 'mic_nospeech', network: 'mic_network', 'audio-capture': 'mic_denied' }[code] || 'mic_error';
        if (k === 'mic_error') logError('speech', code);
        setVoice('error', t(k));
      },
      onEnd: () => { custListening(false); const c = $('#voice-card'); if (c?.dataset.state === 'listening') setVoice('idle', t('mic_idle')); },
    });
  }
  if (rec.active) { rec.stop(); return; }
  voiceFor = target;
  rec.setLang(state.settings.speechLang);
  rec.start();
}

// ---------------------------------------------------------------- save

async function saveChallan() {
  if (state.saving) return; // Enter held down / double tap must never make two bills
  const { lines } = state.cart;
  if (!lines.length) { toast(t('cart_empty_body')); return; }
  const pending = lines.find(needsReview);
  if (pending) { toast(t('review_first', { n: lines.filter(needsReview).length }), 'error'); renderCart(); scrollToLine(pending.uid); return; }
  // a name typed before v0.4 (or left unsaved): it must be a saved customer first
  if (state.cart.customer && !customerById(state.cart.customerId)) {
    if (!(await linkCartName())) return;
  }
  if (state.cart.payment === 'credit' && !customerById(state.cart.customerId)) { toast(t('customer_required'), 'error'); openCustomerPicker(); return; }
  if (state.saving) return;

  state.saving = true;
  const btn = $('[data-action="save"]');
  if (btn) btn.disabled = true;
  try {
    const ts = Date.now();
    // same item said twice ("એક કિલો જાર" … "બે કિલો જાર") = one line on the bill
    const chLines = mergedLines(lines).map(({ it, qty, amount }) => (
      { itemId: it.id, gu: it.gu, en: it.en, unit: it.unit, hue: Number(it.hue) || 0, service: !!it.service, qty, price: it.price, amount }));
    const sources = { voice: 0, text: 0, tap: 0 };
    for (const l of lines) sources[l.source] = (sources[l.source] || 0) + 1;
    const took = state.cart.startedAt ? ts - state.cart.startedAt : null;
    const challan = {
      ts, date: dateKey(ts), lines: chLines, total: chLines.reduce((s, l) => s + l.amount, 0),
      payment: state.cart.payment, customer: '', voided: false,
      durationMs: took > 0 && took <= MAX_BILL_MS ? took : null, sources, v: APP_VERSION,
    };
    const cust = customerById(state.cart.customerId);
    if (cust) {
      challan.customer = cust.name;
      challan.customerId = cust.id;
      // credit bills show what was already due, like the paper bill book
      if (challan.payment === 'credit') challan.dueBefore = balanceOf(cust, state.challans, state.payments);
    }
    const events = lines.filter((l) => l.source !== 'tap').map((l) => ({
      ts, source: l.source, transcript: l.transcript, alts: l.heardAlts, raw: l.raw, words: l.words, guess: l.guess,
      final: { itemId: l.itemId, qty: l.qty }, flagged: l.flagged,
      edited: l.edited || l.guess.itemId !== l.itemId || l.guess.qty !== l.qty,
    }));
    const saved = await db.saveChallan(challan, events);
    state.challans.unshift(saved);
    state.events.push(...events.map((e) => ({ ...e, challanNo: saved.no })));
    state.cart = emptyCart();
    buzz([10, 40, 10]);
    renderCart();
    renderToday();
    setVoice('idle', t('mic_idle'));
    showChallan(saved, true);
    scheduleDriveSync();
  } catch (err) {
    logError('save', err?.message, err?.stack);
    toast(`${t('error_toast')} (${err?.message || err})`, 'error');
    if (btn) btn.disabled = false;
  } finally {
    state.saving = false;
  }
}

function showChallan(ch, justSaved = false) {
  const s = openSheet({
    title: `${t('challan')} ${pad(ch.no)}`,
    className: 'sheet-challan',
    body: `
      ${justSaved ? `<div class="saved-banner">${icon('check', 18)} ${esc(t('saved'))}</div>` : ''}
      <div class="receipt-wrap">${receiptHTML(ch, state.settings)}</div>
      ${customerById(ch.customerId) ? customerLinkHTML(customerById(ch.customerId)) : ''}
      <div class="share-row">
        <button class="btn btn-wa" data-act="share">${icon('chat', 18)} ${esc(t('share_whatsapp'))}</button>
        <button class="btn btn-ghost" data-act="image">${icon('image', 18)} ${esc(t('share_image'))}</button>
        <button class="btn btn-ghost" data-act="print">${icon('printer', 18)} ${esc(t('print'))}</button>
      </div>
      ${justSaved
        ? `<button class="btn btn-primary btn-block btn-lg" data-act="next" data-primary>${icon('plus', 20)} ${esc(t('next_sale'))}<kbd class="hide-touch">Enter</kbd></button>`
        : ch.voided ? '' : `<button class="btn btn-danger-ghost btn-block" data-act="void">${icon('ban', 18)} ${esc(t('void'))}</button>`}`,
    onKey: (e) => {
      if (e.key === 'Enter' && justSaved && !e.target.closest('input,textarea')) { e.preventDefault(); s.close('next'); }
    },
    onClose: () => { if (justSaved && state.view === 'bill' && matchMedia('(pointer: fine)').matches) setTimeout(() => $('#order-input')?.focus(), 220); },
  });
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    try {
      if (act === 'next') s.close('next');
      if (act === 'customer') { s.close('customer'); location.hash = `#customers/${encodeURIComponent(ch.customerId)}`; }
      if (act === 'share') await shareChallan(ch, state.settings);
      if (act === 'image') download(`challan-${pad(ch.no)}.png`, await challanImage(ch, state.settings));
      if (act === 'print') printChallan(ch, state.settings);
      if (act === 'void') await voidChallan(ch, s);
    } catch (err) {
      logError('challan-' + act, err?.message, err?.stack);
      toast(t('error_toast'), 'error');
    }
  });
}

async function voidChallan(ch, sheet) {
  if (!(await confirmDialog(t('void_confirm', { no: pad(ch.no) }), { ok: t('void'), danger: true }))) return;
  const v = { ...ch, voided: true, voidedAt: Date.now() };
  await db.put('challans', v);
  state.challans = state.challans.map((c) => (c.no === v.no ? v : c));
  sheet.close('void');
  toast(t('void_done'), 'ok');
  renderToday();
  scheduleDriveSync();
  if (state.view === 'history') renderHistoryList();
  if (state.view === 'customers') renderCustomers();
}

// ================================================================ HISTORY view

function renderHistory() {
  $('#view-history').innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1>${esc(t('history_title'))}</h1><p class="muted">${esc(t('storage_info', { n: state.challans.length }))}</p></div>
      </div>
      <label class="search-box">${icon('search', 18)}<input id="hist-search" type="search" value="${esc(state.query)}" placeholder="${esc(t('search_ph'))}" aria-label="${esc(t('search_ph'))}" /></label>
      <div id="hist-list"></div>
    </div>`;
  $('#hist-search').addEventListener('input', (e) => { state.query = e.target.value; state.limit = 80; renderHistoryList(); });
  renderHistoryList();
}

function renderHistoryList() {
  const el = $('#hist-list');
  if (!el) return;
  const q = state.query.trim().toLowerCase();
  const qNo = q.replace(/^#?0*/, '');
  const list = !q ? state.challans : state.challans.filter((c) =>
    (qNo && String(c.no).includes(qNo)) || custName(c).toLowerCase().includes(q) ||
    c.lines.some((l) => (l.gu || '').toLowerCase().includes(q) || (l.en || '').toLowerCase().includes(q)));
  if (!state.challans.length) {
    el.innerHTML = `<div class="empty card">${icon('receipt', 32)}<h3>${esc(t('no_challans'))}</h3><p>${esc(t('no_challans_body'))}</p><a class="btn btn-primary" href="#bill">${icon('mic', 18)} ${esc(t('nav_bill'))}</a></div>`;
    return;
  }
  if (!list.length) { el.innerHTML = `<div class="empty">${esc(t('no_results'))}</div>`; return; }
  const shown = list.slice(0, state.limit);
  const groups = new Map();
  for (const c of shown) { if (!groups.has(c.date)) groups.set(c.date, []); groups.get(c.date).push(c); }
  const dayTotals = new Map();
  for (const c of list) if (!c.voided) { const [tot, n] = dayTotals.get(c.date) || [0, 0]; dayTotals.set(c.date, [tot + c.total, n + 1]); }
  el.innerHTML = [...groups].map(([date, cs]) => {
    const [tot, n] = dayTotals.get(date) || [0, 0];
    return `<div class="day-group">
      <div class="day-head"><b>${esc(dayLabel(date))}</b><span>${money(tot)} · ${esc(t('challans_n', { n }))}</span></div>
      <div class="card hist-card">${cs.map((c) => `
        <button class="hist-row ${c.voided ? 'is-void' : ''}" data-action="open-challan" data-no="${c.no}">
          <span class="hist-no">${pad(c.no)}</span>
          <span class="hist-main">
            <span class="hist-items">${esc(c.lines.map((l) => `${getLang() === 'en' ? l.en : l.gu} ${qtyText(l.qty, l.unit)}`).join(' · '))}</span>
            <span class="hist-sub">${esc(timeText(c.ts))} <span class="badge badge-${esc(c.payment)}">${esc(t('pay_' + c.payment))}</span>${custName(c) ? ` ${esc(custName(c))}` : ''}${c.voided ? ` <span class="badge badge-void">${esc(t('voided'))}</span>` : ''}${c.demo ? ` <span class="badge badge-demo">${esc(t('demo_badge'))}</span>` : ''}</span>
          </span>
          <span class="hist-amt">${money(c.total)}</span>
        </button>`).join('')}</div></div>`;
  }).join('') + (list.length > shown.length ? `<button class="btn btn-ghost btn-block" data-action="more">${esc(t('show_more'))}</button>` : '');
}

// ================================================================ REPORT view

function renderReport() {
  const today = new Date();
  if (!state.monthPinned) state.month = { y: today.getFullYear(), m: today.getMonth() }; // app left open past the 1st
  const { y, m } = state.month;
  const isNow = y === today.getFullYear() && m === today.getMonth();
  const r = computeReport(state.challans, state.events, state.catalog, y, m);
  $('#view-report').innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1>${esc(t('report_title'))}</h1></div>
        <div class="report-tools">
          <div class="month-nav">
            <button class="icon-btn" data-action="month" data-d="-1" aria-label="previous month">${icon('left', 20)}</button>
            <b>${esc(monthText(y, m))}</b>
            <button class="icon-btn" data-action="month" data-d="1" aria-label="next month" ${isNow ? 'disabled' : ''}>${icon('right', 20)}</button>
          </div>
          ${r.count ? `<button class="btn btn-ghost btn-sm" data-action="export-csv">${icon('download', 16)} ${esc(t('export_csv'))}</button>` : ''}
        </div>
      </div>
      <div id="report-body">${reportHTML(r)}</div>
    </div>`;
  const chart = $('.daily-chart');
  if (chart) mountDailyChart(chart, r);
  setDailyView(state.dailyView);
  state._report = r;
}

function setDailyView(v) {
  state.dailyView = v;
  const chart = $('.daily-chart');
  const table = $('.daily-table');
  if (!chart || !table) return;
  chart.hidden = v !== 'chart';
  table.hidden = v !== 'table';
  $$('[data-action="daily-view"]').forEach((b) => { b.classList.toggle('is-on', b.dataset.v === v); b.setAttribute('aria-selected', b.dataset.v === v); });
}

// ================================================================ SETTINGS + SETUP

function shopFields() {
  return `<div class="form-grid">
    ${field('shopName', t('shop_name'), 'text', '', 60)}
    ${field('phone', t('shop_phone'), 'tel', '', 20)}
    ${field('address', t('shop_address'), 'text', '', 80)}
  </div>`;
}

function upiFields() {
  const bad = state.settings.upiId && !validUpi(state.settings.upiId);
  return `<div class="form-grid">
    ${field('upiId', t('upi_id'), 'text', bad ? '' : t('upi_hint'), 80, bad ? t('upi_invalid') : '')}
    ${field('payee', t('payee_name'), 'text', '', 50)}
  </div>`;
}

function field(key, label, type = 'text', hint = '', max = 80, error = '') {
  return `<label class="field ${error ? 'is-error' : ''}"><span>${esc(label)}</span><input type="${type}" maxlength="${max}" value="${esc(state.settings[key] || '')}" data-setting="${key}" />${error ? `<small class="field-error">${esc(error)}</small>` : hint ? `<small class="muted">${esc(hint)}</small>` : ''}</label>`;
}

function priceRows(withToggle) {
  return state.catalog.map((c) => `
    <div class="cat-row ${c.active === false ? 'is-off' : ''}" style="--h:${Number(c.hue) || 0}">
      <span class="dot"></span>
      ${withToggle
        ? `<span class="cat-name"><b>${esc(c.gu)}</b><span>${esc(c.en)}</span></span>`
        : `<button class="cat-name" data-action="edit-item" data-id="${esc(c.id)}"><b>${esc(c.gu)}</b><span>${esc(c.en)}${c.active === false ? ` · ${esc(t('inactive'))}` : ''}</span></button>`}
      <label class="price-input"><span>₹</span><input type="number" inputmode="decimal" min="0" max="${MAX_PRICE}" step="any" value="${c.price}" data-price="${esc(c.id)}" aria-label="${esc(t('price'))} ${esc(c.gu)}" /><small>${esc(t(c.unit === 'pc' ? 'per_pc' : 'per_kg'))}</small></label>
      ${withToggle
        ? `<label class="switch switch-sm" aria-label="${esc(t('active'))} ${esc(c.gu)}"><input type="checkbox" data-active="${esc(c.id)}" ${c.active !== false ? 'checked' : ''} /><span class="switch-ui"></span></label>`
        : `<button class="icon-btn" data-action="edit-item" data-id="${esc(c.id)}" aria-label="${esc(t('edit_item'))}">${icon('pencil', 18)}</button>`}
    </div>`).join('');
}

/** Shared by Settings and first-run Setup: text settings, prices, on/off toggles. */
function bindSettingsInputs(root) {
  let timer;
  root.querySelectorAll('[data-setting]').forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
    state.settings[inp.dataset.setting] = inp.value.trim() ? inp.value : '';
    clearTimeout(timer);
    timer = setTimeout(() => {
      persistSettings();
      const brand = $('.brand-shop');
      if (brand) brand.textContent = state.settings.shopName;
    }, 300);
  }));
  root.querySelector('[data-setting="upiId"]')?.addEventListener('change', (e) => {
    const bad = e.target.value.trim() && !validUpi(e.target.value);
    const f = e.target.closest('.field');
    f.classList.toggle('is-error', !!bad);
    f.querySelector('small').textContent = bad ? t('upi_invalid') : t('upi_hint');
    f.querySelector('small').className = bad ? 'field-error' : 'muted';
  });
  root.querySelectorAll('[data-price]').forEach((inp) => inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    const item = itemById(inp.dataset.price);
    if (!(v >= 0) || v > MAX_PRICE) { toast(t(v > MAX_PRICE ? 'price_too_high' : 'price_required'), 'error'); inp.value = item?.price ?? ''; return; }
    state.catalog = state.catalog.map((c) => (c.id === inp.dataset.price ? { ...c, price: v } : c));
    state.settings.pricesEdited = true;
    persistCatalog(); persistSettings();
    toast(t('saved_settings'), 'ok');
  }));
  root.querySelectorAll('[data-active]').forEach((inp) => inp.addEventListener('change', () => {
    state.catalog = state.catalog.map((c) => (c.id === inp.dataset.active ? { ...c, active: inp.checked } : c));
    inp.closest('.cat-row').classList.toggle('is-off', !inp.checked);
    persistCatalog();
  }));
}

function renderSetup() {
  $('#view-setup').innerHTML = `
    <div class="page settings setup">
      <div class="setup-hero">${LOGO}<div><h1>${esc(t('setup_title'))}</h1><p class="muted">${esc(t('setup_sub'))}</p></div></div>
      <div class="seg" role="radiogroup" aria-label="${esc(t('language'))}">
        <button class="seg-btn ${getLang() === 'gu' ? 'is-on' : ''}" data-action="lang" data-l="gu">ગુજરાતી</button>
        <button class="seg-btn ${getLang() === 'en' ? 'is-on' : ''}" data-action="lang" data-l="en">English</button>
      </div>
      ${drive.driveConfigured() ? `<button class="btn btn-ghost btn-block" data-action="drive-restore">${icon('cloud', 18)} ${esc(t('setup_restore'))}</button>` : ''}
      <section class="card"><div class="card-head"><h3><span class="step-no">1</span> ${esc(t('shop'))}</h3></div>${shopFields()}</section>
      <section class="card"><div class="card-head"><h3><span class="step-no">2</span> ${esc(t('setup_upi'))}</h3></div>${upiFields()}</section>
      <section class="card"><div class="card-head"><h3><span class="step-no">3</span> ${esc(t('catalog'))}</h3></div>
        <div class="note note-warn">${icon('alert', 16)} ${esc(t('setup_prices_hint'))}</div>
        <div class="cat-list">${priceRows(true)}</div>
      </section>
      <button class="btn btn-primary btn-lg btn-block" data-action="setup-done">${icon('check', 20)} ${esc(t('setup_start'))}</button>
      <p class="foot muted small">Bolo Challan v${APP_VERSION} · ${BUILD}</p>
    </div>`;
  bindSettingsInputs($('#view-setup'));
}

async function finishSetup() {
  // the debounce may not have fired yet: read the inputs directly
  $$('#view-setup [data-setting]').forEach((inp) => { state.settings[inp.dataset.setting] = inp.value.trim() ? inp.value : ''; });
  if (!state.settings.shopName.trim()) { toast(t('shop_name_required'), 'error'); $('#view-setup [data-setting="shopName"]').focus(); return; }
  if (state.settings.upiId && !validUpi(state.settings.upiId)) { toast(t('upi_invalid'), 'error'); $('#view-setup [data-setting="upiId"]').focus(); return; }
  state.settings.setupDone = true;
  state.settings.pricesEdited = true;
  await persistSettings();
  await persistCatalog();
  state.persisted = await ensurePersistent();
  location.hash = '#bill';
  renderShell();
  route();
  openHelp();
}

function renderSettings() {
  const s = state.settings;
  const demoCount = state.challans.filter((c) => c.demo).length;
  const lastBackup = s.lastBackupAt ? t('backup_last', { d: dateTimeText(s.lastBackupAt) }) : t('backup_never');
  $('#view-settings').innerHTML = `
    <div class="page settings">
      <div class="page-head"><div><h1>${esc(t('settings_title'))}</h1></div></div>

      <section class="card">
        <div class="card-head"><h3>${icon('globe', 18)} ${esc(t('language'))}</h3></div>
        <div class="seg" role="radiogroup">
          <button class="seg-btn ${getLang() === 'gu' ? 'is-on' : ''}" data-action="lang" data-l="gu">ગુજરાતી</button>
          <button class="seg-btn ${getLang() === 'en' ? 'is-on' : ''}" data-action="lang" data-l="en">English</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h3>${icon('store', 18)} ${esc(t('shop'))}</h3></div>
        ${shopFields()}
        <div class="sub-block">${upiFields()}</div>
      </section>

      <section class="card">
        <div class="card-head"><h3>${icon('tag', 18)} ${esc(t('catalog'))}</h3><button class="btn btn-soft btn-sm" data-action="add-item">${icon('plus', 16)} ${esc(t('add_item'))}</button></div>
        ${s.pricesEdited ? '' : `<div class="note note-warn">${icon('alert', 16)} ${esc(t('sample_prices'))}</div>`}
        <p class="muted small">${esc(t('catalog_hint'))}</p>
        <div class="cat-list">${priceRows(false)}</div>
      </section>

      <section class="card">
        <div class="card-head"><h3>${icon('mic', 18)} ${esc(t('voice'))}</h3></div>
        <p class="status-line ${speechSupported() ? 'ok' : 'warn'}">${icon(speechSupported() ? 'check' : 'alert', 16)} ${esc(t(speechSupported() ? 'voice_status_ok' : 'voice_status_no'))}</p>
        <label class="field"><span>${esc(t('speech_lang'))}</span>
          <select data-setting="speechLang">
            ${[['gu-IN', 'ગુજરાતી (gu-IN)'], ['en-IN', 'English India (en-IN)']].map(([v, l]) => `<option value="${v}" ${s.speechLang === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </label>
        <p class="muted small hide-touch">${esc(t('shortcuts'))}</p>
      </section>

      <section class="card">
        <div class="card-head"><h3>${icon('lock', 18)} ${esc(t('pin_title'))}</h3></div>
        ${pinIsOn(s) ? `
          <p class="status-line ok">${icon('check', 16)} ${esc(t('pin_on_status', { m: Math.round(LOCK_AFTER_MS / 60000) }))}</p>
          <div class="btn-row">
            <button class="btn btn-soft" data-action="lock-now">${icon('lock', 18)} ${esc(t('lock_now'))}</button>
            <button class="btn btn-ghost" data-action="pin-change">${esc(t('pin_change'))}</button>
            <button class="btn btn-ghost" data-action="pin-remove">${esc(t('pin_remove'))}</button>
          </div>` : `
          <p class="muted small">${esc(t('pin_off_hint'))}</p>
          <div class="btn-row"><button class="btn btn-primary" data-action="pin-set">${icon('lock', 18)} ${esc(t('pin_set'))}</button></div>`}
      </section>

      ${drive.driveConfigured() ? `
      <section class="card">
        <div class="card-head"><h3>${icon('cloud', 18)} ${esc(t('drive_title'))}</h3></div>
        <p class="muted small">${esc(t('drive_hint'))}</p>
        ${s.driveEmail ? `
          <p class="status-line ok">${icon('check', 16)} ${esc(t('drive_connected', { email: s.driveEmail }))}</p>
          <p class="muted small">${esc(s.lastDriveAt ? t('drive_last', { d: dateTimeText(s.lastDriveAt) }) : t('drive_never'))}</p>
          <div class="btn-row">
            <button class="btn btn-primary" data-action="drive-backup">${icon('cloud', 18)} ${esc(t('drive_backup_now'))}</button>
            <button class="btn btn-ghost" data-action="drive-restore">${icon('download', 18)} ${esc(t('drive_restore'))}</button>
          </div>
          <div class="sub-block"><button class="btn-link" data-action="drive-disconnect">${esc(t('drive_disconnect'))}</button></div>` : `
          <div class="btn-row"><button class="btn btn-primary" data-action="drive-connect">${icon('cloud', 18)} ${esc(t('drive_connect'))}</button></div>`}
      </section>` : ''}

      <section class="card">
        <div class="card-head"><h3>${icon('database', 18)} ${esc(t('data'))}</h3></div>
        <p class="status-line ${state.persisted ? 'ok' : 'warn'}">${icon(state.persisted ? 'shield' : 'alert', 16)} ${esc(t(state.persisted ? 'storage_ok' : 'storage_no'))}</p>
        <p class="muted small">${esc(t('data_hint'))} ${esc(t('storage_info', { n: realChallans().length }))} · ${esc(lastBackup)}</p>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="backup">${icon('upload', 18)} ${esc(t('backup_send'))}</button>
          <label class="btn btn-ghost">${icon('download', 18)} ${esc(t('restore'))}<input type="file" accept=".txt,.json,text/plain,application/json" id="restore-file" hidden /></label>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h3>${icon('help', 18)} ${esc(t('help'))}</h3></div>
        <div class="btn-row">
          <button class="btn btn-ghost" data-action="help">${icon('help', 18)} ${esc(t('help_title'))}</button>
          <button class="btn btn-ghost" data-action="problem">${icon('bug', 18)} ${esc(t('report_problem'))}</button>
        </div>
      </section>

      ${s.devMode ? `
      <section class="card card-dev">
        <div class="card-head"><h3>${icon('sliders', 18)} ${esc(t('dev_tools'))}</h3><button class="btn-link" data-action="dev-off">${esc(t('dev_off'))}</button></div>
        <p class="muted small">${esc(t('demo_hint'))}</p>
        ${drive.driveConfigured() ? '' : '<p class="muted small">Google Drive backup is off: set GOOGLE_CLIENT_ID in js/config.js (see PILOT.md).</p>'}
        <div class="btn-row">
          <button class="btn btn-soft" data-action="demo-load">${icon('sparkle', 18)} ${esc(t('demo_load'))}</button>
          ${demoCount ? `<button class="btn btn-ghost" data-action="demo-clear">${icon('trash', 18)} ${esc(t('demo_clear'))} (${demoCount})</button>` : ''}
          <button class="btn btn-ghost" data-action="export-log">${icon('download', 18)} ${esc(t('export_log'))}</button>
        </div>
        <div class="sub-block"><button class="btn btn-danger-ghost" data-action="reset">${icon('trash', 18)} ${esc(t('reset_all'))}</button></div>
      </section>` : ''}
      <button class="foot muted small version-btn" data-action="version-tap">Bolo Challan v${APP_VERSION} · ${BUILD} · ₹0 stack · offline-first</button>
    </div>`;

  bindSettingsInputs($('#view-settings'));
  if (drive.driveConfigured() && navigator.onLine) drive.loadGis().catch(() => {}); // ready before the tap
  $('#restore-file').addEventListener('change', (e) => { restoreBackup(e.target.files[0]); e.target.value = ''; });
}

function openItemEditor(id) {
  const existing = itemById(id);
  const it = existing || { id: '', gu: '', en: '', unit: 'kg', price: '', hue: Math.floor(Math.random() * 360), aliases: [], active: true };
  const s = openSheet({
    title: existing ? t('edit_item') : t('new_item'),
    body: `<form class="item-form" autocomplete="off">
      <label class="field"><span>${esc(t('name_gu'))}</span><input name="gu" maxlength="40" value="${esc(it.gu)}" ${existing ? '' : 'autofocus'} /></label>
      <label class="field"><span>${esc(t('name_en'))}</span><input name="en" maxlength="40" value="${esc(it.en)}" /></label>
      <div class="form-row">
        <label class="field"><span>${esc(t('price'))}</span><input name="price" type="number" inputmode="decimal" min="0" max="${MAX_PRICE}" step="any" value="${esc(it.price)}" /></label>
        <div class="field"><span>${esc(t('unit'))}</span><div class="seg" role="radiogroup">
          <button type="button" class="seg-btn ${it.unit !== 'pc' ? 'is-on' : ''}" data-unit="kg">${esc(t('unit_kg'))}</button>
          <button type="button" class="seg-btn ${it.unit === 'pc' ? 'is-on' : ''}" data-unit="pc">${esc(t('unit_pc'))}</button></div></div>
      </div>
      <label class="field"><span>${esc(t('aliases'))}</span><textarea name="aliases" rows="3" maxlength="1000">${esc((it.aliases || []).join(', '))}</textarea><small class="muted">${esc(t('aliases_hint'))}</small></label>
      <label class="switch"><input type="checkbox" name="active" ${it.active !== false ? 'checked' : ''} /><span class="switch-ui"></span>${esc(t('active'))}</label>
      <div class="row-actions">
        ${existing ? `<button type="button" class="btn btn-danger-ghost" data-del>${icon('trash', 18)} ${esc(t('delete'))}</button>` : '<span></span>'}
        <button type="submit" class="btn btn-primary" data-primary>${icon('check', 18)} ${esc(t('save'))}</button>
      </div></form>`,
  });
  const form = s.el.querySelector('form');
  let unit = it.unit;
  form.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => { unit = b.dataset.unit; form.querySelectorAll('[data-unit]').forEach((x) => x.classList.toggle('is-on', x === b)); }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const gu = f.get('gu').trim();
    const en = f.get('en').trim();
    const price = parseFloat(f.get('price'));
    if (!gu && !en) { toast(t('name_required'), 'error'); return; }
    if (!(price >= 0) || price > MAX_PRICE) { toast(t(price > MAX_PRICE ? 'price_too_high' : 'price_required'), 'error'); return; }
    const next = {
      ...it, gu: gu || en, en: en || gu, price, unit, active: form.querySelector('[name="active"]').checked,
      aliases: [...new Set(f.get('aliases').split(/[,\n]/).map((a) => a.trim()).filter(Boolean))],
      id: it.id || `item-${Date.now().toString(36)}`,
    };
    state.catalog = existing ? state.catalog.map((c) => (c.id === it.id ? next : c)) : [...state.catalog, next];
    if (existing && price !== existing.price) state.settings.pricesEdited = true;
    persistCatalog(); persistSettings();
    s.close('ok');
    toast(t('saved_settings'), 'ok');
    renderSettings();
  });
  s.el.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog(t('delete_item_confirm', { item: it.gu }), { ok: t('delete'), danger: true }))) return;
    state.catalog = state.catalog.filter((c) => c.id !== it.id);
    persistCatalog();
    s.close('del');
    renderSettings();
  });
}

// ================================================================ CUSTOMERS

const customerById = (id) => (id ? state.customers.find((c) => c.id === id) : null);
/** The name to show for a bill: the customer's current name (renamed since?), else the name on the bill. */
const custName = (ch) => customerById(ch.customerId)?.name || ch.customer || '';
const dueText = (due) => (due > 0 ? t('due_n', { n: money(due) }) : due < 0 ? t('advance_n', { n: money(-due) }) : t('no_due'));
const hueOf = (id) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
function initial(name) {
  const s = String(name || '').trim();
  if (!s) return '?';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter().segment(s)][0].segment.toUpperCase();
  return s[0].toUpperCase();
}
const avatarHTML = (c, cls = '') => `<span class="avatar ${cls}" style="--h:${hueOf(c.id)}" aria-hidden="true">${esc(initial(c.name))}</span>`;

function refreshCustomerViews() {
  if (state.view === 'customers') renderCustomers();
  if (state.view === 'bill') renderCart();
}

// ---------------------------------------------------------------- in the bill

function cartCustomerHTML() {
  const c = customerById(state.cart.customerId);
  const due = c ? balanceOf(c, state.challans, state.payments) : 0;
  const needed = state.cart.payment === 'credit' && !c;
  const listening = rec?.active && voiceFor === 'customer';
  let text;
  if (c) text = `<b>${esc(c.name)}</b><small class="${due > 0 ? 'due' : ''}">${esc(dueText(due))}</small>`;
  else if (state.cart.customer) text = `<b>${esc(state.cart.customer)}</b><small>${esc(t('customer_unsaved'))}</small>`;
  else text = `<span class="ph">${esc(t(needed ? 'customer_required' : 'customer_ph'))}</span>`;
  return `<div class="cust-cart ${needed ? 'is-required' : ''}">
    <button class="cust-cart-pick" data-action="customer-pick">${c ? avatarHTML(c, 'avatar-sm') : icon('user', 18)}<span class="cust-cart-text">${text}</span></button>
    ${c || state.cart.customer ? `<button class="icon-btn" data-action="customer-clear" aria-label="${esc(t('remove'))}">${icon('x', 18)}</button>` : ''}
    ${speechSupported() ? `<button class="icon-btn cust-mic ${listening ? 'is-listening' : ''}" data-action="customer-mic" aria-label="${esc(t('customer_say'))}">${icon('mic', 20)}</button>` : ''}
  </div>`;
}

function setCartCustomer(c, { quiet = false } = {}) {
  state.cart.customerId = c.id;
  state.cart.customer = c.name;
  saveCart();
  buzz(15);
  if (state.view === 'bill') { renderCart(); setVoice('done', t('customer'), c.name); }
  if (!quiet) {
    const due = balanceOf(c, state.challans, state.payments);
    toast(due > 0 ? `${c.name} · ${t('due_n', { n: money(due) })}` : c.name, 'ok');
  }
}

/**
 * Customer words in what he said. Returns true (handled: it was a name or a
 * payment word), { rest } (a saved customer was named inside an order: rest is
 * the order), or false (an ordinary order).
 * direct: from the mic next to the customer box, so it is a name whatever it sounds like.
 */
function customerFromSpeech(alternatives, source, { direct = false } = {}) {
  const reads = alternatives.map(readCustomerSpeech);
  const r = reads.find((x) => x.keyword && x.name && !x.qty) || reads[0];
  if (!direct && r.qty) {
    // "બે કિલો ઘઉં રમેશભાઈ ખાતે": only a sure match on a saved customer is taken out of the order
    const hit = customerInOrder(alternatives[0], state.customers, state.catalog);
    if (!hit) return false;
    if (r.payment) state.cart.payment = r.payment;
    setCartCustomer(hit.customer, { quiet: true });
    return { rest: hit.rest };
  }
  if (direct || r.keyword) {
    if (r.payment) state.cart.payment = r.payment;
    const names = (direct ? reads : reads.filter((x) => !x.qty)).map((x) => x.name).filter(looksLikeName);
    if (!names.length) {
      renderCart();
      if (r.payment) { buzz(15); setVoice('done', t('pay_set', { p: t('pay_' + r.payment) })); } else setVoice('error', t('nothing_understood'), alternatives[0]);
      if (state.cart.payment === 'credit' && !customerById(state.cart.customerId)) toast(t('customer_say_now'));
      return true;
    }
    resolveSpokenName(names);
    return true;
  }
  // no customer word: an order, unless it is plainly a name (no quantity, no item)
  const names = reads.filter((x) => !x.qty).map((x) => x.name).filter(looksLikeName);
  if (!names.length) return false;
  const parse = pickBestParse(alternatives, state.catalog);
  const itemish = parse.lines.find((l) => l.itemId || l.parsedQty);
  const m = matchAny(names, state.customers);
  if (itemish) {
    // a weak item guess with no quantity loses to a sure customer match
    if (m.confident && !itemish.parsedQty && m.top.score > (itemish.score || 0)) { setCartCustomer(m.top.customer); return true; }
    return false;
  }
  resolveSpokenName(names, m);
  return true;
}

/** A sure match is used; anything else is asked: one of these, or a new customer? */
function resolveSpokenName(names, m = matchAny(names, state.customers)) {
  if (m.confident) { setCartCustomer(m.top.customer); return; }
  const heard = names[0];
  setVoice('done', t('heard'), heard);
  const candidates = m.candidates.filter((x) => x.score >= 0.62).slice(0, 3).map((x) => x.customer);
  openCustomerForm({ name: tidyName(heard), heard, candidates }).then((c) => { if (c) setCartCustomer(c); });
}

/**
 * He picked a saved customer after the voice heard another spelling: remember it
 * for next time. Not when the words also fit someone else ("રમેશભાઈ" with two
 * Rameshes must keep asking).
 */
function learnCustomerAlias(c, heard) {
  const w = tidyName(heard);
  if (!w || sameName(w, c.name) || (c.aliases || []).some((a) => sameName(a, w))) return;
  if (matchCustomer(w, state.customers.filter((x) => x.id !== c.id)).candidates.some((x) => x.score >= 0.62)) return;
  const save = (aliases) => {
    const next = { ...customerById(c.id), aliases, updatedAt: Date.now() };
    state.customers = state.customers.map((x) => (x.id === c.id ? next : x));
    db.put('customers', next).catch((e) => logError('db', e?.message, e?.stack));
  };
  save([...(c.aliases || []), w].slice(-20));
  // after the "customer set" toast, so this one (with Undo) is the one he sees
  setTimeout(() => toast(t('customer_learned', { w, name: c.name }), 'ok', { label: t('undo'), onClick: () => save((customerById(c.id).aliases || []).filter((a) => a !== w)) }), 50);
}

/** A typed name from before v0.4 left in the cart: link it to a saved customer (asking if it's new). */
async function linkCartName() {
  const name = state.cart.customer;
  const exact = state.customers.find((c) => sameName(c.name, name));
  const c = exact || await openCustomerForm({
    name: tidyName(name), heard: name,
    candidates: matchCustomer(name, state.customers).candidates.filter((x) => x.score >= 0.62).slice(0, 3).map((x) => x.customer),
  });
  if (!c) return null;
  setCartCustomer(c, { quiet: true });
  return c;
}

/** Rows for a search: names/phones containing the text first, then names that sound alike. */
function searchCustomers(q, sums) {
  const recent = (c) => sums.get(c.id)?.lastTs || c.createdAt || 0;
  if (!q) return [...state.customers].sort((a, b) => recent(b) - recent(a)).map((c) => ({ c, strong: false }));
  const ql = q.toLowerCase();
  const qd = q.replace(/\D/g, '');
  const hits = state.customers.filter((c) => c.name.toLowerCase().includes(ql) || (c.aliases || []).some((a) => a.toLowerCase().includes(ql))
    || (qd.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(qd)));
  const m = matchCustomer(q, state.customers);
  const alike = m.candidates.filter((x) => x.score >= 0.6 && !hits.includes(x.customer));
  return [...hits.map((c) => ({ c, strong: true })), ...alike.map((x) => ({ c: x.customer, strong: m.confident && x === m.top }))];
}

function customerRowHTML(c, s, { attr = 'data-action="open-customer"', month = false } = {}) {
  const due = s?.balance || 0;
  const days = s?.dueSince ? Math.floor((Date.now() - s.dueSince) / DAY) : 0;
  const sub = [c.phone, month && s?.monthTotal ? `${t('kpi_this_month')} ${money(s.monthTotal)}` : s?.lastTs ? t('last_visit', { d: agoText(s.lastTs) }) : t('never_bought')].filter(Boolean).join(' · ');
  return `<button class="cust-item" ${attr} data-id="${esc(c.id)}">
    ${avatarHTML(c)}
    <span class="cust-main"><span class="cust-name"><b>${esc(c.name)}</b>${c.demo ? ` <span class="badge badge-demo">${esc(t('demo_badge'))}</span>` : ''}</span><span class="cust-sub">${esc(sub)}</span></span>
    <span class="cust-due ${due > 0 ? 'is-due' : due < 0 ? 'is-adv' : 'is-clear'}">${due ? money(Math.abs(due)) : icon('check', 16)}${due > 0 && days >= 1 ? `<small class="${days >= 30 ? 'old' : ''}">${esc(t('due_since', { n: days }))}</small>` : due < 0 ? `<small>${esc(t('payment_entry'))}</small>` : ''}</span>
  </button>`;
}

function openCustomerPicker() {
  const sums = summarize(state.customers, state.challans, state.payments);
  const s = openSheet({
    title: t('customer_pick'),
    className: 'sheet-picker',
    body: `
      <div class="picker-top">
        <label class="search-box">${icon('search', 18)}<input id="cust-q" type="search" placeholder="${esc(t('customer_search'))}" aria-label="${esc(t('customer_search'))}" autocomplete="off" enterkeyhint="go" ${matchMedia('(pointer: fine)').matches ? 'autofocus' : ''} /></label>
        ${speechSupported() ? `<button class="btn btn-soft picker-mic" data-mic aria-label="${esc(t('customer_say'))}">${icon('mic', 20)}</button>` : ''}
      </div>
      <div class="cust-pick-list card hist-card"></div>`,
  });
  const input = s.el.querySelector('#cust-q');
  const list = s.el.querySelector('.cust-pick-list');
  let rows = [];
  const draw = () => {
    const q = input.value.trim();
    rows = searchCustomers(q, sums).slice(0, 60);
    list.innerHTML = `<button class="cust-item cust-item-new" data-new>${icon('plus', 20)}<span class="cust-main"><b>${esc(q ? `${t('customer_new')}: ${tidyName(q)}` : t('customer_new'))}</b></span></button>
      ${rows.map(({ c }) => customerRowHTML(c, sums.get(c.id), { attr: 'data-pick' })).join('')}`;
  };
  const pick = (c) => { s.close('ok'); setCartCustomer(c); };
  const createNew = () => {
    const name = tidyName(input.value);
    s.close('new');
    openCustomerForm({ name }).then((c) => { if (c) setCartCustomer(c); });
  };
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick], [data-new]');
    if (!b) return;
    if (b.hasAttribute('data-new')) createNew();
    else { const c = customerById(b.dataset.id); if (c) pick(c); }
  });
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = input.value.trim();
    const exact = rows.find(({ c }) => sameName(c.name, q));
    const strong = rows.filter((r) => r.strong);
    if (exact) pick(exact.c);
    else if (strong.length === 1) pick(strong[0].c);
    else if (q && !rows.length) createNew();
  });
  s.el.querySelector('[data-mic]')?.addEventListener('click', () => { s.close('mic'); toggleMic('customer'); });
  draw();
}

/**
 * New customer (also "is this a new customer?" after the voice heard a name
 * that isn't saved) or edit. Resolves with the customer, or null if cancelled.
 */
function openCustomerForm({ existing = null, name = '', heard = '', candidates = [] } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const c = existing || { name, phone: '', opening: 0, aliases: [] };
    const used = existing && (state.challans.some((ch) => ch.customerId === existing.id) || state.payments.some((p) => p.customerId === existing.id));
    const s = openSheet({
      title: existing ? t('customer_edit') : heard ? t('customer_new_q') : t('customer_new'),
      body: `
        ${heard ? `<p class="confirm-msg">${esc(t('customer_not_found', { name: tidyName(heard) }))}</p>` : ''}
        ${candidates.length ? `<div class="cust-cands"><div class="rv-q">${esc(t('customer_maybe'))}</div><div class="chips">
          ${candidates.map((x) => `<button type="button" class="chip chip-pick" data-pick="${esc(x.id)}">${avatarHTML(x, 'avatar-xs')} ${esc(x.name)}</button>`).join('')}</div></div>` : ''}
        <form class="item-form" autocomplete="off">
          <label class="field"><span>${esc(t('customer_name'))}</span><input name="name" maxlength="${MAX_NAME}" value="${esc(c.name)}" ${!existing && !heard ? 'autofocus' : ''} /></label>
          <label class="field"><span>${esc(t('customer_phone'))}</span><input name="phone" type="tel" inputmode="tel" maxlength="16" value="${esc(c.phone || '')}" /></label>
          <label class="field"><span>${esc(t('customer_opening'))}</span><input name="opening" type="number" inputmode="numeric" step="1" value="${c.opening ? esc(c.opening) : ''}" /><small class="muted">${esc(t('customer_opening_hint'))}</small></label>
          ${existing ? `<label class="field"><span>${esc(t('customer_aliases'))}</span><input name="aliases" maxlength="400" value="${esc((c.aliases || []).join(', '))}" /><small class="muted">${esc(t('customer_aliases_hint'))}</small></label>` : ''}
          <div class="row-actions">
            ${existing && !used ? `<button type="button" class="btn btn-danger-ghost" data-del>${icon('trash', 18)} ${esc(t('delete'))}</button>` : `<button type="button" class="btn btn-ghost" data-close>${esc(t('cancel'))}</button>`}
            <button type="submit" class="btn btn-primary" data-primary>${icon('check', 18)} ${esc(existing ? t('save') : t('customer_save_new'))}</button>
          </div>
        </form>`,
      onClose: () => resolve(result),
    });
    const form = s.el.querySelector('form');
    s.el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
      const x = customerById(b.dataset.pick);
      if (!x) return;
      if (heard) learnCustomerAlias(x, heard);
      result = customerById(x.id);
      s.close('ok');
    }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const nm = tidyName(f.get('name'));
      if (!nm) { toast(t('name_required'), 'error'); form.querySelector('[name="name"]').focus(); return; }
      const rawPhone = String(f.get('phone') || '').trim();
      const phone = cleanPhone(rawPhone);
      if (rawPhone && !phone) { toast(t('phone_invalid'), 'error'); form.querySelector('[name="phone"]').focus(); return; }
      const opening = rupees(f.get('opening') || 0);
      if (Math.abs(opening) > 10000000) { toast(t('amount_invalid'), 'error'); return; }
      if (!existing) {
        const twin = state.customers.find((x) => sameName(x.name, nm));
        if (twin) {
          // the same name twice is almost always the same person; a second Ramesh gets a surname
          if (await confirmDialog(t('customer_exists', { name: twin.name }), { ok: t('customer_same') })) { result = twin; s.close('ok'); }
          return;
        }
      }
      let saved;
      if (existing) {
        const aliases = [...new Set(String(f.get('aliases') || '').split(/[,\n]/).map(tidyName).filter(Boolean))].slice(0, 20);
        saved = { ...existing, name: nm, phone, opening, aliases, updatedAt: Date.now() };
      } else {
        saved = newCustomer({ name: nm, phone, opening });
      }
      try { await db.put('customers', saved); } catch (err) { logError('db', err?.message, err?.stack); toast(t('error_toast'), 'error'); return; }
      state.customers = existing ? state.customers.map((x) => (x.id === saved.id ? saved : x)) : [...state.customers, saved];
      if (state.cart.customerId === saved.id) { state.cart.customer = saved.name; saveCart(); }
      result = saved;
      s.close('ok');
      toast(t('customer_saved'), 'ok');
      scheduleDriveSync();
      refreshCustomerViews();
    });
    s.el.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(t('customer_delete_q', { name: existing.name }), { ok: t('delete'), danger: true }))) return;
      await db.remove('customers', [existing.id]);
      state.customers = state.customers.filter((x) => x.id !== existing.id);
      if (state.cart.customerId === existing.id) { state.cart.customerId = null; state.cart.customer = ''; saveCart(); }
      s.close('del');
      toast(t('customer_deleted'), 'ok');
      scheduleDriveSync();
      if (state.view === 'customers') { if (state.custId === existing.id) location.hash = '#customers'; else renderCustomers(); }
    });
  });
}

function customerLinkHTML(c) {
  return `<button class="cust-link" data-act="customer">${avatarHTML(c, 'avatar-sm')}<span><b>${esc(c.name)}</b><small>${esc(dueText(balanceOf(c, state.challans, state.payments)))}</small></span>${icon('right', 18)}</button>`;
}

// ---------------------------------------------------------------- customers page

function renderCustomers() {
  const c = customerById(state.custId);
  if (state.custId && !c) { state.custId = null; history.replaceState(null, '', '#customers'); }
  if (c) renderCustomerDetail(c);
  else renderCustomerList();
}

function renderCustomerList() {
  const sums = summarize(state.customers, state.challans, state.payments);
  const d = new Date();
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const owing = [...sums.values()].filter((s) => s.balance > 0);
  const totalDue = owing.reduce((a, s) => a + s.balance, 0);
  const received = state.payments.filter((p) => !p.voided && p.ts >= monthStart).reduce((a, p) => a + p.amount, 0);
  const creditMonth = state.challans.filter((c) => !c.voided && c.payment === 'credit' && c.ts >= monthStart).reduce((a, c) => a + c.total, 0);
  const old = owing.filter((s) => s.dueSince && Date.now() - s.dueSince >= 30 * DAY).length;
  const sorts = [['due', 'sort_due'], ['recent', 'sort_recent'], ['top', 'sort_top'], ['name', 'sort_name']];
  $('#view-customers').innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1>${esc(t('customers_title'))}</h1><p class="muted">${esc(t('customers_n', { n: state.customers.length }))}</p></div>
        <button class="btn btn-primary" data-action="customer-new">${icon('plus', 18)} ${esc(t('customer_new'))}</button>
      </div>
      ${state.customers.length ? `
      <div class="kpis">
        <div class="kpi kpi-hero"><span class="kpi-label">${esc(t('total_due'))}</span><span class="kpi-value">${money(totalDue)}</span><span class="kpi-note">${esc(t('due_customers', { n: owing.length }))}</span></div>
        <div class="kpi"><span class="kpi-label">${esc(t('month_received'))}</span><span class="kpi-value">${money(received)}</span></div>
        <div class="kpi"><span class="kpi-label">${esc(t('month_credit'))}</span><span class="kpi-value">${money(creditMonth)}</span></div>
        <div class="kpi"><span class="kpi-label">${esc(t('old_dues'))}</span><span class="kpi-value ${old ? 'is-warn' : ''}">${old}</span></div>
      </div>
      <div class="cust-tools">
        <label class="search-box">${icon('search', 18)}<input id="cust-search" type="search" value="${esc(state.custQuery)}" placeholder="${esc(t('customer_search'))}" aria-label="${esc(t('customer_search'))}" autocomplete="off" /></label>
        <div class="seg seg-sm" role="radiogroup" aria-label="sort">${sorts.map(([k, l]) => `<button class="seg-btn ${state.custSort === k ? 'is-on' : ''}" role="radio" aria-checked="${state.custSort === k}" data-action="cust-sort" data-s="${k}">${esc(t(l))}</button>`).join('')}</div>
      </div>
      <div id="cust-list"></div>` : `
      <div class="empty card">${icon('users', 32)}<h3>${esc(t('no_customers'))}</h3><p>${esc(t('no_customers_body'))}</p>
        <button class="btn btn-primary" data-action="customer-new">${icon('plus', 18)} ${esc(t('customer_new'))}</button></div>`}
    </div>`;
  $('#cust-search')?.addEventListener('input', (e) => { state.custQuery = e.target.value; drawCustomerRows(sums); });
  drawCustomerRows(sums);
}

function drawCustomerRows(sums) {
  const el = $('#cust-list');
  if (!el) return;
  const q = state.custQuery.trim();
  const list = searchCustomers(q, sums).map((r) => r.c);
  if (!q) {
    const s = (c) => sums.get(c.id);
    const recent = (c) => s(c).lastTs || c.createdAt || 0;
    const by = {
      due: (a, b) => s(b).balance - s(a).balance || recent(b) - recent(a),
      recent: (a, b) => recent(b) - recent(a),
      top: (a, b) => s(b).monthTotal - s(a).monthTotal || s(b).total - s(a).total,
      name: (a, b) => a.name.localeCompare(b.name, locale()),
    };
    list.sort(by[state.custSort] || by.due);
  }
  el.innerHTML = list.length
    ? `<div class="card hist-card">${list.slice(0, 300).map((c) => customerRowHTML(c, sums.get(c.id), { month: state.custSort === 'top' })).join('')}</div>`
    : `<div class="empty">${esc(t('no_results'))}</div>`;
}

const monthShort = ({ y, m }) => new Date(y, m, 1).toLocaleDateString(locale(), { month: 'short' });

function renderCustomerDetail(c) {
  const d = customerDetail(c, state.challans, state.payments);
  const bal = d.balance;
  const days = d.dueSince ? Math.floor((Date.now() - d.dueSince) / DAY) : 0;
  const maxMonth = Math.max(...d.months.map((m) => m.total), 1);
  const maxItem = d.items[0]?.amount || 1;
  const payTotal = d.pay.cash + d.pay.upi + d.pay.credit;
  const ledger = d.ledger.filter((e) => state.ledgerAll || e.kind !== 'bill' || e.ref.payment === 'credit');
  const shownRows = ledger.slice(0, state.ledgerLimit);
  const since = d.firstTs && d.firstTs < (c.createdAt || Infinity) ? d.firstTs : c.createdAt;
  $('#view-customers').innerHTML = `
  <div class="page cust-page">
    <a class="back-link" href="#customers">${icon('left', 18)} ${esc(t('customers_title'))}</a>
    <section class="card cust-hero">
      <div class="cust-id">
        ${avatarHTML(c, 'avatar-lg')}
        <div class="cust-id-text">
          <h1>${esc(c.name)}${c.demo ? ` <span class="badge badge-demo">${esc(t('demo_badge'))}</span>` : ''}</h1>
          <p class="muted">${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a> · ` : ''}${since ? esc(t('customer_since', { d: dateText(since) })) : ''}</p>
        </div>
        <button class="btn btn-ghost btn-sm" data-action="customer-edit" data-id="${esc(c.id)}">${icon('pencil', 16)} ${esc(t('edit'))}</button>
      </div>
      <div class="due-box ${bal > 0 ? 'is-due' : bal < 0 ? 'is-adv' : 'is-clear'}">
        <span class="due-label">${esc(t(bal > 0 ? 'balance_due' : bal < 0 ? 'balance_advance' : 'balance_clear'))}</span>
        <span class="due-value">${money(Math.abs(bal))}</span>
        <span class="due-note">${esc([bal > 0 && days >= 1 ? t('due_since', { n: days }) : '', d.lastPaidTs ? t('last_paid', { d: agoText(d.lastPaidTs) }) : ''].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="cust-actions">
        <button class="btn btn-primary" data-action="payment-new" data-id="${esc(c.id)}">${icon('wallet', 18)} ${esc(t('take_payment'))}</button>
        ${c.phone && bal > 0 ? `<button class="btn btn-wa" data-action="customer-remind" data-id="${esc(c.id)}">${icon('chat', 18)} ${esc(t('remind_wa'))}</button>` : ''}
        <button class="btn btn-ghost" data-action="customer-bill" data-id="${esc(c.id)}">${icon('plus', 18)} ${esc(t('new_bill_for'))}</button>
        ${c.phone ? `<a class="btn btn-ghost" href="tel:${esc(c.phone)}">${icon('phone', 18)} ${esc(t('call'))}</a>` : ''}
      </div>
    </section>

    <div class="kpis kpis-2">
      <div class="kpi"><span class="kpi-label">${esc(t('kpi_all_time'))}</span><span class="kpi-value">${money(d.total)}</span><span class="kpi-note">${esc(t('challans_n', { n: d.count }))}</span></div>
      <div class="kpi"><span class="kpi-label">${esc(t('kpi_this_month'))}</span><span class="kpi-value">${money(d.monthTotal)}</span><span class="kpi-note">${esc(t('prev_month_n', { n: money(d.prevMonthTotal) }))}</span></div>
      <div class="kpi"><span class="kpi-label">${esc(t('kpi_avg_bill'))}</span><span class="kpi-value">${money(d.avg)}</span></div>
      <div class="kpi"><span class="kpi-label">${esc(t('kpi_rhythm'))}</span><span class="kpi-value kpi-text">${d.avgGapDays ? esc(t('every_n_days', { n: d.avgGapDays })) : '—'}</span>${d.lastTs ? `<span class="kpi-note">${esc(t('last_visit', { d: agoText(d.lastTs) }))}</span>` : ''}</div>
    </div>

    <div class="report-grid">
      <section class="card">
        <div class="card-head"><h3>${icon('chart', 18)} ${esc(t('months_6'))}</h3></div>
        <div class="mbars">${d.months.map((m) => `
          <div class="mbar"><span class="mbar-label">${esc(monthShort(m))}</span><span class="bar-track"><span class="bar-fill" style="width:${(m.total / maxMonth) * 100}%"></span></span><span class="mbar-val">${money(m.total)}</span></div>`).join('')}
        </div>
        ${payTotal ? `<h4 class="sub-h">${esc(t('pay_mix'))}</h4>
        <div class="mbars">${['cash', 'upi', 'credit'].filter((k) => d.pay[k]).map((k) => `
          <div class="mbar"><span class="mbar-label"><span class="badge badge-${k}">${esc(t('pay_' + k))}</span></span><span class="bar-track"><span class="bar-fill bar-${k}" style="width:${(d.pay[k] / payTotal) * 100}%"></span></span><span class="mbar-val">${Math.round((d.pay[k] / payTotal) * 100)}%</span></div>`).join('')}
        </div>` : ''}
      </section>
      <section class="card">
        <div class="card-head"><h3>${icon('tag', 18)} ${esc(t('fav_items'))}</h3></div>
        ${d.items.length ? `<table class="tbl tbl-items">
          <thead><tr><th>${esc(t('item'))}</th><th class="num">${esc(t('qty'))}</th><th class="num">${esc(t('amount'))}</th></tr></thead>
          <tbody>${d.items.slice(0, 8).map((it) => `
            <tr><td><span class="item-cell"><span class="dot" style="--h:${Number(it.hue) || 0}"></span>${esc(getLang() === 'en' ? it.en || it.gu : it.gu || it.en)}</span><small class="muted">${esc(t('times_n', { n: it.times }))}</small></td>
            <td class="num">${esc(qtyText(it.qty, it.unit))}</td>
            <td class="num">${money(it.amount)}<span class="bar-track bar-mini"><span class="bar-fill" style="width:${(it.amount / maxItem) * 100}%"></span></span></td></tr>`).join('')}
          </tbody></table>` : `<p class="muted">${esc(t('never_bought'))}</p>`}
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h3>${icon('receipt', 18)} ${esc(t('ledger'))}</h3>
        <div class="seg seg-sm" role="radiogroup">
          <button class="seg-btn ${state.ledgerAll ? '' : 'is-on'}" role="radio" aria-checked="${!state.ledgerAll}" data-action="ledger-mode" data-m="dues">${esc(t('ledger_dues'))}</button>
          <button class="seg-btn ${state.ledgerAll ? 'is-on' : ''}" role="radio" aria-checked="${state.ledgerAll}" data-action="ledger-mode" data-m="all">${esc(t('ledger_all'))}</button>
        </div>
      </div>
      ${shownRows.length ? `<div class="ledger">${shownRows.map(ledgerRowHTML).join('')}</div>` : `<p class="muted">${esc(t('ledger_empty'))}</p>`}
      ${ledger.length > shownRows.length ? `<button class="btn btn-ghost btn-block" data-action="ledger-more">${esc(t('show_more'))}</button>` : ''}
    </section>
  </div>`;
}

function ledgerRowHTML(e) {
  const when = `<span class="lg-date"><b>${esc(dateText(e.ts))}</b>${e.kind === 'opening' ? '' : `<small>${esc(timeText(e.ts))}</small>`}</span>`;
  const run = e.delta ? `<small>${esc(dueText(e.balance))}</small>` : '';
  if (e.kind === 'opening') {
    return `<div class="lg-row">${when}<span class="lg-main"><b>${esc(t('opening_entry'))}</b></span><span class="lg-amt ${e.delta > 0 ? 'plus' : 'minus'}">${e.delta > 0 ? '+' : '−'}${money(e.amount)}${run}</span></div>`;
  }
  if (e.kind === 'payment') {
    const p = e.ref;
    return `<button class="lg-row ${p.voided ? 'is-void' : ''}" data-action="payment-open" data-id="${esc(p.id)}" ${p.voided ? 'disabled' : ''}>${when}
      <span class="lg-main"><span class="lg-title"><b>${esc(t('payment_entry'))}</b> <span class="badge badge-${p.mode === 'upi' ? 'upi' : 'cash'}">${esc(t(p.mode === 'upi' ? 'pay_upi' : 'pay_cash'))}</span>${p.voided ? ` <span class="badge badge-void">${esc(t('voided'))}</span>` : ''}</span>${p.note ? `<small>${esc(p.note)}</small>` : ''}</span>
      <span class="lg-amt minus">−${money(p.amount)}${run}</span></button>`;
  }
  const ch = e.ref;
  const pay = ['cash', 'upi', 'credit'].includes(ch.payment) ? ch.payment : 'cash';
  return `<button class="lg-row ${ch.voided ? 'is-void' : ''}" data-action="open-challan" data-no="${Number(ch.no)}">${when}
    <span class="lg-main"><span class="lg-title"><b>${esc(t('challan'))} ${pad(ch.no)}</b> <span class="badge badge-${pay}">${esc(t('pay_' + pay))}</span>${ch.voided ? ` <span class="badge badge-void">${esc(t('voided'))}</span>` : ''}</span>
      <small>${esc(ch.lines.map((l) => `${getLang() === 'en' ? l.en : l.gu} ${qtyText(l.qty, l.unit)}`).join(' · '))}</small></span>
    <span class="lg-amt ${e.delta > 0 ? 'plus' : ''}">${e.delta > 0 ? '+' : ''}${money(ch.total)}${run}</span></button>`;
}

// ---------------------------------------------------------------- payments (જમા)

function openPaymentSheet(c) {
  const due = balanceOf(c, state.challans, state.payments);
  const today = dateKey();
  const quick = due > 0 ? [due, ...[5000, 2000, 1000, 500].filter((a) => a < due).slice(0, 2)] : [];
  let mode = 'cash';
  const s = openSheet({
    title: t('payment_title', { name: c.name }),
    body: `<form class="item-form pay-form" autocomplete="off">
      <div class="pay-due ${due > 0 ? 'is-due' : ''}"><span>${esc(t(due > 0 ? 'balance_due' : due < 0 ? 'balance_advance' : 'balance_clear'))}</span><b>${money(Math.abs(due))}</b></div>
      <label class="field"><span>${esc(t('amount_rs'))}</span><input name="amount" type="number" inputmode="numeric" min="1" step="1" autofocus /></label>
      ${quick.length ? `<div class="chips">${quick.map((a, i) => `<button type="button" class="chip" data-amt="${a}">${esc(i === 0 ? t('pay_full', { n: money(a) }) : money(a))}</button>`).join('')}</div>` : ''}
      <div class="field"><span>${esc(t('pay_how'))}</span><div class="seg" role="radiogroup">
        <button type="button" class="seg-btn is-on" role="radio" aria-checked="true" data-mode="cash">${esc(t('pay_cash'))}</button>
        <button type="button" class="seg-btn" role="radio" aria-checked="false" data-mode="upi">${esc(t('pay_upi'))}</button></div></div>
      <div class="form-row">
        <label class="field"><span>${esc(t('date'))}</span><input name="date" type="date" value="${today}" max="${today}" /></label>
        <label class="field"><span>${esc(t('note_opt'))}</span><input name="note" maxlength="120" /></label>
      </div>
      <div class="row-actions"><button type="button" class="btn btn-ghost" data-close>${esc(t('cancel'))}</button>
        <button type="submit" class="btn btn-primary" data-primary>${icon('check', 18)} ${esc(t('payment_save'))}</button></div>
    </form>`,
  });
  const form = s.el.querySelector('form');
  const amountEl = form.querySelector('[name="amount"]');
  form.querySelectorAll('[data-amt]').forEach((b) => b.addEventListener('click', () => { amountEl.value = b.dataset.amt; amountEl.focus(); }));
  form.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    form.querySelectorAll('[data-mode]').forEach((x) => { x.classList.toggle('is-on', x === b); x.setAttribute('aria-checked', x === b); });
  }));
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(form);
    const amount = rupees(f.get('amount'));
    if (!(amount > 0) || amount > 10000000) { toast(t('amount_invalid'), 'error'); amountEl.focus(); return; }
    if (amount > Math.max(due, 0) && !(await confirmDialog(t('payment_more', { n: money(Math.max(due, 0)) }), { ok: t('payment_save') }))) return;
    const day = String(f.get('date') || today);
    // an older payment from the paper book keeps its day (at noon); today's gets the time now
    const ts = day === today || !/^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.now() : Math.min(Date.now(), new Date(`${day}T12:00:00`).getTime());
    busy = true;
    const p = newPayment({ customerId: c.id, amount, ts, mode, note: f.get('note'), demo: c.demo });
    try { await db.put('payments', p); } catch (err) { busy = false; logError('db', err?.message, err?.stack); toast(t('error_toast'), 'error'); return; }
    state.payments.push(p);
    s.close('ok');
    const left = Math.max(balanceOf(c, state.challans, state.payments), 0);
    toast(t('payment_done', { amt: money(amount), due: money(left) }), 'ok', c.phone
      ? { label: 'WhatsApp', onClick: () => openWhatsApp(c.phone, t('paid_text', { name: c.name, amt: money(amount), due: money(left), shop: state.settings.shopName })) }
      : null);
    buzz([10, 40, 10]);
    scheduleDriveSync();
    refreshCustomerViews();
  });
}

async function voidPayment(p) {
  if (p.voided) return;
  if (!(await confirmDialog(t('payment_void_q', { amt: money(p.amount), d: dateText(p.ts) }), { ok: t('void'), danger: true }))) return;
  const v = { ...p, voided: true, voidedAt: Date.now() };
  await db.put('payments', v);
  state.payments = state.payments.map((x) => (x.id === v.id ? v : x));
  toast(t('payment_voided'), 'ok');
  scheduleDriveSync();
  refreshCustomerViews();
}

function openWhatsApp(phone, text) {
  window.open(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

function remindCustomer(c) {
  const due = balanceOf(c, state.challans, state.payments);
  const upi = validUpi(state.settings.upiId) ? `\nUPI: ${state.settings.upiId}` : '';
  openWhatsApp(c.phone, t('remind_text', { name: c.name, shop: state.settings.shopName, due: money(due) }) + upi);
}

// ---------------------------------------------------------------- data safety

async function currentBackup() {
  return buildBackup({
    settings: state.settings, catalog: state.catalog, counter: await db.getMeta('counter', 0),
    challans: await db.getAll('challans'), events: await db.getAll('events'),
    customers: await db.getAll('customers'), payments: await db.getAll('payments'),
  });
}

async function sendBackup() {
  const data = await currentBackup();
  const n = data.challans.filter((c) => !c.demo).length;
  const res = await holdRestart(() => shareTextFile(`bolo-challan-backup-${dateKey()}.txt`, JSON.stringify(data), `${state.settings.shopName} · backup ${dateKey()} · ${n}`));
  if (res === 'cancelled') return;
  state.settings.lastBackupAt = Date.now();
  await persistSettings();
  toast(t('backup_done'), 'ok');
  renderBackupBanner();
  if (state.view === 'settings') renderSettings();
}

/** Before anything replaces or erases data, the current data is downloaded first. */
async function downloadSafetyCopy() {
  const data = await currentBackup();
  download(`bolo-challan-before-change-${dateKey()}-${Date.now().toString(36)}.json`, JSON.stringify(data), 'application/json');
  toast(t('safety_copy'), 'ok');
}

async function restoreBackup(file) {
  if (!file) return;
  await restoreFromText(await file.text());
}

async function restoreFromText(text, { confirmed = false } = {}) {
  const res = parseBackupText(text);
  if (!res.ok) { toast(t('restore_bad'), 'error'); return; }
  if (!confirmed && !(await confirmDialog(t('restore_confirm'), { ok: t('restore'), danger: true }))) return;
  const data = res.data;
  if (realChallans().length) await downloadSafetyCopy(); // nothing to keep on a fresh phone
  const settings = { ...DEFAULT_SETTINGS, ...data.settings, setupDone: true, devMode: false, driveEmail: data.settings.driveEmail || state.settings.driveEmail };
  await db.replaceAll({
    challans: data.challans,
    events: data.events.map(({ id, ...e }) => e),
    meta: { counter: data.counter, settings, catalog: data.catalog },
    customers: data.customers, payments: data.payments,
  });
  state.cart = emptyCart();
  saveCart();
  toast(t('restored'), 'ok');
  await load();
}

// ---------------------------------------------------------------- Google Drive

let driveBusy = false;
let syncTimer = null;

function driveError(err) {
  const m = err?.message || '';
  if (m === 'popup_closed' || m === 'access_denied') { toast(t('drive_cancelled')); return; }
  if (m === 'popup_failed_to_open') { toast(t('drive_popup'), 'error'); return; } // usually a slow first load: the next tap works
  logError('drive', m, err?.stack);
  toast(!navigator.onLine || m === 'gis-load' ? t('drive_offline') : m === 'scope-denied' ? t('drive_denied') : t('drive_error'), 'error');
}

/** After a bill: upload quietly if Google's one-hour token from his last tap is still valid. */
function scheduleDriveSync() {
  if (!googleOn() || !drive.hasToken()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => driveBackup({ silent: true }), 15000);
}

async function driveConnect() {
  if (!navigator.onLine) { toast(t('drive_offline'), 'error'); return; }
  try {
    await holdRestart(() => drive.signIn(null));
    state.settings.driveEmail = await drive.accountEmail();
    await persistSettings();
  } catch (err) { driveError(err); return; }
  if (state.view === 'settings') renderSettings();
  await driveBackup();
}

async function driveBackup({ silent = false } = {}) {
  if (driveBusy) return;
  if (silent ? !drive.hasToken() || !navigator.onLine : !navigator.onLine) { if (!silent) toast(t('drive_offline'), 'error'); return; }
  driveBusy = true;
  let newer = null;
  try {
    if (!silent) await drive.signIn(state.settings.driveEmail);
    const data = await currentBackup();
    const res = await drive.uploadBackup({
      text: JSON.stringify(data), counter: data.counter, challans: data.challans.filter((c) => !c.demo).length, day: dateKey(), appVersion: APP_VERSION,
    });
    if (res.status === 'remote-newer') {
      newer = res.best; // Drive has more bills than this phone: never overwrite it
    } else {
      state.settings.lastDriveAt = state.settings.lastBackupAt = Date.now();
      await persistSettings();
      if (!silent) toast(t('drive_done'), 'ok');
      renderBackupBanner();
      if (!silent && state.view === 'settings') renderSettings();
    }
  } catch (err) {
    if (silent) logError('drive-sync', err?.message); else driveError(err);
  } finally {
    driveBusy = false;
  }
  if (newer && !silent) {
    const n = Number(newer.appProperties?.challans) || Number(newer.appProperties?.counter) || 0;
    if (await confirmDialog(t('drive_newer', { n, d: dateTimeText(Date.parse(newer.modifiedTime)) }), { ok: t('restore') })) await restoreFromDrive(newer);
  }
}

async function driveRestore() {
  if (!navigator.onLine) { toast(t('drive_offline'), 'error'); return; }
  let files;
  try {
    await holdRestart(() => drive.signIn(state.settings.driveEmail));
    if (!state.settings.driveEmail) state.settings.driveEmail = await drive.accountEmail();
    files = await drive.listBackups();
  } catch (err) { driveError(err); return; }
  if (!files.length) { toast(t('drive_none')); return; }
  const file = await pickDriveBackup(files);
  if (file && (await confirmDialog(t('restore_confirm'), { ok: t('restore'), danger: true }))) await restoreFromDrive(file);
}

async function restoreFromDrive(file) {
  let text;
  try { text = await drive.downloadBackup(file); } catch (err) { driveError(err); return; }
  await restoreFromText(text, { confirmed: true });
}

function pickDriveBackup(files) {
  return new Promise((resolve) => {
    let picked = null;
    const best = drive.bestBackup(files);
    const s = openSheet({
      title: t('drive_pick'),
      body: `<div class="drive-list">${files.slice(0, 30).map((f) => `
        <button class="drive-row" data-id="${esc(f.id)}">
          <b>${esc(dateTimeText(Date.parse(f.modifiedTime)))}</b>
          <span>${esc(t('challans_n', { n: Number(f.appProperties?.challans) || 0 }))}${f === best ? ` · <em>${esc(t('drive_best'))}</em>` : ''}</span>
        </button>`).join('')}</div>`,
      onClose: () => resolve(picked),
    });
    s.el.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { picked = files.find((f) => f.id === b.dataset.id); s.close('ok'); }));
  });
}

async function driveDisconnect() {
  if (!(await confirmDialog(t('drive_disconnect_confirm'), { ok: t('drive_disconnect') }))) return;
  drive.signOut();
  state.settings.driveEmail = null;
  await persistSettings();
  renderSettings();
  renderBackupBanner();
}

async function loadDemo() {
  await removeDemo();
  const { challans, events, customers, payments } = makeDemo(state.catalog, DEMO_NO_BASE);
  await db.putMany('customers', customers);
  await db.putMany('payments', payments);
  await db.putMany('challans', challans);
  await db.putMany('events', events);
  await reloadData();
  toast(t('demo_loaded', { n: challans.length }), 'ok');
  renderToday();
  renderSettings();
}

async function removeDemo() {
  const all = await db.getAll('challans');
  await db.remove('challans', all.filter((c) => c.demo).map((c) => c.no));
  const evs = await db.getAll('events');
  await db.remove('events', evs.filter((e) => e.demo).map((e) => e.id));
  await db.remove('payments', (await db.getAll('payments')).filter((p) => p.demo).map((p) => p.id));
  await db.remove('customers', (await db.getAll('customers')).filter((c) => c.demo).map((c) => c.id));
  if (customerById(state.cart.customerId)?.demo) { state.cart.customerId = null; state.cart.customer = ''; saveCart(); }
}

async function clearDemo() {
  await removeDemo();
  await reloadData();
  toast(t('demo_cleared'), 'ok');
  renderToday();
  renderSettings();
}

async function resetAll() {
  if (!(await confirmDialog(t('reset_confirm'), { ok: t('erase'), danger: true }))) return;
  await downloadSafetyCopy();
  await db.clearStores(['challans', 'events', 'meta', 'customers', 'payments']);
  state.cart = emptyCart();
  localStorage.removeItem(CART_KEY);
  toast(t('erased'), 'ok');
  await load();
}

let versionTaps = [];
function versionTap() {
  const tnow = Date.now();
  versionTaps = [...versionTaps.filter((x) => tnow - x < 3000), tnow];
  if (versionTaps.length < 5) return;
  versionTaps = [];
  state.settings.devMode = !state.settings.devMode;
  persistSettings();
  toast(t(state.settings.devMode ? 'dev_on' : 'dev_off'));
  renderSettings();
}

// ================================================================ events

const ACTIONS = {
  mic: () => toggleMic(),
  example: (a) => handleUtterance([a.dataset.text], 'text'),
  'tap-item': (a) => openQtySheet(a.dataset.id, null),
  'clear-cart': () => clearCart(),
  payment: (a) => {
    state.cart.payment = a.dataset.p;
    renderCart();
    if (a.dataset.p === 'credit' && !customerById(state.cart.customerId)) openCustomerPicker(); // credit needs a customer
  },
  save: () => saveChallan(),
  'goto-review': () => { const p = state.cart.lines.find(needsReview); if (p) scrollToLine(p.uid); },
  'set-item': (a, line) => { if (line) { setLineItem(line, a.dataset.id); renderCart(); } },
  'change-item': (a, line) => { if (line) openItemSheet(line); },
  'set-qty': (a, line) => { if (line) { if (a.dataset.ok) line.bigOk = true; setLineQty(line, Number(a.dataset.q)); renderCart(); } },
  'edit-qty': (a, line) => { if (line) openQtySheet(line.itemId, line); },
  inc: (a, line) => { if (line) { stepQty(line, 1); renderCart(); } },
  dec: (a, line) => { if (line) { stepQty(line, -1); renderCart(); } },
  remove: (a, line) => { if (line) removeLine(line); },
  'confirm-line': (a, line) => { if (line && itemById(line.itemId) && line.qty) { line.flags = []; line.bigOk = true; renderCart(); } },
  'open-challan': (a) => { const c = state.challans.find((x) => x.no === Number(a.dataset.no)); if (c) showChallan(c); },
  more: () => { state.limit += 80; renderHistoryList(); },
  month: (a) => {
    const d = new Date(state.month.y, state.month.m + Number(a.dataset.d), 1);
    state.month = { y: d.getFullYear(), m: d.getMonth() };
    state.monthPinned = true;
    renderReport();
  },
  'daily-view': (a) => setDailyView(a.dataset.v),
  'export-csv': () => { if (state._report) download(`sales-${state.month.y}-${String(state.month.m + 1).padStart(2, '0')}.csv`, monthCSV(state._report), 'text/csv;charset=utf-8'); },
  'export-log': () => download(`eval-log-${dateKey()}.json`, JSON.stringify(state.events, null, 2), 'application/json'),
  lang: (a) => { state.settings.lang = a.dataset.l; setLang(a.dataset.l); persistSettings(); renderShell(); route(); },
  'add-item': () => openItemEditor(null),
  'edit-item': (a) => openItemEditor(a.dataset.id),
  backup: () => sendBackup(),
  help: () => openHelp(),
  problem: () => openProblemSheet(),
  'setup-done': () => finishSetup(),
  'version-tap': () => versionTap(),
  'dev-off': () => { state.settings.devMode = false; persistSettings(); renderSettings(); },
  'demo-load': () => loadDemo(),
  'demo-clear': () => clearDemo(),
  reset: () => resetAll(),
  'pin-set': () => openPinSheet('set'),
  'pin-change': () => openPinSheet('change'),
  'pin-remove': () => openPinSheet('remove'),
  'lock-now': () => lockApp(),
  'drive-connect': () => driveConnect(),
  'drive-backup': () => driveBackup(),
  'drive-restore': () => driveRestore(),
  'drive-disconnect': () => driveDisconnect(),
  'customer-pick': () => openCustomerPicker(),
  'customer-mic': () => toggleMic('customer'),
  'customer-clear': () => { state.cart.customerId = null; state.cart.customer = ''; renderCart(); },
  'customer-new': () => openCustomerForm({}).then((c) => { if (c) location.hash = `#customers/${encodeURIComponent(c.id)}`; }),
  'open-customer': (a) => { location.hash = `#customers/${encodeURIComponent(a.dataset.id)}`; },
  'customer-edit': (a) => { const c = customerById(a.dataset.id); if (c) openCustomerForm({ existing: c }); },
  'customer-bill': (a) => { const c = customerById(a.dataset.id); if (c) { setCartCustomer(c, { quiet: true }); location.hash = '#bill'; } },
  'customer-remind': (a) => { const c = customerById(a.dataset.id); if (c) remindCustomer(c); },
  'payment-new': (a) => { const c = customerById(a.dataset.id); if (c) openPaymentSheet(c); },
  'payment-open': (a) => { const p = state.payments.find((x) => x.id === a.dataset.id); if (p) voidPayment(p); },
  'cust-sort': (a) => { state.custSort = a.dataset.s; renderCustomers(); },
  'ledger-mode': (a) => { state.ledgerAll = a.dataset.m === 'all'; state.ledgerLimit = 60; renderCustomers(); },
  'ledger-more': () => { state.ledgerLimit += 60; renderCustomers(); },
};

document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-action]');
  if (!a || (a.getAttribute('aria-disabled') === 'true' && a.dataset.action !== 'mic')) return;
  const fn = ACTIONS[a.dataset.action];
  if (!fn) return;
  const lineEl = a.closest('.line');
  const line = lineEl ? findLine(lineEl.dataset.uid) : null;
  try {
    await fn(a, line);
  } catch (err) {
    console.error(err);
    logError('action-' + a.dataset.action, err?.message, err?.stack);
    toast(t('error_toast'), 'error');
  }
});

document.addEventListener('keydown', (e) => {
  if (isLocked() || topSheet() || state.view !== 'bill' || e.repeat) return;
  const el = e.target;
  const inField = el.matches?.('input, textarea, select, [contenteditable="true"]');
  if (e.key === 'Enter' && !inField && el.tagName !== 'BUTTON' && el.tagName !== 'A') { e.preventDefault(); saveChallan(); }
  if (e.key === ' ' && !inField && el.tagName !== 'BUTTON' && el.tagName !== 'A') { e.preventDefault(); toggleMic(); }
});

init();
