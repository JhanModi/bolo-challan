// PIN lock: keeps staff, family and customers out of the app on his phone.
//
// The PIN and the recovery code are stored only as salted PBKDF2 hashes.
// Recovery is by code, not Google: Chrome on his phone is already signed in to
// his Google account, so a "sign in with Google to reset" button would let
// anyone holding the phone straight through.
import { t } from './i18n.js';
import { esc } from './format.js';
import { icon, LOGO } from './icons.js';

export const PIN_LENGTH = 4;
export const RECOVERY_LENGTH = 8;
const ITERATIONS = 60000;
const FREE_TRIES = 5;      // after this many wrong PINs...
const COOLDOWN_MS = 30000; // ...each further try waits this long
const FAIL_KEY = 'bolo-pin-fails';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function newSalt() {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

/** Salted PBKDF2-SHA256 of a PIN or recovery code, as hex. */
export async function hashSecret(secret, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: ITERATIONS }, key, 256);
  return hex(bits);
}

export async function checkSecret(secret, salt, hash) {
  if (!salt || !hash) return false;
  return (await hashSecret(secret, salt)) === hash;
}

/** 8 random digits, shown once as "4821-0937". */
export function newRecoveryCode() {
  const d = crypto.getRandomValues(new Uint32Array(RECOVERY_LENGTH));
  return [...d].map((x) => x % 10).join('');
}
export const formatRecovery = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
export const cleanDigits = (s) => String(s || '').replace(/\D/g, '');

/** Settings fields for a new PIN (+ a new recovery code). */
export async function pinSettings(pin, recoveryCode) {
  const pinSalt = newSalt();
  const recSalt = newSalt();
  return { pinSalt, pinHash: await hashSecret(pin, pinSalt), recSalt, recHash: await hashSecret(recoveryCode, recSalt) };
}
export const NO_PIN = { pinSalt: null, pinHash: null, recSalt: null, recHash: null };
export const pinIsOn = (settings) => !!(settings?.pinHash && settings?.pinSalt);

// ---------------------------------------------------------------- wrong-PIN throttle

function fails() {
  try { return JSON.parse(localStorage.getItem(FAIL_KEY)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; }
}
function setFails(f) { try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch { /* ignore */ } }
const waitLeft = () => Math.max(0, fails().until - Date.now());

/** A wrong PIN or code: count it, and say how many tries are left or how long to wait. */
function failMessage(text) {
  const f = fails();
  f.n += 1;
  if (f.n >= FREE_TRIES) f.until = Date.now() + COOLDOWN_MS;
  setFails(f);
  const left = FREE_TRIES - f.n;
  return left > 0 ? `${text} · ${t('pin_tries_left', { n: left })}` : t('pin_wait', { s: COOLDOWN_MS / 1000 });
}

/**
 * The PIN asked outside the lock screen (before deleting all data), with the same
 * tries and wait, so it can't be guessed there instead. Returns '' when it is right,
 * else the message to show.
 */
export async function verifyPin(pin, settings) {
  const left = waitLeft();
  if (left) return t('pin_wait', { s: Math.ceil(left / 1000) });
  if (await checkSecret(pin, settings?.pinSalt, settings?.pinHash)) { setFails({ n: 0, until: 0 }); return ''; }
  return failMessage(t('pin_wrong'));
}

// ---------------------------------------------------------------- keypad

export function keypadHTML(length = PIN_LENGTH) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return `
    <div class="pin-dots" aria-hidden="true">${'<span></span>'.repeat(length)}</div>
    <div class="pin-msg" role="status" aria-live="polite"></div>
    <div class="keypad">${keys.map((k) => (k === '' ? '<span></span>'
      : k === 'del' ? `<button type="button" class="key key-del" data-k="del" aria-label="⌫">${icon('left', 24)}</button>`
        : `<button type="button" class="key" data-k="${k}">${k}</button>`)).join('')}</div>`;
}

/**
 * Wire a keypad inside `root`. onComplete(value) runs when `length` digits are
 * entered; it returns true to accept, or false to shake and clear.
 * Physical keyboards work too. Returns { reset(msg), destroy() }.
 */
export function bindKeypad(root, { length = PIN_LENGTH, onComplete }) {
  let value = '';
  let busy = false;
  const dots = [...root.querySelectorAll('.pin-dots span')];
  const msg = root.querySelector('.pin-msg');
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < value.length));
  const reset = (text = '', bad = false) => {
    value = '';
    draw();
    msg.textContent = text;
    msg.classList.toggle('bad', bad);
    if (bad) { root.classList.remove('shake'); void root.offsetWidth; root.classList.add('shake'); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([30, 40, 30]); }
  };
  const press = async (k) => {
    if (busy) return;
    if (k === 'del') { value = value.slice(0, -1); draw(); return; }
    if (value.length >= length) return;
    value += k;
    draw();
    if (value.length === length) {
      busy = true;
      try {
        const ok = await onComplete(value);
        if (ok === false) reset('', true);
      } finally { busy = false; }
    }
  };
  root.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => press(b.dataset.k)));
  const onKey = (e) => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); press('del'); }
  };
  document.addEventListener('keydown', onKey, true);
  return { reset, setMessage: (text, bad = false) => { msg.textContent = text; msg.classList.toggle('bad', bad); }, destroy: () => document.removeEventListener('keydown', onKey, true) };
}

// ---------------------------------------------------------------- lock screen

let lockEl = null;
export const isLocked = () => !!lockEl;

/**
 * Cover the app with the lock screen until the right PIN (or recovery code)
 * is entered. `onUnlock({ recovered })` runs after.
 */
export function showLock({ settings, onUnlock }) {
  if (lockEl) return;
  document.body.dataset.locked = '1';
  for (const id of ['app', 'sheet-root']) document.getElementById(id)?.setAttribute('inert', '');
  lockEl = document.createElement('div');
  lockEl.className = 'lock';
  lockEl.setAttribute('role', 'dialog');
  lockEl.setAttribute('aria-modal', 'true');
  lockEl.setAttribute('aria-label', t('pin_enter'));
  document.body.append(lockEl);

  let pad = null;
  const finish = (recovered) => {
    pad?.destroy();
    lockEl.remove();
    lockEl = null;
    delete document.body.dataset.locked;
    for (const id of ['app', 'sheet-root']) document.getElementById(id)?.removeAttribute('inert');
    onUnlock({ recovered });
  };

  const tryLater = (keypad) => {
    const left = waitLeft();
    if (!left) return false;
    keypad.reset(t('pin_wait', { s: Math.ceil(left / 1000) }), true);
    return true;
  };
  const failed = failMessage;

  const pinView = () => {
    pad?.destroy();
    lockEl.innerHTML = `
      <div class="lock-inner">
        <div class="lock-head">${LOGO}<b>${esc(settings.shopName || '')}</b><span>${esc(t('pin_enter'))}</span></div>
        <div class="pin-pad">${keypadHTML(PIN_LENGTH)}</div>
        <button class="btn-link lock-forgot" data-forgot>${esc(t('pin_forgot'))}</button>
      </div>`;
    const padRoot = lockEl.querySelector('.pin-pad');
    pad = bindKeypad(padRoot, {
      length: PIN_LENGTH,
      onComplete: async (pin) => {
        if (tryLater(pad)) return undefined;
        if (await checkSecret(pin, settings.pinSalt, settings.pinHash)) { setFails({ n: 0, until: 0 }); finish(false); return true; }
        pad.reset(failed(t('pin_wrong')), true);
        return undefined;
      },
    });
    if (waitLeft()) pad.setMessage(t('pin_wait', { s: Math.ceil(waitLeft() / 1000) }), true);
    lockEl.querySelector('[data-forgot]').addEventListener('click', recoveryView);
  };

  const recoveryView = () => {
    pad?.destroy();
    lockEl.innerHTML = `
      <div class="lock-inner">
        <div class="lock-head">${LOGO}<b>${esc(t('recovery_title'))}</b><span>${esc(t('recovery_enter'))}</span></div>
        <div class="pin-pad pin-pad-long">${keypadHTML(RECOVERY_LENGTH)}</div>
        <p class="muted small lock-note">${esc(t('recovery_lost'))}</p>
        <button class="btn-link lock-forgot" data-back>${esc(t('back'))}</button>
      </div>`;
    const padRoot = lockEl.querySelector('.pin-pad');
    pad = bindKeypad(padRoot, {
      length: RECOVERY_LENGTH,
      onComplete: async (code) => {
        if (tryLater(pad)) return undefined;
        if (await checkSecret(code, settings.recSalt, settings.recHash)) { setFails({ n: 0, until: 0 }); finish(true); return true; }
        pad.reset(failed(t('recovery_wrong')), true);
        return undefined;
      },
    });
    lockEl.querySelector('[data-back]').addEventListener('click', pinView);
  };

  pinView();
}
