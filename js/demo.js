// Made-up sales so the report has something to show in a demo.
// Every record is marked demo: true and can be removed in one tap.
import { dateKey } from './format.js';
import { amountOf } from './format.js';
import { DEMO_NO_BASE } from './config.js';

function rng(seed) { // mulberry32: same demo every time
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const WEIGHT = { wheat: 34, besan: 14, bajri: 12, jowar: 6, makai: 4, rice: 5, ragi: 2, multi: 5, rava: 4, maida: 3, dhokla: 2, handvo: 2, grinding: 9, bag: 0 };
const QTY = {
  wheat: [1, 2, 2, 5, 5, 10], besan: [0.25, 0.25, 0.5, 0.5, 1], bajri: [1, 1, 2, 5], jowar: [0.5, 1, 2], makai: [0.5, 1],
  rice: [0.25, 0.5, 1], ragi: [0.25, 0.5], multi: [1, 2, 5], rava: [0.25, 0.5, 1], maida: [0.5, 1], dhokla: [0.5, 1],
  handvo: [0.5, 1], grinding: [5, 8, 10, 15, 20], bag: [1],
};
const HOUR_W = [0, 0, 0, 0, 0, 0, 0, 2, 6, 8, 6, 4, 3, 2, 2, 3, 4, 6, 8, 7, 4, 1, 0, 0];
// regulars: [name, old balance from the paper ledger]
const CUSTOMERS = [['રમેશભાઈ પટેલ', 1200], ['કિરણબેન શાહ', 0], ['મહેશભાઈ', 0], ['હેમાબેન', 450], ['જયેશભાઈ સુથાર', 0], ['ગીતાબેન', 0], ['Hotel Shreeji', 2500]];
// what the speech engine plausibly got wrong, and what he corrected it to
const MISHEARD = [['ચાલો નો લોટ', 'besan'], ['બાજુ નો લોટ', 'bajri'], ['ગઉં', 'wheat'], ['જાર', 'jowar'], ['મકાન', 'makai'], ['રાવ', 'rava']];

function pick(r, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  let x = r() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) { if ((x -= w) <= 0) return k; }
  return entries[entries.length - 1][0];
}

export function makeDemo(catalog, startNo = DEMO_NO_BASE) {
  const r = rng(20261217);
  const now0 = new Date();
  const since = new Date(now0.getFullYear(), now0.getMonth() - 1, 1).getTime() - 86400000;
  const customers = CUSTOMERS.map(([name, opening], i) => ({
    id: `demo-c${i + 1}`, name, phone: '', opening, aliases: [], createdAt: since, updatedAt: since, demo: true,
  }));
  const byId = Object.fromEntries(catalog.map((c) => [c.id, c]));
  const weights = {};
  for (const c of catalog) if (c.active !== false) weights[c.id] = WEIGHT[c.id] ?? 2;

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const raw = [];
  for (let d = new Date(start); d <= now; d.setDate(d.getDate() + 1)) {
    const sunday = d.getDay() === 0;
    const n = Math.round((sunday ? 30 : 22) * (0.7 + r() * 0.6));
    for (let i = 0; i < n; i++) {
      const hour = Number(pick(r, Object.fromEntries(HOUR_W.map((w, h) => [h, w]))));
      const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, Math.floor(r() * 60), Math.floor(r() * 60)).getTime();
      if (ts > now.getTime()) continue;
      raw.push(ts);
    }
  }
  raw.sort((a, b) => a - b);

  const challans = [];
  const events = [];
  let no = startNo;
  for (const ts of raw) {
    const nLines = r() < 0.55 ? 1 : r() < 0.7 ? 2 : 3;
    const used = new Set();
    const lines = [];
    for (let k = 0; k < nLines; k++) {
      const id = pick(r, weights);
      if (used.has(id)) continue;
      used.add(id);
      const it = byId[id];
      const opts = QTY[id] || (it.unit === 'pc' ? [1, 2] : [0.5, 1, 2]);
      const qty = opts[Math.floor(r() * opts.length)];
      lines.push({ itemId: id, gu: it.gu, en: it.en, unit: it.unit, hue: it.hue, service: !!it.service, qty, price: it.price, amount: amountOf(qty, it.price) });
    }
    if (r() < 0.12 && byId.bag) lines.push({ itemId: 'bag', gu: byId.bag.gu, en: byId.bag.en, unit: 'pc', hue: byId.bag.hue, service: false, qty: 1, price: byId.bag.price, amount: byId.bag.price });
    const p = r();
    const payment = p < 0.52 ? 'cash' : p < 0.92 ? 'upi' : 'credit';
    // credit always has a customer; regulars also buy for cash/UPI sometimes
    const cust = payment === 'credit' || r() < 0.18 ? customers[Math.floor(r() * customers.length)] : null;
    no += 1;
    const sourceOf = lines.map(() => (r() < 0.7 ? 'voice' : 'tap'));
    challans.push({
      no, ts, date: dateKey(ts), lines, total: lines.reduce((s, l) => s + l.amount, 0), payment,
      customer: cust ? cust.name : '', customerId: cust ? cust.id : undefined, voided: false, demo: true,
      durationMs: Math.round((5 + r() * 9 + lines.length * 3) * 1000),
      sources: { voice: sourceOf.filter((s) => s === 'voice').length, text: 0, tap: sourceOf.filter((s) => s === 'tap').length },
    });
    for (const [li, l] of lines.entries()) {
      if (sourceOf[li] !== 'voice') continue;
      const roll = r();
      const ev = { ts, source: 'voice', demo: true, challanNo: no, raw: '', words: '', guess: { itemId: l.itemId, qty: l.qty }, final: { itemId: l.itemId, qty: l.qty }, flagged: false, edited: false };
      const mis = MISHEARD.find(([, id]) => id === l.itemId);
      if (roll < 0.08 && mis) {
        Object.assign(ev, { words: mis[0], raw: mis[0], guess: { itemId: null, qty: l.qty }, flagged: true, edited: true });
      } else if (roll < 0.11) {
        Object.assign(ev, { guess: { itemId: l.itemId, qty: null }, flagged: true, edited: true });
      } else if (roll < 0.15) {
        Object.assign(ev, { flagged: true });
      }
      events.push(ev);
    }
  }
  // payments: every week or two a regular clears most of what he owes
  const payments = [];
  for (const c of customers) {
    let due = c.opening;
    let lastPay = since;
    for (const ch of challans.filter((x) => x.customerId === c.id)) {
      if (ch.payment === 'credit') { ch.dueBefore = due; due += ch.total; } // receipts show old + new due
      if (due > 0 && ch.ts - lastPay > (7 + r() * 8) * 86400000) {
        const amount = Math.max(50, Math.round((due * (0.5 + r() * 0.5)) / 50) * 50);
        const ts = ch.ts + 3600000;
        if (ts < Date.now()) {
          payments.push({ id: `demo-p${payments.length + 1}`, customerId: c.id, amount: Math.min(amount, due), ts, mode: r() < 0.6 ? 'cash' : 'upi', note: '', voided: false, demo: true });
          due -= Math.min(amount, due);
          lastPay = ts;
        }
      }
    }
  }
  return { challans, events, customers, payments, lastNo: no };
}
