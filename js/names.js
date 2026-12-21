// "Other names" for an item, made on the phone with no internet and no AI service:
//   - the common names of what a flour mill grinds or sells (હળદર = haldi = turmeric),
//   - the spellings that accents and the speech engine produce (ઘઉં / ગઉં, જુવાર / જુઆર),
//   - the same word in English letters, as people type it (haldar, rajgira).
// A name another item already answers to is never suggested, so a new item can't
// take words away from the old ones. Pure (no DOM): tests/names.test.js.

import { normalize, nameKey, tokenize, matchItem } from './parser.js';

const MAX = 20;
// a generated name is a guess: drop it when it even sounds like another item
const OTHER_ITEM = 0.75;

// ---------------------------------------------------------------- known names
// One line per thing, every name it goes by. Only things a chakki grinds or a
// small flour shop sells; the default items already have theirs in catalog.js.
export const KNOWN = [
  ['હળદર', 'હળદળ', 'હલદર', 'haldar', 'haldi', 'turmeric', 'हल्दी'],
  ['મરચું', 'મરચાં', 'લાલ મરચું', 'marchu', 'marcha', 'mirchi', 'chilli', 'red chilli', 'मिर्च', 'मिर्ची'],
  ['ધાણા', 'ધાણા પાવડર', 'dhana', 'dhaniya', 'dhania', 'coriander', 'धनिया'],
  ['ધાણાજીરું', 'ધાણા જીરું', 'dhanajiru', 'dhana jiru', 'dhana jeera'],
  ['જીરું', 'જીરુ', 'jiru', 'jeeru', 'jeera', 'jira', 'cumin', 'जीरा'],
  ['મેથી', 'methi', 'fenugreek', 'मेथी'],
  ['રાઈ', 'રાય', 'rai', 'mustard', 'सरसों'],
  ['ગરમ મસાલો', 'મસાલો', 'garam masala', 'masalo', 'masala', 'गरम मसाला'],
  ['અડદ', 'અળદ', 'adad', 'urad', 'udad', 'black gram', 'उड़द'],
  ['મગ', 'મગની દાળ', 'mag', 'moong', 'mung', 'green gram', 'मूंग'],
  ['તુવેર', 'તુવર', 'tuver', 'tuvar', 'toor', 'tur', 'arhar', 'तुअर', 'अरहर'],
  ['સાબુદાણા', 'સાબુદાણો', 'sabudana', 'sabudana', 'sago', 'साबूदाना'],
  ['રાજગરો', 'રાજગરા', 'rajgaro', 'rajgira', 'rajgara', 'amaranth', 'राजगिरा'],
  ['શિંગોડા', 'શિંગોડાં', 'singoda', 'singhoda', 'singhara', 'water chestnut', 'सिंघाड़ा'],
  ['ફરાળી', 'ફરાળી લોટ', 'farali', 'farali flour', 'upvas', 'फलाहारी'],
  ['મોરૈયો', 'સામો', 'સામા', 'moraiyo', 'samo', 'sama', 'barnyard millet', 'सामा'],
  ['કુટ્ટુ', 'kuttu', 'buckwheat', 'कुट्टू'],
  ['જવ', 'jav', 'jau', 'barley', 'जौ'],
  ['ઓટ્સ', 'ઓટ', 'oats', 'oat', 'ओट्स'],
  ['કોદરી', 'કોદરા', 'kodri', 'kodra', 'kodo', 'kodo millet'],
  ['કાંગ', 'kang', 'kangni', 'foxtail millet', 'कंगनी'],
  ['સોયાબીન', 'સોયા', 'soyabean', 'soybean', 'soya', 'सोयाबीन'],
  ['ખાંડ', 'khand', 'sugar', 'cheeni', 'चीनी'],
  ['મીઠું', 'mithu', 'salt', 'namak', 'नमक'],
  ['ગોળ', 'gol', 'jaggery', 'gud', 'गुड़'],
  ['પૌંઆ', 'પૌવા', 'પૌઆ', 'pauva', 'pauaa', 'poha', 'पोहा'],
  ['મમરા', 'mamra', 'murmura', 'puffed rice', 'मुरमुरे'],
  ['ફાડા', 'fada', 'dalia', 'daliya', 'broken wheat', 'दलिया'],
  ['ચોળા', 'chola', 'chora', 'lobia', 'चौला'],
  ['વટાણા', 'vatana', 'matar', 'peas', 'मटर'],
  ['ઈડલી', 'ઇડલી', 'idli', 'idly', 'इडली'],
  ['ઢોસા', 'ઢોંસા', 'dosa', 'dhosa', 'डोसा'],
  ['ખમણ', 'khaman', 'खमण'],
  ['પાપડ', 'papad', 'पापड़'],
  ['થેપલા', 'thepla', 'थेपला'],
  ['લોચો', 'લોચા', 'locho', 'locha', 'लोचो'],
  ['ખાંડવી', 'khandvi', 'khandavi', 'खांडवी'],
  ['પાત્રા', 'પાતરા', 'patra', 'patara', 'पात्रा'],
  ['ફાફડા', 'fafda', 'fafada', 'फाफड़ा'],
  ['ગાંઠિયા', 'ગાઠિયા', 'gathiya', 'ganthiya', 'gathia', 'गांठिया'],
  ['મુઠિયા', 'મૂઠિયાં', 'muthiya', 'muthia', 'मुठिया'],
  ['ખીચું', 'ખીચુ', 'khichu', 'khichiya', 'खीचू'],
  ['સેવ', 'sev', 'सेव'],
];
// one entry per name, so a match says which name it was ("Sev Mamra" matches મમરા, one word of two)
const KNOWN_NAMES = KNOWN.flatMap((names, i) => names.map((n, j) => ({ id: `${i}-${j}`, gu: n, en: n, aliases: [] })));

// ---------------------------------------------------------------- the words that name it

const STOP = new Set(['લોટ', 'lot', 'loat', 'flour', 'atta', 'aata', 'આટો', 'આટા', 'પાવડર', 'powder',
  'નો', 'ની', 'નું', 'ના', 'no', 'ni', 'nu', 'na', 'of', 'ka', 'ki', 'ke'].map((w) => w.normalize('NFC')));
const GEN = ['નાં', 'નો', 'ની', 'નું', 'નુ', 'ના'].map((w) => w.normalize('NFC'));
const stripGen = (w) => { for (const g of GEN) if (w.length > g.length + 1 && w.endsWith(g)) return w.slice(0, -g.length); return w; };

/** "જુવારનો લોટ" -> ["જુવાર"]; "Jowar (sorghum)" -> ["jowar", "sorghum"]. */
export function coreWords(name) {
  const out = [];
  for (const part of String(name || '').normalize('NFC').toLowerCase().split(/[()[\],/;]+/)) {
    const ws = part.trim().split(/\s+/).filter((w) => w && !STOP.has(w)).map(stripGen);
    if (ws.length) out.push(ws.join(' '));
  }
  return out;
}

const isGu = (s) => /[\u0A80-\u0AFF]/.test(s);
const isLatin = (s) => /^[a-z][a-z ]*$/.test(s);

// ---------------------------------------------------------------- Gujarati spellings

// aspirated and plain letters get mixed up by fast speech and by the speech engine
// (ઘઉં / ગઉં); and many speakers don't keep these apart: ણ/ન, ળ/લ, શ/ષ/સ
const SWAPS = [['ઘ', 'ગ'], ['ધ', 'દ'], ['ભ', 'બ'], ['ખ', 'ક'], ['છ', 'ચ'], ['ઝ', 'જ'], ['ઠ', 'ટ'], ['થ', 'ત'], ['ઢ', 'ડ'], ['ફ', 'પ'],
  ['ણ', 'ન'], ['ળ', 'લ'], ['શ', 'સ'], ['ષ', 'સ']];

/** Ways one Gujarati word gets said or written, most likely first. */
export function guVariants(word) {
  const w = word.normalize('NFC');
  const out = [];
  const add = (v) => { if (v && v !== w && !out.includes(v)) out.push(v); };
  // જુવાર / જુઆર: a વ between vowels is often dropped, and back
  add(w.replace(/([ુો])વા/u, '$1આ'));
  add(w.replace(/([ુો])આ/u, '$1વા'));
  // જુવાર / જોવાર (only in the first syllable)
  if (w[1] === 'ુ') add(w[0] + 'ો' + w.slice(2));
  else if (w[1] === 'ો') add(w[0] + 'ુ' + w.slice(2));
  // જુવાર / જ્વાર
  add(w.replace(/^([\u0A95-\u0AB9])ુવ/u, '$1્વ'));
  // બાજરો / બાજરા, મરચું / મરચા
  if (/ો$/.test(w)) add(w.replace(/ો$/, 'ા'));
  else if (/ા$/.test(w)) add(w.replace(/ા$/, 'ો'));
  else if (/ું$/.test(w)) add(w.replace(/ું$/, 'ા'));
  // મકાઈ / મકાય
  if (/[ઈઇ]$/.test(w)) add(w.replace(/[ઈઇ]$/, 'ય'));
  else if (/ાય$/.test(w)) add(w.replace(/ય$/, 'ઈ'));
  for (const [a, b] of SWAPS) { if (w.includes(a)) add(w.replaceAll(a, b)); else if (w.includes(b) && 'ઘધભખછઝઠથઢફ'.includes(a)) add(w.replaceAll(b, a)); }
  // accents: Kathiyawadi says છ as સ (છાશ / સાસ), Surat and Charotar an opening સ as હ (સાત / હાત)
  if (w.includes('છ')) add(w.replaceAll('છ', 'સ'));
  if (/^સ/.test(w)) add(w.replace(/^સ/, 'હ'));
  return out;
}

// ---------------------------------------------------------------- Gujarati -> English letters

const G_CONS = {
  'ક': 'k', 'ખ': 'kh', 'ગ': 'g', 'ઘ': 'gh', 'ચ': 'ch', 'છ': 'chh', 'જ': 'j', 'ઝ': 'jh', 'ટ': 't', 'ઠ': 'th', 'ડ': 'd', 'ઢ': 'dh',
  'ણ': 'n', 'ત': 't', 'થ': 'th', 'દ': 'd', 'ધ': 'dh', 'ન': 'n', 'પ': 'p', 'ફ': 'f', 'બ': 'b', 'ભ': 'bh', 'મ': 'm', 'ય': 'y',
  'ર': 'r', 'લ': 'l', 'વ': 'v', 'શ': 'sh', 'ષ': 'sh', 'સ': 's', 'હ': 'h', 'ળ': 'l',
};
const G_SIGN = { 'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ru', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ૅ': 'e', 'ૉ': 'o' };
const G_VOWEL = { 'અ': 'a', 'આ': 'a', 'ઇ': 'i', 'ઈ': 'i', 'ઉ': 'u', 'ઊ': 'u', 'ઋ': 'ru', 'એ': 'e', 'ઐ': 'ai', 'ઓ': 'o', 'ઔ': 'au', 'ઍ': 'e', 'ઑ': 'o' };

/**
 * Gujarati -> the way people type it in English letters: "હળદર" -> "haldar",
 * "મરચું" -> "marchun", "જુવાર" -> "juvar". The unwritten "a" after a consonant is
 * dropped where Gujarati doesn't say it: at the end of a word, and in the middle
 * between a vowel and a consonant-vowel (હ-ળ-દ-ર = hal-dar, not ha-la-da-ra).
 */
export function toLatin(text) {
  return String(text || '').normalize('NFC').split(/\s+/).map((word) => {
    const ch = [...word];
    const syl = [];
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      if (G_CONS[c]) {
        let j = i + 1;
        if (ch[j] === '઼') j++;
        const s = { c: G_CONS[c], v: 'a', inh: true, n: '' };
        if (ch[j] === '્') { s.v = ''; s.inh = false; i = j; } else if (G_SIGN[ch[j]]) { s.v = G_SIGN[ch[j]]; s.inh = false; i = j; } else i = j - 1;
        syl.push(s);
      } else if (G_VOWEL[c]) syl.push({ c: '', v: G_VOWEL[c], inh: false, n: '' });
      else if ((c === 'ં' || c === 'ઁ') && syl.length) syl[syl.length - 1].n = 'n';
    }
    const last = syl[syl.length - 1];
    if (last?.inh && syl.length > 1) last.v = '';
    for (let i = 1; i < syl.length - 1; i++) {
      const [a, b, c] = [syl[i - 1], syl[i], syl[i + 1]];
      if (b.inh && !a.cut && a.v && c.c && c.v) { b.v = ''; b.cut = true; }
    }
    return syl.map((x) => x.c + x.v + x.n).join('').replace(/ov/g, 'ow');
  }).join(' ').trim();
}

// ---------------------------------------------------------------- English letters -> Gujarati

// Chrome set to Gujarati writes what he says in Gujarati letters, so a name typed in
// English letters ("Locho", "Dhokla", "Oats") needs its Gujarati spellings. The
// reading follows how Gujarati is typed in English letters:
//   a final "a" is long (dhokla = ઢોકળા), "n" before a consonant is a nasal (khandvi =
//   ખાંડવી), a doubled letter, a word-initial or word-final pair is joined (sattu = સત્તુ,
//   flakes = ફ્લેક્સ, oats = ઓટ્સ), and other pairs have the unwritten "a" between them
//   (marchu = મરચું, dhebra = ઢેબરા). Ambiguous letters get both readings: t/d (ત or ટ),
//   l (લ or ળ), and a consonant + r/y/v (ઢેબરા, but પાત્રા).
const L_CONS = [['chh', 'છ'], ['ksh', 'ક્ષ'], ['kh', 'ખ'], ['gh', 'ઘ'], ['ch', 'ચ'], ['jh', 'ઝ'], ['th', 'થ'], ['dh', 'ધ'], ['ph', 'ફ'],
  ['bh', 'ભ'], ['sh', 'શ'], ['ck', 'ક'], ['k', 'ક'], ['c', 'ક'], ['q', 'ક'], ['g', 'ગ'], ['j', 'જ'], ['z', 'ઝ'], ['t', 'ત'], ['d', 'દ'],
  ['n', 'ન'], ['p', 'પ'], ['f', 'ફ'], ['b', 'બ'], ['m', 'મ'], ['y', 'ય'], ['r', 'ર'], ['l', 'લ'], ['v', 'વ'], ['w', 'વ'], ['s', 'સ'],
  ['h', 'હ'], ['x', 'ક્સ']];
const RETRO = { 'ત': 'ટ', 'થ': 'ઠ', 'દ': 'ડ', 'ધ': 'ઢ' };
// [letters, vowel on its own, vowel sign]; "oa" / "ea" / "ou" are English spellings of one vowel
const L_VOW = [['aa', 'આ', 'ા'], ['ai', 'ઐ', 'ૈ'], ['au', 'ઔ', 'ૌ'], ['ee', 'ઈ', 'ી'], ['oo', 'ઊ', 'ૂ'], ['oa', 'ઓ', 'ો'], ['ea', 'ઈ', 'ી'],
  ['ou', 'ઉ', 'ુ'], ['a', 'અ', ''], ['i', 'ઇ', 'િ'], ['u', 'ઉ', 'ુ'], ['e', 'એ', 'ે'], ['o', 'ઓ', 'ો']];
const startsAt = (s, i, list) => list.find(([l]) => s.startsWith(l, i));

/** Split English letters into consonants and vowels: "khandvi" -> kh a n d v i. */
function latinUnits(word) {
  const s = word.toLowerCase().replace(/[^a-z]/g, '');
  const out = [];
  for (let i = 0; i < s.length;) {
    const v = startsAt(s, i, L_VOW);
    if (v) { out.push({ v: true, lat: v[0], ind: v[1], sign: v[2] }); i += v[0].length; continue; }
    const c = startsAt(s, i, L_CONS);
    if (c) { out.push({ v: false, lat: c[0], gu: c[1] }); i += c[0].length; continue; }
    i++;
  }
  return out;
}

/** One reading of a word in English letters as Gujarati. retro: t/d as ટ/ડ; lateral: l as ળ; join: tr = ત્ર. */
export function latinToGu(word, { retro = false, lateral = false, join = false } = {}) {
  const u = latinUnits(word);
  let out = '';
  for (let i = 0; i < u.length; i++) {
    const x = u[i];
    const prev = u[i - 1];
    const next = u[i + 1];
    if (x.v) {
      if (prev && !prev.v) {
        // after a consonant: a sign; a final "a" is long; a final "y"-like "i" is long
        if (x.lat === 'a' && !next) out += 'ા';
        else if (x.lat === 'i' && !next) out += 'ી';
        else out += x.sign;
      } else out += prev?.v && x.lat === 'a' ? 'આ' : x.ind; // "juar" = જુઆર
      continue;
    }
    // a final "y" after a vowel or consonant sounds "ી" ("barley", "soy")
    if (x.lat === 'y' && !next && prev) {
      const afterSign = /ે$/.test(out);                               // "barley": બાર્લી, not બરલેઈ
      out = out.replace(/ે$/, '');
      out += prev.v && !afterSign ? 'ઈ' : 'ી';
      continue;
    }
    // "n" (or "m" before p/b) before another consonant is a nasal: khandvi, hing, ambli
    if (next && !next.v && prev?.v && (x.lat === 'n' || (x.lat === 'm' && ['p', 'b', 'bh', 'ph'].includes(next.lat)))) { out += 'ં'; continue; }
    let g = x.gu;
    if (retro && RETRO[g]) g = RETRO[g];
    if (lateral && g === 'લ' && i > 0) g = 'ળ';
    out += g;
    // a consonant followed by another consonant: joined, or with the unwritten "a" between
    // (not before a final "y", which is a vowel: "carry" = કર્રી)
    if (next && !next.v && !(next.lat === 'y' && !u[i + 2])) {
      const joined = next.lat === x.lat || i === 0 || !u[i + 2] || (join && ['r', 'y', 'v', 'w'].includes(next.lat));
      if (joined) out += '્';
    }
  }
  return out;
}

/** Other endings people use for the same word in English letters: locho / locha / lochu. */
export function latinVariants(word) {
  const w = word.toLowerCase();
  const out = [];
  const add = (v) => { if (v && v !== w && !out.includes(v)) out.push(v); };
  if (/o$/.test(w)) { add(w.replace(/o$/, 'a')); add(w.replace(/o$/, 'u')); }
  else if (/[^a]a$/.test(w)) add(w.replace(/a$/, 'o'));
  else if (/u$/.test(w)) add(w.replace(/u$/, 'a'));
  // first syllable o / u, but not in "oo", "oa", "ou" (one vowel): jowar / juwar, not sooji / suoji
  if (/^[^aeiou]+o(?![aeiou])/.test(w)) add(w.replace(/^([^aeiou]+)o/, '$1u'));
  else if (/^[^aeiou]+u(?![aeiou])/.test(w)) add(w.replace(/^([^aeiou]+)u/, '$1o'));
  return out;
}

/** All the Gujarati readings of an English-letter word, most likely first. */
export function latinReadings(word) {
  const w = word.toLowerCase();
  const hasTD = /[td]/.test(w);
  const hasL = /.l/.test(w);
  const hasJoin = /[aeiou][bcdfghjklmnpqstvwxz]h?[rvwy][aeiou]/.test(w);
  const forms = [latinToGu(word)];
  if (hasTD && hasL) forms.push(latinToGu(word, { retro: true, lateral: true }));
  if (hasTD) forms.push(latinToGu(word, { retro: true }));
  if (hasL) forms.push(latinToGu(word, { lateral: true }));
  if (hasJoin) forms.push(latinToGu(word, { join: true }), latinToGu(word, { join: true, retro: hasTD }));
  return [...new Set(forms)];
}

// ---------------------------------------------------------------- suggest

/**
 * New "other names" for an item. name: what he typed, in Gujarati or English
 * letters (gu / en are read too, for items that have both). catalog: every item, so
 * names other items answer to are left out. Returns the names to add, best first.
 */
export function suggestNames({ id, name = '', gu = '', en = '', aliases = [] } = {}, catalog = []) {
  const others = catalog.filter((c) => c.id !== id);
  const have = [name, gu, en, ...aliases].filter(Boolean);
  const keys = new Set(have.map(nameKey).filter(Boolean));
  const out = [];
  const offer = (n0) => {
    const n = String(n0 || '').normalize('NFC').trim();
    if (out.length >= MAX || !n || n.length > 40) return;
    const k = nameKey(n);
    if (!k || keys.has(k)) return;                                    // the matcher hears it already
    if (!tokenize(n).every((t) => t.t === 'word')) return;             // a number, unit or filler word ("છ" = six)
    const m = matchItem(normalize(n).split(' '), others);
    if (m.itemId && m.score >= OTHER_ITEM) return;                     // sounds like another item
    keys.add(k);
    out.push(n);
  };
  // a phrase's variants, one word changed at a time (the rest as base() writes them), mixed
  // so every word gets a turn: "sev mamra" -> sev mamro, hev mamra, ...
  const perWord = (phrase, fn, base = (x) => x) => {
    const ws = phrase.split(' ');
    const lists = ws.map((x, i) => fn(x).map((v) => ws.map((y, j) => (j === i ? v : base(y))).join(' ')));
    const mixed = [];
    for (let k = 0; lists.some((l) => k < l.length); k++) for (const l of lists) if (k < l.length) mixed.push(l[k]);
    return mixed;
  };
  const gu0 = (x) => latinReadings(x)[0];

  const words = [...new Set([name, gu, en].flatMap(coreWords))];
  // 1. what it's called elsewhere: હળદર -> haldi, turmeric. Its whole name must be one of the
  // group's: "Methi Gota" is not methi, so it doesn't get "fenugreek". A known thing typed in
  // English letters ("Puffed rice") is then read from its Gujarati name (મમરા), not spelled out.
  const guWords = words.filter(isGu);
  const known = new Set();
  for (const w of words) {
    const n = w.split(' ').length;
    const m = matchItem(normalize(w).split(' '), KNOWN_NAMES.filter((x) => x.gu.split(' ').length === n));
    if (!m.itemId || m.score < 0.9) continue;
    const group = KNOWN[Number(m.itemId.split('-')[0])];
    group.forEach(offer);
    known.add(w);
    const g = group.find(isGu);
    if (g && !guWords.includes(g)) guWords.push(g);
  }
  // 2. Gujarati words: other spellings and accents, and the word in English letters
  for (const w of guWords) {
    const vars = perWord(w, guVariants);
    vars.slice(0, 3).forEach(offer);
    const lat = toLatin(w);
    offer(lat);
    perWord(lat, latinVariants).forEach(offer);
    if (vars[0]) offer(toLatin(vars[0]));
    vars.slice(3).forEach(offer);
  }
  // 3. words in English letters, when that is all it's called ("Locho"): how Chrome writes
  // them in Gujarati, other endings, accents. An item with a Gujarati name has that read
  // instead: its English name is English ("gram flour"), not Gujarati in English letters.
  for (const w of words.some(isGu) ? [] : words.filter((x) => isLatin(x) && !known.has(x))) {
    const reading = w.split(' ').map(gu0).join(' ');
    const readings = [reading, ...perWord(w, (x) => latinReadings(x).slice(1), gu0)];
    offer(reading);                                                    // locho -> લોચો
    const latVars = perWord(w, latinVariants);
    latVars.forEach(offer);                                            // locha, lochu
    const first = perWord(reading, guVariants);
    first.slice(0, 3).forEach(offer);                                  // લોચા, લુચો, લોછો
    readings.slice(1).forEach(offer);                                  // ઢોકળા for dhokla
    latVars.forEach((v) => offer(v.split(' ').map(gu0).join(' ')));
    readings.slice(1).forEach((r) => perWord(r, guVariants).slice(0, 2).forEach(offer));
    first.slice(3).forEach(offer);
  }
  // typed with a capital ("Locho"): suggest "Locha" the same way
  const cap = /^[A-Z]/.test(name || en);
  return cap ? out.map((n) => (isLatin(n) ? n.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : n)) : out;
}
