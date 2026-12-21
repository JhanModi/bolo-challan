// Small UI primitives: toast, bottom sheet / dialog, confirm.
import { icon } from './icons.js';
import { t } from './i18n.js';
import { esc } from './format.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
/** toast(msg, kind, { label, onClick }) - optional action button (e.g. Undo). */
export function toast(msg, kind = 'info', action = null) {
  const root = $('#toast-root');
  const ico = kind === 'error' ? icon('alert', 18) : kind === 'ok' ? icon('check', 18) : icon('sparkle', 18);
  root.innerHTML = `<div class="toast toast-${kind}" role="status">${ico}<span>${esc(msg)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}</div>`;
  const hide = () => { root.firstElementChild?.classList.add('out'); setTimeout(() => (root.innerHTML = ''), 220); };
  root.querySelector('.toast-btn')?.addEventListener('click', () => { clearTimeout(toastTimer); action.onClick(); hide(); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? 5000 : 2600);
}

const stack = [];

/**
 * Open a sheet (bottom sheet on phones, centred dialog on wide screens).
 * Returns { el, close }. `onKey(e)` lets the caller handle Enter etc.
 */
export function openSheet({ title, body, wide = false, onClose, onKey, className = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet ${wide ? 'sheet-wide' : ''} ${className}" role="dialog" aria-modal="true" aria-label="${esc(title || '')}">
      <div class="sheet-grab" aria-hidden="true"></div>
      ${title ? `<div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="${esc(t('close'))}">${icon('x', 20)}</button></div>` : ''}
      <div class="sheet-body"></div>
    </div>`;
  const bodyEl = wrap.querySelector('.sheet-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.append(body);
  $('#sheet-root').append(wrap);
  const prevFocus = document.activeElement;
  requestAnimationFrame(() => wrap.classList.add('in'));

  let closed = false;
  const entry = {
    el: wrap,
    close(reason) {
      if (closed) return;
      closed = true;
      stack.splice(stack.indexOf(entry), 1);
      if (reason !== 'back') setTimeout(releaseHistory, 0); // after any sheet that opens right after this one
      wrap.classList.remove('in');
      setTimeout(() => wrap.remove(), 200);
      onClose?.(reason);
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    },
    onKey,
  };
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) entry.close('dismiss'); });
  stack.push(entry);
  guardHistory();
  setTimeout(() => {
    const f = wrap.querySelector('[autofocus]') || wrap.querySelector('.sheet [data-primary]') || wrap.querySelector('.sheet button:not([data-close])');
    f?.focus({ preventScroll: true });
  }, 60);
  return entry;
}

export const topSheet = () => stack[stack.length - 1];

// One extra history entry while any sheet is open: the phone's Back button pops
// it and we close the sheet, instead of Back leaving the app or switching tabs.
let guarded = false;
let ignorePops = 0;
function guardHistory() {
  if (guarded) return;
  history.pushState({ boloSheet: true }, '');
  guarded = true;
}
function releaseHistory() {
  if (stack.length || !guarded) return;
  guarded = false;
  ignorePops++;
  history.back();
}
window.addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  if (!guarded) return;
  guarded = false;
  topSheet()?.close('back');
  if (stack.length) guardHistory();
});

document.addEventListener('keydown', (e) => {
  const top = topSheet();
  if (!top) return;
  if (e.key === 'Escape') { e.preventDefault(); top.close('dismiss'); return; }
  top.onKey?.(e);
});

export function confirmDialog(message, { ok = t('ok_correct'), danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const s = openSheet({
      title: '',
      className: 'sheet-confirm',
      body: `<p class="confirm-msg">${esc(message)}</p>
        <div class="row-actions">
          <button class="btn btn-ghost" data-close>${esc(t('cancel'))}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok data-primary>${esc(ok)}</button>
        </div>`,
      onClose: () => { if (!answered) resolve(false); },
    });
    const okBtn = s.el.querySelector('[data-ok]'); // not "ok": that is the button's label, used above
    okBtn.addEventListener('click', () => { answered = true; resolve(true); s.close('ok'); });
    s.voice = { yes: () => okBtn.click(), no: () => s.close('dismiss') }; // hands-free: "હા" / "ના"
  });
}

export function download(filename, blobOrText, type = 'application/octet-stream') {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
