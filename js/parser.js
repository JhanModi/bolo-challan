// Order parser: turns a spoken or typed order into challan lines.
//
//   "અઢીસો ચણાનો લોટ બે કિલો ઘઉંનો લોટ"
//     -> [{ item: besan, qty: 0.25 kg }, { item: wheat, qty: 2 kg }]
//
// Design rule (carried over from the RAG project): a wrong number on a bill
// is worse than asking again. So:
//   * quantities are parsed by a small deterministic grammar, never guessed;
//   * item names are fuzzy-matched, but only against the shop's own catalog;
//   * anything uncertain is flagged for review instead of silently accepted.
//
// Pure module: no DOM, so it runs in the browser and under `node --test`.

const key = (w) => w.normalize('NFC').toLowerCase();
const table = () => Object.create(null);

// ---------------------------------------------------------------- lexicon

const NUM = table();   // word -> value
const HUND = table();  // compound "X-hundred" word -> base (અઢીસો -> 2.5)
const MOD = table();   // સાડા / સવા / પોણા -> offset applied to the next number
const UNIT = table();  // word -> 'kg' | 'g' | 'pc'
const PRESET = table(); // word -> { value, unit } (old units like પાશેર)

const add = (map, value, words) => { for (const w of words) map[key(w)] = value; };

add(NUM, 1, ['એક', 'ek', 'one']);
add(NUM, 2, ['બે', 'be', 'bey', 'do', 'two']);
add(NUM, 3, ['ત્રણ', 'tran', 'tren', 'teen', 'three']);
add(NUM, 4, ['ચાર', 'char', 'chaar', 'four']);
add(NUM, 5, ['પાંચ', 'panch', 'paanch', 'five']);
add(NUM, 6, ['છ', 'chha', 'chhah', 'six']);
add(NUM, 7, ['સાત', 'saat', 'sat', 'seven']);
add(NUM, 8, ['આઠ', 'aath', 'ath', 'eight']);
add(NUM, 9, ['નવ', 'nav', 'nau', 'nine']);
add(NUM, 10, ['દસ', 'દશ', 'das', 'dus', 'ten']);
add(NUM, 11, ['અગિયાર', 'agiyar', 'gyarah', 'eleven']);
add(NUM, 12, ['બાર', 'baar', 'barah', 'twelve']);
add(NUM, 13, ['તેર', 'ter', 'terah', 'thirteen']);
add(NUM, 14, ['ચૌદ', 'chaud', 'chaudah', 'fourteen']);
add(NUM, 15, ['પંદર', 'pandar', 'pandrah', 'fifteen']);
add(NUM, 16, ['સોળ', 'sol', 'solah', 'sixteen']);
add(NUM, 17, ['સત્તર', 'sattar', 'satrah', 'seventeen']);
add(NUM, 18, ['અઢાર', 'adhar', 'atharah', 'eighteen']);
add(NUM, 19, ['ઓગણીસ', 'oganis', 'unnis', 'nineteen']);
add(NUM, 20, ['વીસ', 'vis', 'vees', 'bees', 'twenty']);
add(NUM, 21, ['એકવીસ', 'ekvis']);
add(NUM, 22, ['બાવીસ', 'bavis']);
add(NUM, 23, ['તેવીસ', 'tevis']);
add(NUM, 24, ['ચોવીસ', 'chovis']);
add(NUM, 25, ['પચીસ', 'પચ્ચીસ', 'pachis', 'pachees', 'pachchis']);
add(NUM, 26, ['છવ્વીસ', 'chhavvis']);
add(NUM, 27, ['સત્તાવીસ', 'sattavis']);
add(NUM, 28, ['અઠ્ઠાવીસ', 'aththavis']);
add(NUM, 29, ['ઓગણત્રીસ', 'ogantris']);
add(NUM, 30, ['ત્રીસ', 'tris', 'trees', 'tees', 'thirty']);
add(NUM, 31, ['એકત્રીસ']);
add(NUM, 32, ['બત્રીસ', 'batris']);
add(NUM, 33, ['તેત્રીસ']);
add(NUM, 34, ['ચોત્રીસ']);
add(NUM, 35, ['પાંત્રીસ', 'pantris']);
add(NUM, 36, ['છત્રીસ', 'chhatris']);
add(NUM, 37, ['સાડત્રીસ']);
add(NUM, 38, ['આડત્રીસ']);
add(NUM, 39, ['ઓગણચાલીસ']);
add(NUM, 40, ['ચાલીસ', 'chalis', 'chalees', 'forty']);
add(NUM, 41, ['એકતાલીસ']);
add(NUM, 42, ['બેતાલીસ']);
add(NUM, 43, ['તેતાલીસ']);
add(NUM, 44, ['ચુંમાલીસ', 'ચુમ્માલીસ']);
add(NUM, 45, ['પિસ્તાલીસ', 'pistalis']);
add(NUM, 46, ['છેતાલીસ']);
add(NUM, 47, ['સુડતાલીસ']);
add(NUM, 48, ['અડતાલીસ']);
add(NUM, 49, ['ઓગણપચાસ']);
add(NUM, 50, ['પચાસ', 'pachas', 'pachaas', 'fifty']);
add(NUM, 60, ['સાઠ', 'સાઈઠ', 'સાંઇઠ', 'sath', 'saath', 'sixty']);
add(NUM, 70, ['સિત્તેર', 'sitter', 'seventy']);
add(NUM, 75, ['પંચોતેર', 'પંચોત્તેર', 'panchoter']);
add(NUM, 80, ['એંસી', 'એંશી', 'ensi', 'eighty']);
add(NUM, 90, ['નેવું', 'nevu', 'ninety']);
add(NUM, 1000, ['હજાર', 'hajar', 'hazar', 'thousand']);
// Gujarati fractions that behave like numbers
add(NUM, 1.5, ['દોઢ', 'dodh', 'dedh', 'derh']);
add(NUM, 2.5, ['અઢી', 'adhi', 'adhai', 'dhai', 'dhaai']);
add(NUM, 0.25, ['પા', 'પાવ', 'pa', 'paa', 'pav', 'paav', 'pao', 'quarter']);
add(NUM, 0.5, ['અડધો', 'અડધું', 'અડધા', 'અડધી', 'અર્ધો', 'અર્ધું', 'અર્ધા', 'અર્ધી', 'અરધો', 'આધો', 'આધા', 'adadho', 'adadhu', 'adadha',
  'adho', 'adhu', 'aadha', 'aadhi', 'aadho', 'adha', 'half', 'आधा', 'आधी']);
// "about": પાંચેક કિલો = about five kilos, which on a bill is five
add(NUM, 1, ['એકાદ', 'ekad']);
add(NUM, 3, ['ત્રણેક']);
add(NUM, 4, ['ચારેક']);
add(NUM, 5, ['પાંચેક', 'panchek']);
add(NUM, 10, ['દસેક', 'દશેક', 'dasek']);
add(NUM, 15, ['પંદરેક']);
add(NUM, 20, ['વીસેક']);
add(NUM, 25, ['પચીસેક']);

// "X-hundred" compounds, spoken as one word
for (const [base, words] of [
  [1, ['એકસો', 'ekso']],
  [2, ['બસો', 'બેસો', 'baso', 'beso']],
  [3, ['ત્રણસો', 'transo', 'traso']],
  [4, ['ચારસો', 'charso', 'chaarso']],
  [5, ['પાંચસો', 'panchso', 'paanchso']],
  [6, ['છસો', 'chhaso']],
  [7, ['સાતસો', 'satso', 'saatso']],
  [8, ['આઠસો', 'aathso', 'athso']],
  [9, ['નવસો', 'navso']],
  [1.25, ['સવાસો', 'savaso', 'sawaso']],
  [1.5, ['દોઢસો', 'dodhso', 'dedhso']],
  [2.5, ['અઢીસો', 'adhiso', 'adhaiso', 'dhaiso']],
]) add(HUND, base, words);

const SAU = new Set(['સો', 'so', 'sau', 'hundred'].map(key));

// સાડા ત્રણ = 3.5, સવા બે = 2.25, પોણા બે = 1.75
add(MOD, 0.5, ['સાડા', 'સાડાં', 'sada', 'sadha', 'saadha', 'sade', 'sadhe', 'saade', 'saadhe']);
add(MOD, 0.25, ['સવા', 'sava', 'savaa', 'sawa']);
add(MOD, -0.25, ['પોણા', 'પોણો', 'પોણી', 'pona', 'pono', 'paune', 'pauna']);
// ...and on their own: સવા કિલો = 1.25 kg, પોણો કિલો = 0.75 kg
const MOD_ALONE = { '0.5': 0.5, '0.25': 1.25, '-0.25': 0.75 };

add(UNIT, 'kg', ['કિલો', 'કિલ્લો', 'કીલો', 'કિલોગ્રામ', 'કેજી', 'કિગ્રા', 'kg', 'kgs', 'kilo', 'kilos',
  'killo', 'kilogram', 'kilograms', 'किलो']);
add(UNIT, 'g', ['ગ્રામ', 'ગ્રા', 'gram', 'grams', 'gm', 'gms', 'g', 'gr', 'ग्राम']);
add(UNIT, 'pc', ['નંગ', 'પેકેટ', 'પીસ', 'nang', 'packet', 'packets', 'pkt', 'pc', 'pcs', 'piece', 'pieces']);
// Sold by money: "પચાસ રૂપિયાનો ચણાનો લોટ" = ₹50 worth of besan
add(UNIT, 'rs', ['રૂપિયા', 'રૂપિયો', 'રૂપિયે', 'રૂ', 'rupiya', 'rupiye', 'rupaye', 'rupiyano', 'rupiyanu', 'rupiyani',
  'rupee', 'rupees', 'rs', 'rupiyā', 'रुपये', 'रुपए']);

add(PRESET, { value: 0.25, unit: 'kg' }, ['પાશેર', 'pasher', 'paasher']);

// Words that separate one item from the next
const SEP = new Set(['અને', 'ને', 'પછી', 'તથા', 'ane', 'ne', 'and', 'aur', 'pachhi', 'then', 'और'].map(key));

// Words with no meaning for the bill ("આપો", "ભાઈ", genitive particles…)
const FILLER = new Set([
  'આપો', 'આપજો', 'આપ', 'આપી', 'દો', 'દેજો', 'જોઈએ', 'જોઇએ', 'છે', 'ભાઈ', 'ભાઇ', 'બેન', 'બહેન', 'જરા',
  'પ્લીઝ', 'મને', 'અમને', 'એ', 'તો', 'જ', 'હા', 'નો', 'ની', 'નું', 'નુ', 'ના', 'નાં', 'નું',
  'apo', 'aapo', 'apjo', 'aapjo', 'joie', 'joiye', 'joiee', 'che', 'chhe', 'bhai', 'ben', 'please',
  'plz', 'de', 'dedo', 'dena', 'chahiye', 'give', 'me', 'mujhe', 'ko', 'ka', 'ki', 'ke',
  'no', 'ni', 'nu', 'na', 'of', 'ok', 'okay',
].map(key));

// Words that are part of item names but don't identify the item
// ("ચણાનો લોટ" and "બાજરીનો લોટ" differ only in the first word).
const ITEM_STOP = new Set(['લોટ', 'lot', 'loat', 'flour', 'atta', 'aata', 'આટો', 'આટા', 'પાવડર', 'powder'].map(key));

const GU_SUFFIXES = ['નાં', 'નો', 'ની', 'નું', 'નુ', 'ના'].map(key);
const ROMAN_SUFFIXES = ['no', 'ni', 'nu', 'na'];

// ---------------------------------------------------------------- normalising

const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
const HI_DIGITS = '०१२३४५६७८९';

export function normalize(text) {
  let s = key(text || '');
  s = s.replace(/[​-‍﻿]/g, '');
  s = s.replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));
  s = s.replace(/[०-९]/g, (d) => String(HI_DIGITS.indexOf(d)));
  s = s.replace(/½/g, ' 0.5 ').replace(/¼/g, ' 0.25 ').replace(/¾/g, ' 0.75 ');
  s = s.replace(/(^|[^\d])\.(\d)/g, '$10.$2');                  // ".5 kg" -> "0.5 kg"
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');                   // "1,500" -> "1500"
  s = s.replace(/(?:₹|\brs\.?)\s*(\d+(?:\.\d+)?)/g, ' $1 rs ');   // "₹50" / "rs 50" -> "50 rs"
  s = s.replace(/[,;|।\n]+/g, ' , ');
  s = s.replace(/(\d)([^\d\s.,/])/g, '$1 $2');   // "250g" -> "250 g"
  s = s.replace(/([^\d\s.,/])(\d)/g, '$1 $2');   // "kg2"  -> "kg 2"
  s = s.replace(/[^\p{L}\p{M}\p{N}\s.,/]/gu, ' ');
  s = s.replace(/(^|\s)\.+|\.+(?=\s|$)/g, ' ');  // stray dots, keep 2.5
  return s.replace(/\s+/g, ' ').trim();
}

/** Loose "skeleton" used only for fuzzy item matching: ignores the spelling
 *  differences speech engines and people make (long/short vowels, anusvara,
 *  doubled letters, aspirated consonants in English letters). */
export function skeleton(s) {
  return key(s)
    .replace(/ી/g, 'િ').replace(/ૂ/g, 'ુ').replace(/ઈ/g, 'ઇ').replace(/ઊ/g, 'ઉ')
    .replace(/[ંઁ઼]/g, '').replace(/ૅ/g, 'ે').replace(/ૉ/g, 'ો')
    .replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/ph/g, 'f')
    .replace(/([bcdgjkpt])h/g, '$1')
    .replace(/(.)\1+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripSuffix(tok) {
  for (const suf of GU_SUFFIXES) {
    if (tok.length > suf.length + 1 && tok.endsWith(suf)) return tok.slice(0, -suf.length);
  }
  return tok;
}

function wordForms(tok) {
  const forms = new Set([tok, stripSuffix(tok)]);
  if (/^[a-z]+$/.test(tok) && tok.length > 4) {
    for (const suf of ROMAN_SUFFIXES) if (tok.endsWith(suf)) forms.add(tok.slice(0, -suf.length));
  }
  return [...forms];
}

// ---------------------------------------------------------------- tokens

function classify(tok) {
  if (tok === ',' || SEP.has(tok)) return { t: 'sep' };
  if (FILLER.has(tok)) return { t: 'filler' };
  if (/^\d+(\.\d+)?$/.test(tok)) return { t: 'num', v: parseFloat(tok) };
  if (/^\d+\/\d+$/.test(tok)) {
    const [a, b] = tok.split('/').map(Number);
    return b > 0 ? { t: 'num', v: a / b } : { t: 'word' };
  }
  if (tok in PRESET) return { t: 'num', v: PRESET[tok].value, unit: PRESET[tok].unit };
  if (tok in HUND) return { t: 'hund', v: HUND[tok] };
  if (SAU.has(tok)) return { t: 'sau' };
  if (tok in MOD) return { t: 'mod', v: MOD[tok] };
  if (tok in NUM) return { t: 'num', v: NUM[tok] };
  if (tok in UNIT) return { t: 'unit', v: UNIT[tok] };
  const s = stripSuffix(tok);            // "કિલોનો" -> "કિલો"
  if (s !== tok) {
    const c = classify(s);
    if (c.t !== 'word' && c.t !== 'sep' && c.t !== 'filler') return c;
  }
  return { t: 'word' };
}

export function tokenize(text) {
  const out = [];
  const raw = normalize(text).split(' ').filter(Boolean);
  raw.forEach((tok, i) => {
    let c = classify(tok);
    // Hindi "de do" = "give": the "do" is not the number two
    if (tok === 'do' && (raw[i - 1] === 'de' || raw[i - 1] === 'dena')) c = { t: 'filler' };
    out.push({ tok, ...c });
  });
  return out;
}

// ---------------------------------------------------------------- quantity

/** Split a run of quantity tokens into terms ("બે કિલો", "અઢીસો"), each with
 *  the index of the token it starts at. */
function quantityTerms(run) {
  const terms = [];
  let st = { mod: null, num: null, hund: false, unit: null, at: 0 };
  const open = () => st.num !== null || st.unit !== null || st.hund;
  const flush = (next) => {
    if (st.mod !== null || open()) {
      let value;
      if (st.num !== null) value = st.num + (st.mod ?? 0);
      else if (st.mod !== null) value = MOD_ALONE[String(st.mod)];
      else value = 1; // "કિલો" alone = one kilo, "સો" alone = 100
      if (st.hund) value *= 100;
      terms.push({ value, unit: st.unit, at: st.at });
    }
    st = { mod: null, num: null, hund: false, unit: null, at: next };
  };
  run.forEach((tk, i) => {
    if (tk.t === 'mod') {
      if (open()) flush(i);
      if (st.mod === null && !open()) st.at = i;
      st.mod = tk.v;
    } else if (tk.t === 'num') {
      if (open()) flush(i);
      if (st.mod === null) st.at = i;
      st.num = tk.v;
      if (tk.unit) st.unit = tk.unit;
    } else if (tk.t === 'hund') {
      if (open()) flush(i);
      if (st.mod === null) st.at = i;
      st.num = tk.v;
      st.hund = true;
    } else if (tk.t === 'sau') {
      if (st.hund || st.unit) flush(i);
      if (st.num === null && st.mod === null) st.at = i;
      st.hund = true;
    } else if (tk.t === 'unit') {
      if (st.unit) flush(i);
      if (!open() && st.mod === null) st.at = i;
      st.unit = tk.v;
    }
  });
  flush(run.length);
  return terms;
}

/**
 * Parse a run of quantity tokens into { value, unit, ambiguous }.
 * unit is 'kg' | 'g' | 'pc' | 'rs' | null (null = he didn't say a unit).
 */
export function parseQuantity(run) {
  const terms = quantityTerms(run);
  if (terms.length === 0) return null;
  if (terms.length === 1) return { value: round3(terms[0].value), unit: terms[0].unit, ambiguous: false, bare: isBare(run) };
  if (terms.some((t) => t.unit === 'rs')) {
    const money = terms.find((t) => t.unit === 'rs');
    return { value: round3(money.value), unit: 'rs', ambiguous: true };
  }

  // "બે કિલો અઢીસો ગ્રામ" / "બે કિલો અઢીસો" -> 2.25 kg
  let grams = 0;
  let ok = true;
  terms.forEach((t, i) => {
    if (t.unit === 'kg') grams += t.value * 1000;
    else if (t.unit === 'g') grams += t.value;
    else if (t.unit === null && i > 0 && terms[i - 1].unit === 'kg' && t.value >= 50 && t.value < 1000) grams += t.value;
    else ok = false;
  });
  if (ok) return { value: round3(grams), unit: 'g', ambiguous: false };
  // e.g. "બે ત્રણ" (two or three?) - keep the first, but make him look.
  return { value: round3(terms[0].value), unit: terms[0].unit, ambiguous: true };
}

// a plain number with no unit word: "100", "પચાસ" (but not "અઢીસો", which is clearly grams)
const isBare = (run) => run.every((tk) => tk.t === 'num' || tk.t === 'mod') && run.some((tk) => tk.t === 'num');

/**
 * Convert a parsed quantity into the item's selling unit.
 * Returns { qty, assumedUnit, flags }.
 * Rule of thumb for a bare number: 50 or more means grams (અઢીસો = 250 g),
 * under 50 means kilos (બે = 2 kg). The UI always shows the unit it chose.
 */
export function resolveQuantity(parsed, unit, price, service = false) {
  const flags = [];
  if (!parsed) return { qty: null, assumedUnit: false, byAmount: null, flags: ['qty'] };
  if (parsed.ambiguous) flags.push('ambiguous');
  let qty;
  let assumedUnit = false;
  if (parsed.unit === 'rs') {
    // ₹ amount -> quantity at today's price (1 g precision keeps the bill within ±₹0.5)
    if (!(price > 0)) return { qty: null, assumedUnit: false, byAmount: parsed.value, flags: [...flags, 'qty'] };
    qty = parsed.value / price;
    if (unit === 'pc' && Math.abs(qty - Math.round(qty)) > 1e-9) flags.push('unit');
    if (unit !== 'pc' && qty > 50) flags.push('big');
    return { qty: qty > 0 ? round3(qty) : null, assumedUnit: false, byAmount: parsed.value, flags: qty > 0 ? flags : [...flags, 'qty'] };
  }
  if (unit === 'pc') {
    if (parsed.unit === 'kg' || parsed.unit === 'g') flags.push('unit');
    qty = parsed.value;
    if (qty > 100) flags.push('big');
  } else {
    if (parsed.unit === 'kg') qty = parsed.value;
    else if (parsed.unit === 'g') qty = parsed.value / 1000;
    else if (parsed.unit === 'pc') { qty = parsed.value; flags.push('unit'); }
    else {
      assumedUnit = true;
      // grinding comes by the sack: "પચાસ દળામણ" is 50 kg, never 50 g
      qty = parsed.value >= 50 && !service ? parsed.value / 1000 : parsed.value;
      // "પચાસ ઘઉં": 50 g or 50 kg? The app counts grams and says "કિલો" fixes it.
      if (!service && parsed.bare && parsed.value >= 50 && parsed.value < 100) flags.push('unit');
    }
    if (qty > (service ? 500 : 50)) flags.push('big'); // grinding comes by the sack
  }
  if (!(qty > 0)) flags.push('qty');
  return { qty: qty > 0 ? round3(qty) : null, assumedUnit, byAmount: null, flags };
}

const round3 = (n) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------- items

function levenshtein(a, b) {
  const A = [...a];
  const B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[B.length];
}

export function similarity(a, b) {
  if (a === b) return 1;
  const len = Math.max([...a].length, [...b].length);
  return len ? 1 - levenshtein(a, b) / len : 0;
}

/** Reduce a phrase to the words that identify an item. */
function identifying(words) {
  const ws = words.map(key).filter((w) => !FILLER.has(w));
  const kept = ws.filter((w) => !ITEM_STOP.has(w) && !ITEM_STOP.has(stripSuffix(w)));
  return kept.length ? kept : ws; // "atta" alone still means wheat atta
}

/** What the matcher compares for one item name: two names with the same key match the same. */
export const nameKey = (name) => skeleton(identifying(normalize(name).split(' ')).map(stripSuffix).join(' '));

const aliasCache = new WeakMap();
function aliasesOf(item) {
  let list = aliasCache.get(item);
  if (!list) {
    const names = [item.gu, item.en, ...(item.aliases || [])].filter(Boolean);
    list = [...new Set(names.map(nameKey))];
    aliasCache.set(item, list);
  }
  return list;
}

export const CONFIDENT = 0.8;
export const MAYBE = 0.55;

/**
 * Match words against the catalog. Returns { itemId, score, alts, confident }.
 * alts: other plausible items, best first, for the "did you mean" chips.
 */
export function matchItem(words, catalog) {
  const toks = identifying(words);
  if (!toks.length) return { itemId: null, score: 0, alts: [], confident: false };
  const forms = toks.map(wordForms);
  const joinedRaw = skeleton(toks.join(' '));
  const joinedStripped = skeleton(toks.map(stripSuffix).join(' '));

  const scored = catalog
    .filter((it) => it.active !== false)
    .map((it) => {
      let best = 0;
      for (const alias of aliasesOf(it)) {
        best = Math.max(best, similarity(joinedRaw, alias), similarity(joinedStripped, alias));
        if (toks.length > 1) {
          // one word of a longer phrase matches ("ભાઈ ચણા") - slightly less sure
          for (const fs of forms) for (const f of fs) best = Math.max(best, similarity(skeleton(f), alias) * 0.92);
        }
      }
      return { id: it.id, score: best };
    })
    .sort((a, b) => b.score - a.score);

  const [top, second] = scored;
  if (!top || top.score < MAYBE) {
    return { itemId: null, score: top?.score ?? 0, alts: scored.slice(0, 3).filter((s) => s.score >= 0.35).map((s) => s.id), confident: false };
  }
  const margin = top.score - (second?.score ?? 0);
  const confident = top.score >= CONFIDENT && (top.score === 1 || margin >= 0.08);
  const alts = scored.slice(1, 4).filter((s) => s.score >= MAYBE - 0.1).map((s) => s.id);
  return { itemId: top.id, score: round3(top.score), alts, confident };
}

// ---------------------------------------------------------------- orders

/**
 * Parse a whole order. Each line:
 *   { raw, itemId, score, alts, parsedQty, qty, assumedUnit, byAmount, flags, needsReview }
 * flags: 'item' (not sure which item), 'qty' (no quantity heard),
 *        'unit' (unit doesn't fit item / grams or kilos?), 'big' (suspiciously large),
 *        'ambiguous' (several readings fit), 'dup' (same item twice in one order).
 */
export function parseOrder(text, catalog) {
  const toks = tokenize(text);
  let chunks = [[]];
  for (const tk of toks) {
    if (tk.t === 'sep') chunks.push([]);
    else if (tk.t !== 'filler') chunks[chunks.length - 1].push(tk);
  }
  chunks = chunks.filter((c) => c.length);
  // "એક કિલો ને બસો ગ્રામ ઘઉં": a chunk that is only a quantity belongs to the next one
  for (let i = chunks.length - 2; i >= 0; i--) {
    if (chunks[i].every((tk) => tk.t !== 'word')) chunks.splice(i, 2, [...chunks[i], ...chunks[i + 1]]);
  }

  const lines = [];
  for (const chunk of chunks) {
    // group into runs of quantity tokens and word tokens
    const runs = [];
    for (const tk of chunk) {
      const kind = tk.t === 'word' ? 'W' : 'Q';
      const last = runs[runs.length - 1];
      if (last && last.kind === kind) last.toks.push(tk);
      else runs.push({ kind, toks: [tk] });
    }
    const best = bestPairing(runs, catalog);
    // a quantity or an item left without a partner means the pairing itself may
    // be wrong ("ચણા બે કિલો ઘઉં"): make him look at every line of this part
    const doubtful = best.lines.length > 1 && best.hard > 0;
    for (const l of best.lines) {
      if (doubtful && !l.flags.includes('ambiguous')) l.flags.push('ambiguous');
      lines.push(l);
    }
  }

  // "હવે બે કિલો ઘઉં…": a stray word with no quantity that sounds like no item is
  // just talk, not a line (the full sentence is still shown to him as heard)
  if (lines.length > 1) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!l.itemId && !l.parsedQty && lines.length > 1) lines.splice(i, 1);
    }
  }

  // "અઢીસો ચણા ના પાંચસો ચણા": same item twice is usually a self-correction
  const seen = new Map();
  for (const l of lines) if (l.itemId) seen.set(l.itemId, (seen.get(l.itemId) || 0) + 1);
  for (const l of lines) if (seen.get(l.itemId) > 1 && !l.flags.includes('dup')) l.flags.push('dup');
  for (const l of lines) l.needsReview = l.flags.length > 0;

  const score = lines.reduce((s, l) => s + (l.itemId ? l.score : 0) + (l.qty ? 0.5 : 0) - l.flags.length * 0.3, 0);
  return { transcript: text, lines, score };
}

const SWITCH_COST = 0.4; // he changed word order mid-sentence
const SPLIT_COST = 0.6;  // one quantity run was split between two items

/**
 * Pair quantity runs with item runs. He may say "અઢીસો ચણા" (quantity first),
 * "ચણા અઢીસો" (item first), mix the two, or start with a stray word ("હવે …").
 * Try every pairing and keep the one that leaves the least unexplained:
 *   paired + item found 0, paired + no item 1.5, lone stray word 0.5,
 *   lone item or lone quantity 2 ("hard": the pairing may be wrong).
 */
function bestPairing(runs, catalog) {
  const memo = new Map();
  const pairCost = (l) => (l.itemId ? 0 : 1.5) + 0.1 * l.flags.length;
  const sw = (prev, dir) => (prev && prev !== dir ? SWITCH_COST : 0);

  function go(i, prev) {
    if (i >= runs.length) return { cost: 0, hard: 0, lines: [] };
    const k = `${i}|${prev}`;
    if (memo.has(k)) return memo.get(k);
    const a = runs[i];
    const b = runs[i + 1];
    const options = [];

    if (b) { // pair a with b
      const dir = a.kind === 'Q' ? 'qf' : 'if';
      const l = a.kind === 'Q' ? buildLine(a.toks, b.toks, catalog, false) : buildLine(b.toks, a.toks, catalog, true);
      const rest = go(i + 2, dir);
      options.push({ cost: pairCost(l) + sw(prev, dir) + rest.cost, hard: rest.hard, lines: [l, ...rest.lines] });
    }
    const c = runs[i + 2];
    if (a.kind === 'W' && b?.kind === 'Q' && c?.kind === 'W') {
      // "ચણા બે કિલો અઢીસો ઘઉં" = besan 2 kg + wheat 250 g, not besan 2.25 kg
      const terms = quantityTerms(b.toks);
      for (let t = 1; t < terms.length; t++) {
        const cut = terms[t].at;
        const l1 = buildLine(b.toks.slice(0, cut), a.toks, catalog, true);
        const l2 = buildLine(b.toks.slice(cut), c.toks, catalog, false);
        const rest = go(i + 3, 'qf');
        options.push({ cost: pairCost(l1) + pairCost(l2) + SPLIT_COST + sw(prev, 'if') + SWITCH_COST + rest.cost, hard: rest.hard, lines: [l1, l2, ...rest.lines] });
      }
    }
    { // a on its own
      const l = a.kind === 'Q' ? buildLine(a.toks, null, catalog, false) : buildLine(null, a.toks, catalog, true);
      const hard = a.kind === 'Q' || l.itemId ? 1 : 0;
      const rest = go(i + 1, prev);
      options.push({ cost: (hard ? 2 : 0.5) + rest.cost, hard: hard + rest.hard, lines: [l, ...rest.lines] });
    }
    let best = options[0];
    for (const o of options) if (o.cost < best.cost - 1e-9) best = o;
    memo.set(k, best);
    return best;
  }
  // lines are built fresh per option; copy so a shared memo entry is never mutated twice
  const best = go(0, null);
  return { ...best, lines: best.lines.map((l) => ({ ...l, flags: [...l.flags] })) };
}

function buildLine(qToks, wToks, catalog, itemFirst) {
  const q = qToks || [];
  const w = wToks || [];
  const order = itemFirst ? [...w, ...q] : [...q, ...w];
  const parsedQty = q.length ? parseQuantity(q) : null;
  const m = w.length ? matchItem(w.map((t) => t.tok), catalog) : { itemId: null, score: 0, alts: [], confident: false };
  const item = catalog.find((c) => c.id === m.itemId);
  const flags = [];
  if (!m.itemId || !m.confident) flags.push('item');
  const res = resolveQuantity(parsedQty, item?.unit ?? 'kg', item?.price, !!item?.service);
  for (const f of res.flags) if (!flags.includes(f)) flags.push(f);
  return {
    raw: order.map((t) => t.tok).join(' '),
    itemId: m.itemId,
    score: m.score,
    alts: m.alts,
    parsedQty,
    qty: res.qty,
    assumedUnit: res.assumedUnit,
    byAmount: res.byAmount,
    flags,
    needsReview: flags.length > 0,
  };
}

/**
 * The speech engine returns several guesses (alternatives), best first. Parse
 * each and keep the one that explains the most lines cleanly; on a tie keep
 * the engine's own order. (Rewarding more lines would let noise win.)
 */
export function pickBestParse(alternatives, catalog) {
  let best = null;
  let bestKey = null;
  for (const alt of alternatives) {
    if (!alt || !alt.trim()) continue;
    const p = parseOrder(alt, catalog);
    const good = p.lines.filter((l) => !l.needsReview).length;
    const key = p.lines.length ? [good, -(p.lines.length - good)] : [-1, 0]; // understood nothing = worst
    if (!best || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) { best = p; bestKey = key; }
  }
  return best ?? { transcript: '', lines: [], score: 0 };
}
