// Customers ("party" / ગ્રાહક): who bought what, and who owes how much.
//
//   * After the items he says the customer's name ("રમેશભાઈ", "ગ્રાહક કિરણબેન",
//     "રમેશભાઈ ખાતે"). The name is matched against saved customers, in Gujarati
//     or English letters ("Ramesh Patel" typed on a laptop = "રમેશ પટેલ" spoken).
//   * A name that isn't saved yet is never added silently: the app asks first.
//   * Dues = old balance (from his paper ledger) + credit (ઉધાર) bills − money
//     received (જમા). Voided bills and voided payments don't count.
//
// Pure module: no DOM, so it runs in the browser and under `node --test`.
import { normalize, skeleton, similarity, tokenize, matchItem, MAYBE } from './parser.js';

export const NAME_SURE = 0.85;     // this sure, the name is used without asking
export const NAME_MAYBE = 0.5;     // this close, offered as "is it this customer?"
export const MAX_NAME = 40;

const set = (words) => new Set(words.map((w) => w.normalize('NFC').toLowerCase()));

// words that say "this is the customer", not part of the name
const CUSTOMER_WORDS = set(['ગ્રાહક', 'ઘરાક', 'પાર્ટી', 'નામ', 'નામે', 'customer', 'party', 'naam', 'name', 'grahak', 'gharak']);
// "on his account": a credit (ઉધાર) bill
const CREDIT_WORDS = set(['ઉધાર', 'ક્રેડિટ', 'ક્રેડીટ', 'ઉધારે', 'ઉધારી', 'ખાતે', 'ખાતામાં', 'ખાતું', 'ખાતા', 'બાકી', 'udhar', 'udhaar', 'udhari', 'udhare', 'khate', 'khata', 'khatu', 'khatama', 'baki', 'baaki', 'credit']);
const CASH_WORDS = set(['રોકડા', 'કેશ', 'રોકડ', 'રોકડું', 'cash', 'rokda', 'rokad']);
const UPI_WORDS = set(['upi', 'યુપીઆઈ', 'યુપીઆઇ', 'ઓનલાઇન', 'ઓનલાઈન', 'online', 'gpay', 'phonepe', 'paytm', 'ગૂગલ', 'ગુગલ', 'google', 'ફોનપે', 'પેટીએમ']);
const PAY_TAIL = set(['પે', 'pay']); // "ગૂગલ પે"
// glue words around a name: "રમેશભાઈ માટે લખો", "for Ramesh"
const GLUE = set(['માટે', 'નું', 'નો', 'ની', 'નુ', 'લખો', 'લખી', 'લખજો', 'નાખો', 'રાખો', 'કરો', 'કરી', 'દો', 'છે', 'માં', 'mate', 'for', 'likho', 'lakho', 'rakho', 'karo', 'account', 'ka', 'ke', 'ki']);
// how people address customers: part of how he says the name, not of who it is
const HONORIFICS = set(['ભાઈ', 'ભાઇ', 'બેન', 'બહેન', 'ભાભી', 'કાકા', 'કાકી', 'માસી', 'મામા', 'શેઠ', 'શ્રી', 'સાહેબ', 'જી', 'દાદા', 'bhai', 'ben', 'behen', 'bhabhi', 'kaka', 'kaki', 'masi', 'mama', 'sheth', 'seth', 'shri', 'shree', 'saheb', 'sahab', 'ji', 'dada', 'mr', 'mrs', 'sir']);
const HONOR_SUFFIXES = ['ભાઈ', 'ભાઇ', 'બેન', 'બહેન', 'bhai', 'ben'].map((w) => w.normalize('NFC'));
const POSSESSIVE = ['નું', 'નુ', 'ને'].map((w) => w.normalize('NFC')); // "રમેશભાઈનું ખાતું", "રમેશભાઈને ઉધાર"

// ---------------------------------------------------------------- transliteration

// Gujarati -> Latin letters, only for comparing names across scripts.
const GU_VOWEL = { 'અ': 'a', 'આ': 'a', 'ઇ': 'i', 'ઈ': 'i', 'ઉ': 'u', 'ઊ': 'u', 'ઋ': 'ru', 'એ': 'e', 'ઐ': 'ai', 'ઓ': 'o', 'ઔ': 'au', 'ઍ': 'e', 'ઑ': 'o' };
const GU_SIGN = { 'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ru', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ૅ': 'e', 'ૉ': 'o' };
const GU_CONS = {
  'ક': 'k', 'ખ': 'kh', 'ગ': 'g', 'ઘ': 'gh', 'ઙ': 'n', 'ચ': 'ch', 'છ': 'chh', 'જ': 'j', 'ઝ': 'jh', 'ઞ': 'n',
  'ટ': 't', 'ઠ': 'th', 'ડ': 'd', 'ઢ': 'dh', 'ણ': 'n', 'ત': 't', 'થ': 'th', 'દ': 'd', 'ધ': 'dh', 'ન': 'n',
  'પ': 'p', 'ફ': 'f', 'બ': 'b', 'ભ': 'bh', 'મ': 'm', 'ય': 'y', 'ર': 'r', 'લ': 'l', 'વ': 'v', 'શ': 'sh',
  'ષ': 'sh', 'સ': 's', 'હ': 'h', 'ળ': 'l',
};
const isGu = (c) => !!c && c >= '\u0A80' && c <= '\u0AFF';

export function translit(s) {
  const ch = [...String(s || '').normalize('NFC')];
  let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (GU_CONS[c]) {
      out += GU_CONS[c];
      if (ch[i + 1] === '઼') i++; // nukta
      const next = ch[i + 1];
      if (next === '્') { i++; continue; }            // half letter: no vowel
      if (GU_SIGN[next]) { out += GU_SIGN[next]; i++; continue; }
      if (isGu(next) && next !== 'ઃ') out += 'a';      // inherent "a", dropped at the end of a word
      continue;
    }
    if (GU_VOWEL[c]) out += GU_VOWEL[c];
    else if (c === 'ં' || c === 'ઁ') out += 'n';
    else if (c === 'ઃ') out += 'h';
    else if (GU_SIGN[c]) out += GU_SIGN[c];
    else out += c;
  }
  return out;
}

// ---------------------------------------------------------------- name keys

const stripEnd = (tok, ends) => {
  for (const e of ends) if (tok.length > e.length + 1 && tok.endsWith(e)) return tok.slice(0, -e.length);
  return tok;
};

/** The words that identify a person: honorifics, glue and possessive endings removed. */
export function nameTokens(name) {
  return normalize(name).split(' ')
    .filter((w) => w && !/^\d/.test(w))
    .map((w) => stripEnd(stripEnd(w, POSSESSIVE), HONOR_SUFFIXES))
    .filter((w) => !HONORIFICS.has(w) && !GLUE.has(w) && !CUSTOMER_WORDS.has(w) && !CREDIT_WORDS.has(w));
}

const consonants = (s) => s.replace(/(?!^)[aeiou]/g, '');

/** Comparable forms of a name, in Latin letters whatever script it was written in. */
export function nameKeys(name) {
  const latin = nameTokens(name).map((w) => skeleton(translit(w))).filter(Boolean);
  return { latin, full: latin.join(' '), cons: latin.map(consonants).join(' ') };
}

const keyCache = new Map();
function keysFor(text) {
  let k = keyCache.get(text);
  if (!k) { k = nameKeys(text); if (keyCache.size > 2000) keyCache.clear(); keyCache.set(text, k); }
  return k;
}

const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

function scoreKeys(q, c) {
  if (!q.latin.length || !c.latin.length) return 0;
  let s = similarity(q.full, c.full);
  s = Math.max(s, similarity(q.cons, c.cons) * 0.92); // "kamalesh" vs "kamlesh"
  if (q.latin.length !== c.latin.length) {
    // he said only part of the name ("રમેશભાઈ" for "Ramesh Patel"), or more of it
    const [short, long] = q.latin.length < c.latin.length ? [q.latin, c.latin] : [c.latin, q.latin];
    const per = short.map((a) => Math.max(...long.map((b) => similarity(a, b))));
    s = Math.max(s, avg(per) * (q.latin.length < c.latin.length ? 0.9 : 0.86));
  }
  return s;
}

/** True when two names are the same person's name (same words, ignoring bhai/ben and spelling of letters). */
export function sameName(a, b) {
  const ka = keysFor(a);
  const kb = keysFor(b);
  return !!ka.full && ka.full === kb.full;
}

/**
 * Match a spoken/typed name against saved customers.
 * Returns { top, candidates, confident }: candidates are { customer, score }, best first.
 */
export function matchCustomer(name, customers) {
  const q = keysFor(name);
  if (!q.latin.length) return { top: null, candidates: [], confident: false };
  const scored = [];
  for (const c of customers) {
    let best = 0;
    for (const n of [c.name, ...(c.aliases || [])]) if (n) best = Math.max(best, scoreKeys(q, keysFor(n)));
    if (best >= NAME_MAYBE * 0.8) scored.push({ customer: c, score: Math.round(best * 1000) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  const confident = !!top && top.score >= NAME_SURE && (!second || top.score - second.score >= 0.08);
  return { top: top || null, candidates: scored.slice(0, 5), confident };
}

/** Best match over the speech engine's alternatives: each customer keeps its best score. */
export function matchAny(names, customers) {
  const best = new Map();
  for (const n of names) {
    for (const c of matchCustomer(n, customers).candidates) {
      if (!best.has(c.customer.id) || best.get(c.customer.id).score < c.score) best.set(c.customer.id, c);
    }
  }
  const scored = [...best.values()].sort((a, b) => b.score - a.score);
  const [top, second] = scored;
  const confident = !!top && top.score >= NAME_SURE && (!second || top.score - second.score >= 0.08);
  return { top: top || null, candidates: scored.slice(0, 5), confident };
}

// ---------------------------------------------------------------- what he said

const titleCase = (w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w);

/** A name as it should be shown and saved: tidy spaces, "ramesh" -> "Ramesh". */
export function tidyName(s) {
  return String(s || '').replace(/[^\p{L}\p{M}\p{N}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim()
    .split(' ').map(titleCase).join(' ').slice(0, MAX_NAME).trim();
}

const kind = (w) => {
  const parts = normalize(w).split(' ').filter(Boolean);
  if (!parts.length) return 'empty';
  const all = (s) => parts.every((p) => s.has(p));
  if (all(CUSTOMER_WORDS)) return 'customer';
  if (all(CREDIT_WORDS)) return 'credit';
  if (all(CASH_WORDS)) return 'cash';
  if (all(UPI_WORDS)) return 'upi';
  if (all(PAY_TAIL)) return 'paytail';
  if (all(GLUE)) return 'glue';
  return 'word';
};

/**
 * Read an utterance for customer/payment words.
 *   "ગ્રાહક રમેશભાઈ"        -> { keyword: true, payment: null, name: 'રમેશભાઈ' }
 *   "રમેશભાઈનું ખાતું"       -> { keyword: true, payment: 'credit', name: 'રમેશભાઈ' }
 *   "ઉધાર"                  -> { keyword: true, payment: 'credit', name: '' }
 *   "બે કિલો ઘઉં"            -> { qty: true, ... } (an order, not a name)
 */
export function readCustomerSpeech(text) {
  const raw = String(text || '').split(/\s+/).filter(Boolean);
  let keyword = false;
  let payment = null;
  let upiSeen = false;
  const nameWords = [];
  for (const w of raw) {
    const k = kind(w);
    if (k === 'customer') keyword = true;
    else if (k === 'credit') { keyword = true; payment = 'credit'; }
    else if (k === 'cash') { keyword = true; payment = payment || 'cash'; }
    else if (k === 'upi') { keyword = true; payment = payment || 'upi'; upiSeen = true; }
    else if (k === 'paytail' && upiSeen) { /* "ગૂગલ પે" */ }
    else if (k === 'word' || k === 'paytail') nameWords.push(w);
  }
  let words = nameWords;
  if (keyword) words = words.map((w) => stripEnd(w.normalize('NFC'), POSSESSIVE));
  const name = tidyName(words.join(' '));
  const qty = tokenize(name).some((tk) => tk.t !== 'word' && tk.t !== 'filler' && tk.t !== 'sep');
  return { keyword, payment, name, qty };
}

/** Plausibly a person's name: 1-4 words of letters, no numbers. */
export function looksLikeName(name) {
  const ws = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ws.length >= 1 && ws.length <= 4 && !/\d/.test(name) && /\p{L}/u.test(name) && nameTokens(name).length > 0;
}

/**
 * A saved customer named inside an order ("બે કિલો ઘઉં રમેશભાઈ ખાતે"). Only a
 * sure match on words that aren't an item counts; then the order is the rest.
 * Returns { customer, rest } or null.
 */
export function customerInOrder(text, customers, catalog) {
  if (!customers.length) return null;
  const raw = String(text || '').split(/\s+/).filter(Boolean);
  let best = null;
  for (let len = Math.min(3, raw.length); len >= 1; len--) {
    for (let i = 0; i + len <= raw.length; i++) {
      const words = raw.slice(i, i + len);
      if (words.some((w) => kind(w) !== 'word')) continue;
      const toks = tokenize(words.join(' '));
      if (toks.some((tk) => tk.t !== 'word')) continue; // numbers, units, "and"…
      const m = matchCustomer(words.join(' '), customers);
      if (!m.confident || m.top.score < 0.9) continue;
      const item = matchItem(toks.map((tk) => tk.tok), catalog);
      if (item.itemId && item.score >= MAYBE) continue;
      if (!best || m.top.score > best.score) best = { customer: m.top.customer, score: m.top.score, i, len };
    }
  }
  if (!best) return null;
  const rest = raw.filter((w, k) => (k < best.i || k >= best.i + best.len) && !['customer', 'credit', 'cash', 'upi'].includes(kind(w)));
  return { customer: best.customer, rest: rest.join(' ') };
}

// ---------------------------------------------------------------- records

let seq = 0;
const newId = (p) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newCustomer({ name, phone = '', opening = 0, createdAt = Date.now(), demo } = {}) {
  const c = { id: newId('c'), name: tidyName(name), phone: cleanPhone(phone), opening: rupees(opening), aliases: [], createdAt, updatedAt: createdAt };
  if (demo) c.demo = true;
  return c;
}

export function newPayment({ customerId, amount, ts = Date.now(), mode = 'cash', note = '', demo } = {}) {
  const p = { id: newId('p'), customerId, amount: rupees(amount), ts, mode: mode === 'upi' ? 'upi' : 'cash', note: String(note || '').slice(0, 120), voided: false };
  if (demo) p.demo = true;
  return p;
}

/** Amounts in the app are whole rupees (bills are too). */
export const rupees = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n)) : 0);

/** Indian mobile numbers: keep digits (and a leading +), "" when it isn't a phone number. */
export function cleanPhone(p) {
  const s = String(p || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  const digits = s.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13 ? s : '';
}

/** Number for a wa.me link: 10-digit Indian numbers get the 91 country code. */
export function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith('0')) return `91${d.slice(1)}`;
  return d;
}

// ---------------------------------------------------------------- money

const DAY = 86400000;

/** Oldest credit not yet covered by payments (first in, first paid). null when nothing is due. */
function dueSince(opening, openingTs, creditEntries, paid) {
  let left = paid + (opening < 0 ? -opening : 0);
  const entries = [...(opening > 0 ? [{ ts: openingTs, amount: opening }] : []), ...creditEntries].sort((a, b) => a.ts - b.ts);
  for (const e of entries) {
    if (left >= e.amount) { left -= e.amount; continue; }
    return e.ts;
  }
  return null;
}

/**
 * Per-customer totals for the list: Map id -> { balance, bills, total, monthTotal,
 * lastTs, firstTs, credit, paid, dueSince, lastPaidTs }.
 */
export function summarize(customers, challans, payments, now = Date.now()) {
  const d = new Date(now);
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const by = new Map();
  for (const c of customers) {
    by.set(c.id, { id: c.id, opening: c.opening || 0, openingTs: c.createdAt || 0, credit: 0, paid: 0, bills: 0, total: 0, monthTotal: 0, lastTs: 0, firstTs: 0, lastPaidTs: 0, entries: [] });
  }
  for (const ch of challans) {
    if (!ch.customerId || ch.voided) continue;
    const s = by.get(ch.customerId);
    if (!s) continue;
    s.bills += 1;
    s.total += ch.total;
    if (ch.ts >= monthStart) s.monthTotal += ch.total;
    s.lastTs = Math.max(s.lastTs, ch.ts);
    s.firstTs = s.firstTs ? Math.min(s.firstTs, ch.ts) : ch.ts;
    if (ch.payment === 'credit') { s.credit += ch.total; s.entries.push({ ts: ch.ts, amount: ch.total }); }
  }
  for (const p of payments) {
    if (p.voided) continue;
    const s = by.get(p.customerId);
    if (!s) continue;
    s.paid += p.amount;
    s.lastPaidTs = Math.max(s.lastPaidTs, p.ts);
  }
  for (const s of by.values()) {
    s.balance = s.opening + s.credit - s.paid;
    s.dueSince = s.balance > 0 ? dueSince(s.opening, s.openingTs, s.entries, s.paid) : null;
    delete s.entries;
  }
  return by;
}

export const balanceOf = (customer, challans, payments) => summarize([customer], challans, payments).get(customer.id).balance;

/**
 * Everything for one customer's page: totals, last 6 months, favourite items,
 * payment mix, visit rhythm, and the ledger (newest first) with the running due.
 */
export function customerDetail(customer, challans, payments, now = Date.now()) {
  const s = summarize([customer], challans, payments, now).get(customer.id);
  const bills = challans.filter((c) => c.customerId === customer.id);
  const live = bills.filter((c) => !c.voided);
  const pays = payments.filter((p) => p.customerId === customer.id);

  const d = new Date(now);
  const months = [];
  for (let k = 5; k >= 0; k--) {
    const m = new Date(d.getFullYear(), d.getMonth() - k, 1);
    months.push({ y: m.getFullYear(), m: m.getMonth(), total: 0, count: 0 });
  }
  const items = new Map();
  const pay = { cash: 0, upi: 0, credit: 0 };
  for (const ch of live) {
    const t = new Date(ch.ts);
    const slot = months.find((x) => x.y === t.getFullYear() && x.m === t.getMonth());
    if (slot) { slot.total += ch.total; slot.count += 1; }
    pay[ch.payment in pay ? ch.payment : 'cash'] += ch.total;
    for (const l of ch.lines) {
      const it = items.get(l.itemId) || { itemId: l.itemId, gu: l.gu, en: l.en, unit: l.unit, hue: l.hue, qty: 0, amount: 0, times: 0 };
      it.qty = Math.round((it.qty + l.qty) * 1000) / 1000;
      it.amount += l.amount;
      it.times += 1;
      items.set(l.itemId, it);
    }
  }
  const prevMonth = months[4];
  const visits = [...new Set(live.map((c) => new Date(c.ts).toDateString()))].length;
  const avgGapDays = live.length >= 3 && s.lastTs > s.firstTs ? Math.max(1, Math.round((s.lastTs - s.firstTs) / DAY / (visits - 1 || 1))) : null;

  const entries = [
    ...(customer.opening ? [{ kind: 'opening', ts: customer.createdAt || 0, amount: Math.abs(customer.opening), delta: customer.opening }] : []),
    ...bills.map((c) => ({ kind: 'bill', ts: c.ts, amount: c.total, delta: c.payment === 'credit' && !c.voided ? c.total : 0, ref: c })),
    ...pays.map((p) => ({ kind: 'payment', ts: p.ts, amount: p.amount, delta: p.voided ? 0 : -p.amount, ref: p })),
  ].sort((a, b) => a.ts - b.ts || (a.kind === 'opening' ? -1 : 0));
  let run = 0;
  for (const e of entries) { run += e.delta; e.balance = run; }

  return {
    ...s,
    count: live.length,
    avg: live.length ? Math.round(s.total / live.length) : 0,
    prevMonthTotal: prevMonth.total,
    months,
    items: [...items.values()].sort((a, b) => b.amount - a.amount),
    pay,
    visits,
    avgGapDays,
    ledger: entries.reverse(),
  };
}

// ---------------------------------------------------------------- backup

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Make customer/payment records from a backup file safe (they reach HTML). Bad rows are dropped. */
export function sanitizeCustomers(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.filter((c) => c && typeof c.id === 'string' && c.id && typeof c.name === 'string' && c.name.trim() && !seen.has(c.id) && seen.add(c.id))
    .map((c) => {
      const out = {
        id: str(c.id, 60), name: tidyName(c.name) || str(c.name, MAX_NAME), phone: cleanPhone(c.phone), opening: rupees(num(c.opening) ?? 0),
        aliases: Array.isArray(c.aliases) ? c.aliases.filter((a) => typeof a === 'string').map((a) => a.slice(0, MAX_NAME)).slice(0, 20) : [],
        createdAt: num(c.createdAt) ?? 0, updatedAt: num(c.updatedAt) ?? num(c.createdAt) ?? 0,
      };
      if (c.demo) out.demo = true;
      return out;
    });
}

export function sanitizePayments(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.filter((p) => p && typeof p.id === 'string' && p.id && typeof p.customerId === 'string' && num(p.amount) > 0 && num(p.ts) !== null && !seen.has(p.id) && seen.add(p.id))
    .map((p) => {
      const out = {
        id: str(p.id, 60), customerId: str(p.customerId, 60), amount: rupees(p.amount), ts: p.ts, mode: p.mode === 'upi' ? 'upi' : 'cash',
        note: str(p.note, 120), voided: !!p.voided,
      };
      if (p.voidedAt) out.voidedAt = num(p.voidedAt);
      if (p.demo) out.demo = true;
      return out;
    });
}
