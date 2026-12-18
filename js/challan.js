// Challan output: on-screen receipt, PNG image for WhatsApp, plain text, print.
// All free: the image is drawn on a canvas in the phone, sharing goes through
// the phone's share sheet (no WhatsApp Business API), the UPI QR is just a
// standard upi:// link encoded locally.
import { t, getLang } from './i18n.js';
import { esc, money, qtyText, pad, dateTimeText } from './format.js';
import { icon } from './icons.js';

const PAY_KEYS = { cash: 'pay_cash', upi: 'pay_upi', credit: 'pay_credit' };

/** Credit bills carry what the customer already owed, like a paper bill book: { before, after } or null. */
export function dueLines(ch) {
  if (ch.payment !== 'credit' || ch.voided || typeof ch.dueBefore !== 'number' || !Number.isFinite(ch.dueBefore) || ch.dueBefore === 0) return null;
  return { before: ch.dueBefore, after: ch.dueBefore + ch.total };
}
const signed = (n) => (n < 0 ? `−${money(-n)}` : money(n));

export const lineName = (l) => (getLang() === 'en' ? l.en || l.gu : l.gu || l.en);

export const validUpi = (id) => /^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.]{1,63}$/.test((id || '').trim());

export function upiLink(settings, amount, no) {
  if (!validUpi(settings.upiId)) return null;
  // "@" stays literal in pa: some UPI apps don't decode %40
  const enc = (v) => encodeURIComponent(v).replace(/%40/g, '@');
  const pn = (settings.payee || settings.shopName || '').trim();
  return `upi://pay?pa=${enc(settings.upiId.trim())}&pn=${enc(pn)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${enc(`Challan ${pad(no)}`)}`;
}

function qrMatrix(text) {
  const qr = window.qrcode;
  if (!qr) return null;
  if (qr.stringToBytesFuncs?.['UTF-8']) qr.stringToBytes = qr.stringToBytesFuncs['UTF-8'];
  const q = qr(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const m = [];
  for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(q.isDark(r, c)); m.push(row); }
  return m;
}

export function qrSvg(text, cls = 'qr') {
  const m = qrMatrix(text);
  if (!m) return '';
  const n = m.length;
  const q = 4; // quiet zone
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) d += `M${c + q},${r + q}h1v1h-1z`;
  return `<svg class="${cls}" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges" role="img" aria-label="UPI QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#1C1917"/></svg>`;
}

export function receiptHTML(ch, settings) {
  const upi = ch.payment !== 'credit' && !ch.voided ? upiLink(settings, ch.total, ch.no) : null;
  const rows = ch.lines.map((l) => `
    <tr>
      <td><div class="rc-item">${esc(lineName(l))}</div><div class="rc-qty">${esc(qtyText(l.qty, l.unit))} × ${money(l.price)}${esc(t(l.unit === 'pc' ? 'per_pc' : 'per_kg'))}</div></td>
      <td class="num">${money(l.amount)}</td>
    </tr>`).join('');
  return `
  <article class="receipt ${ch.voided ? 'is-void' : ''}">
    ${ch.voided ? `<div class="rc-stamp">${esc(t('voided'))}</div>` : ''}
    <header class="rc-head">
      <div class="rc-shop">${esc(settings.shopName)}</div>
      ${settings.address || settings.phone ? `<div class="rc-sub">${esc([settings.address, settings.phone].filter(Boolean).join(' · '))}</div>` : ''}
    </header>
    <div class="rc-meta">
      <div><span>${esc(t('challan_no'))}</span><b>${pad(ch.no)}</b>${ch.demo ? ` <em class="badge badge-demo">${esc(t('demo_badge'))}</em>` : ''}</div>
      <div><span>${esc(dateTimeText(ch.ts))}</span></div>
    </div>
    ${ch.customer ? `<div class="rc-cust">${icon('user', 14)} ${esc(ch.customer)}</div>` : ''}
    <table class="rc-lines"><tbody>${rows}</tbody></table>
    <div class="rc-total"><span>${esc(t('total'))}</span><b>${money(ch.total)}</b></div>
    ${dueLines(ch) ? `<div class="rc-due"><div><span>${esc(t('prev_due'))}</span><span>${signed(dueLines(ch).before)}</span></div><div class="rc-due-total"><span>${esc(t('total_due_now'))}</span><b>${signed(dueLines(ch).after)}</b></div></div>` : ''}
    <div class="rc-pay"><span class="badge badge-${PAY_KEYS[ch.payment] ? ch.payment : 'cash'}">${esc(t(PAY_KEYS[ch.payment] || 'pay_cash'))}</span></div>
    ${upi ? `<div class="rc-qr">${qrSvg(upi)}<div><b>${esc(t('scan_to_pay'))}</b><span>${money(ch.total)}</span><small>${esc(settings.upiId)}</small></div></div>` : ''}
    <footer class="rc-foot">${esc(t('thank_you'))}</footer>
  </article>`;
}

export function challanText(ch, settings) {
  const L = ch.lines.map((l) => `${lineName(l)}: ${qtyText(l.qty, l.unit)} × ${money(l.price)}${t(l.unit === 'pc' ? 'per_pc' : 'per_kg')} = ${money(l.amount)}`);
  return [
    `*${settings.shopName}*`,
    `${t('challan_no')} ${pad(ch.no)} · ${dateTimeText(ch.ts)}`,
    ch.customer ? `${t('customer')}: ${ch.customer}` : null,
    '',
    ...L,
    '',
    `*${t('total')}: ${money(ch.total)}* (${t(PAY_KEYS[ch.payment])})`,
    dueLines(ch) ? `${t('prev_due')}: ${signed(dueLines(ch).before)}` : null,
    dueLines(ch) ? `*${t('total_due_now')}: ${signed(dueLines(ch).after)}*` : null,
    ch.payment !== 'credit' && settings.upiId ? `UPI: ${settings.upiId}` : null,
    t('thank_you'),
  ].filter((x) => x !== null).join('\n');
}

// ------------------------------------------------------------ PNG image

const FONT = '"Anek Gujarati", "Noto Sans Gujarati", "Nirmala UI", "Shruti", system-ui, sans-serif';

export async function challanImage(ch, settings) {
  try { await Promise.all([document.fonts.load(`700 30px ${FONT}`, 'ચલણ'), document.fonts.load(`500 22px ${FONT}`, 'ચલણ')]); } catch { /* offline: system font */ }
  const W = 600;
  const S = 2;
  const upi = ch.payment !== 'credit' && !ch.voided ? upiLink(settings, ch.total, ch.no) : null;
  const due = dueLines(ch);
  const H = 210 + ch.lines.length * 64 + 120 + (upi ? 280 : 0) + 70 + (ch.customer ? 34 : 0) + (due ? 64 : 0);
  const cv = document.createElement('canvas');
  cv.width = W * S; cv.height = H * S;
  const g = cv.getContext('2d');
  g.scale(S, S);
  const ink = '#1C1917', muted = '#6B635B', brand = '#9A3412', line = '#EADFD0';

  g.fillStyle = '#FFFDF8'; g.fillRect(0, 0, W, H);
  // header band
  g.fillStyle = brand; g.fillRect(0, 0, W, 112);
  g.fillStyle = '#FFF7ED';
  g.font = `700 32px ${FONT}`; g.textBaseline = 'alphabetic';
  g.fillText(settings.shopName, 32, 58, W - 64);
  g.font = `500 17px ${FONT}`; g.fillStyle = '#FED7AA';
  const sub = [settings.address, settings.phone].filter(Boolean).join(' · ');
  if (sub) g.fillText(sub, 32, 88, W - 64);

  let y = 152;
  g.fillStyle = muted; g.font = `500 17px ${FONT}`;
  g.fillText(t('challan_no'), 32, y);
  g.textAlign = 'right'; g.fillText(dateTimeText(ch.ts), W - 32, y); g.textAlign = 'left';
  g.fillStyle = ink; g.font = `700 28px ${FONT}`;
  g.fillText(pad(ch.no) + (ch.demo ? `  (${t('demo_badge')})` : ''), 32, y + 34);
  y += 52;
  if (ch.customer) { g.font = `500 18px ${FONT}`; g.fillStyle = muted; g.fillText(`${t('customer')}: ${ch.customer}`, 32, y + 14); y += 34; }
  g.strokeStyle = line; g.lineWidth = 1.5; g.beginPath(); g.moveTo(32, y); g.lineTo(W - 32, y); g.stroke();
  y += 12;

  for (const l of ch.lines) {
    g.fillStyle = ink; g.font = `600 21px ${FONT}`; g.fillText(lineName(l), 32, y + 28, W - 200);
    g.textAlign = 'right'; g.font = `700 21px ${FONT}`; g.fillText(money(l.amount), W - 32, y + 28); g.textAlign = 'left';
    g.fillStyle = muted; g.font = `500 16px ${FONT}`; g.fillText(`${qtyText(l.qty, l.unit)} × ${money(l.price)}${t(l.unit === 'pc' ? 'per_pc' : 'per_kg')}`, 32, y + 52);
    y += 64;
  }
  g.strokeStyle = line; g.beginPath(); g.moveTo(32, y + 6); g.lineTo(W - 32, y + 6); g.stroke();
  y += 22;
  g.fillStyle = '#FFF1E6'; roundRect(g, 24, y, W - 48, 76, 16); g.fill();
  g.fillStyle = brand; g.font = `600 22px ${FONT}`; g.fillText(t('total'), 48, y + 47);
  g.textAlign = 'right'; g.font = `800 34px ${FONT}`; g.fillText(money(ch.total), W - 48, y + 50);
  g.font = `600 16px ${FONT}`; g.fillStyle = muted; g.textAlign = 'left';
  y += 100;
  g.fillText(t(PAY_KEYS[ch.payment]), 32, y);
  if (due) {
    g.textAlign = 'right';
    g.fillText(`${t('prev_due')}: ${signed(due.before)}`, W - 32, y);
    g.fillStyle = ink; g.font = `700 20px ${FONT}`;
    g.fillText(`${t('total_due_now')}: ${signed(due.after)}`, W - 32, y + 32);
    g.textAlign = 'left'; g.fillStyle = muted; g.font = `600 16px ${FONT}`;
    y += 64;
  }
  y += 10;

  if (upi) {
    const m = qrMatrix(upi);
    const n = m.length, size = 220, cell = size / n, x0 = (W - size) / 2, y0 = y + 12;
    g.fillStyle = '#fff'; roundRect(g, x0 - 14, y0 - 14, size + 28, size + 28, 14); g.fill();
    g.fillStyle = ink;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) g.fillRect(x0 + c * cell, y0 + r * cell, Math.ceil(cell), Math.ceil(cell));
    g.textAlign = 'center'; g.fillStyle = ink; g.font = `600 17px ${FONT}`;
    g.fillText(`${t('scan_to_pay')} · ${settings.upiId}`, W / 2, y0 + size + 40);
    g.textAlign = 'left';
    y = y0 + size + 50;
  }
  g.textAlign = 'center'; g.fillStyle = muted; g.font = `500 17px ${FONT}`;
  g.fillText(t('thank_you'), W / 2, H - 28);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Share through the phone's share sheet (pick WhatsApp there); fall back to a WhatsApp text link. */
export async function shareChallan(ch, settings) {
  const text = challanText(ch, settings);
  try {
    const blob = await challanImage(ch, settings);
    const file = new File([blob], `challan-${pad(ch.no)}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return 'shared';
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled';
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'text';
}

export function printChallan(ch, settings) {
  const root = document.getElementById('print-root');
  root.innerHTML = receiptHTML(ch, settings);
  document.body.classList.add('printing');
  const after = () => { document.body.classList.remove('printing'); root.innerHTML = ''; window.removeEventListener('afterprint', after); };
  window.addEventListener('afterprint', after);
  window.print();
  setTimeout(after, 1500);
}

