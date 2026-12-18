import { t, locale } from './i18n.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Line amount in whole rupees: grams x price in exact paise, then round half up. */
export const amountOf = (qty, price) => Math.round(Math.round(Math.round((qty || 0) * 1000) * (price || 0) / 10) / 100);

export const money = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');

/** ₹1.2L / ₹12.5K style for tight spaces (axis ticks). */
export function moneyShort(n) {
  if (n >= 100000) return '₹' + trim(n / 100000) + 'L';
  if (n >= 1000) return '₹' + trim(n / 1000) + 'K';
  return '₹' + Math.round(n);
}
const trim = (x) => (Math.round(x * 10) / 10).toString();

/** Quantity in the item's unit -> "250 ગ્રામ", "2 કિલો 250 ગ્રામ", "3 નંગ". */
export function qtyText(qty, unit) {
  if (qty == null) return '—';
  if (unit === 'pc') return `${trimNum(qty)} ${t('pcs')}`;
  const g = Math.round(qty * 1000);
  if (g < 1000) return `${g} ${t('grams')}`;
  const kg = Math.floor(g / 1000);
  const rest = g % 1000;
  return rest ? `${kg} ${t('kg')} ${rest} ${t('grams')}` : `${kg} ${t('kg')}`;
}

export function kgText(kg) {
  const v = kg >= 100 ? Math.round(kg) : Math.round(kg * 10) / 10;
  return `${v.toLocaleString('en-IN')} ${t('kg')}`;
}

const trimNum = (n) => String(Math.round(n * 1000) / 1000);

export const itemName = (item, lang) => (item ? (lang === 'en' ? item.en || item.gu : item.gu || item.en) : t('unknown_item'));

export const pad = (n, w = 4) => String(n).padStart(w, '0');

export function dateKey(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export const timeText = (ts) => new Date(ts).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

export function dayLabel(key) {
  const today = dateKey();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (key === today) return t('today');
  if (key === dateKey(y)) return t('yesterday');
  const [Y, M, D] = key.split('-').map(Number);
  return new Date(Y, M - 1, D).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
}

export const dateTimeText = (ts) => new Date(ts).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "12 Dec" */
export const dateText = (ts) => new Date(ts).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

/** "today" / "yesterday" / "5 days ago" / "12 Dec" */
export function agoText(ts) {
  const key = dateKey(ts);
  const label = dayLabel(key);
  if (label === t('today') || label === t('yesterday')) return label;
  const [Y, M, D] = key.split('-').map(Number);
  const days = Math.round((new Date(new Date().toDateString()) - new Date(Y, M - 1, D)) / 86400000);
  return days > 0 && days < 30 ? t('days_ago', { n: days }) : dateText(ts);
}

export const monthText = (y, m) => new Date(y, m, 1).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
