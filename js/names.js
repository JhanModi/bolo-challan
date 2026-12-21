// "Other names" for an item, made on the phone with no internet and no AI service:
//   - the common names of what a flour mill grinds or sells (હળદર = haldi = turmeric),
//   - the spellings that accents and the speech engine produce (ઘઉં / ગઉં, જુવાર / જુઆર),
//   - the same word in English letters, as people type it (haldar, rajgira).
// A name another item already answers to is never suggested, so a new item can't
// take words away from the old ones. Pure (no DOM): tests/names.test.js.

import { normalize, nameKey, tokenize, matchItem } from './parser.js';

const MAX = 14;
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
];
const KNOWN_ITEMS = KNOWN.map((names, i) => ({ id: `known-${i}`, gu: names[0], en: names[0], aliases: names }));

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

// Chrome set to Gujarati writes English words in Gujarati letters ("ઓટ્સ"), so an
// item named only in English needs that spelling too. A rough reading is enough:
// the matcher forgives small spelling differences.
const L_CONS = [['chh', 'છ'], ['ksh', 'ક્ષ'], ['kh', 'ખ'], ['gh', 'ઘ'], ['ch', 'ચ'], ['jh', 'ઝ'], ['th', 'થ'], ['dh', 'ધ'], ['ph', 'ફ'],
  ['bh', 'ભ'], ['sh', 'શ'], ['ck', 'ક'], ['k', 'ક'], ['c', 'ક'], ['q', 'ક'], ['g', 'ગ'], ['j', 'જ'], ['z', 'ઝ'], ['t', 'ટ'], ['d', 'ડ'],
  ['n', 'ન'], ['p', 'પ'], ['f', 'ફ'], ['b', 'બ'], ['m', 'મ'], ['y', 'ય'], ['r', 'ર'], ['l', 'લ'], ['v', 'વ'], ['w', 'વ'], ['s', 'સ'],
  ['h', 'હ'], ['x', 'ક્સ']];
const L_VOW = [['aa', 'આ', 'ા'], ['ai', 'ઐ', 'ૈ'], ['au', 'ઔ', 'ૌ'], ['ee', 'ઈ', 'ી'], ['oo', 'ઊ', 'ૂ'], ['a', 'અ', ''],
  ['i', 'ઇ', 'િ'], ['u', 'ઉ', 'ુ'], ['e', 'એ', 'ે'], ['o', 'ઓ', 'ો']];
const startsAt = (s, i, list) => list.find(([l]) => s.startsWith(l, i));

export function latinToGu(word) {
  const s = word.toLowerCase().replace(/[^a-z]/g, '');
  let out = '';
  let afterCons = false;
  for (let i = 0; i < s.length;) {
    // a final "y" after a vowel or consonant sounds "ી" ("barley", "soy")
    if (s[i] === 'y' && i === s.length - 1 && i > 0) { out = out.replace(/ે$/, ''); out += afterCons ? 'ી' : 'ઈ'; break; }
    const v = startsAt(s, i, L_VOW);
    if (v) {
      out += afterCons ? v[2] : v[1];
      i += v[0].length;
      while (i < s.length && startsAt(s, i, L_VOW) && !startsAt(s, i, L_VOW.slice(0, 5))) i++; // "oats": the "a" is silent
      afterCons = false;
      continue;
    }
    const c = startsAt(s, i, L_CONS);
    if (!c) { i++; continue; }
    if (afterCons) out += '્';
    out += c[1];
    i += c[0].length;
    afterCons = true;
  }
  return out;
}

// ---------------------------------------------------------------- suggest

/**
 * New "other names" for an item: { gu, en, aliases } as typed in the editor.
 * catalog: every item, so names other items answer to are left out.
 * Returns the names to add, best first (at most 16).
 */
export function suggestNames({ id, gu = '', en = '', aliases = [] } = {}, catalog = []) {
  const others = catalog.filter((c) => c.id !== id);
  const have = [gu, en, ...aliases].filter(Boolean);
  const keys = new Set(have.map(nameKey).filter(Boolean));
  const out = [];
  const offer = (name) => {
    const n = String(name || '').normalize('NFC').trim();
    if (out.length >= MAX || !n || n.length > 40) return;
    const k = nameKey(n);
    if (!k || keys.has(k)) return;                                    // the matcher hears it already
    if (!tokenize(n).every((t) => t.t === 'word')) return;             // a number, unit or filler word ("છ" = six)
    const m = matchItem(normalize(n).split(' '), others);
    if (m.itemId && m.score >= OTHER_ITEM) return;                     // sounds like another item
    keys.add(k);
    out.push(n);
  };

  const words = [...new Set([gu, en].flatMap(coreWords))];
  // 1. what it's called elsewhere: હળદર -> haldi, turmeric (its name must be one of the group's)
  for (const w of words) {
    const m = matchItem(normalize(w).split(' '), KNOWN_ITEMS);
    if (m.itemId && m.score >= 0.9) KNOWN[Number(m.itemId.split('-')[1])].forEach(offer);
  }
  // 2. Gujarati words: other spellings and accents, and the word in English letters
  const guWords = words.filter(isGu);
  for (const w of guWords) {
    const parts = w.split(' ');
    const vars = parts.length === 1 ? guVariants(w) : guVariants(parts[0]).map((v) => [v, ...parts.slice(1)].join(' '));
    vars.slice(0, 3).forEach(offer);
    offer(toLatin(w));
    if (vars[0]) offer(toLatin(vars[0]));
    vars.slice(3).forEach(offer);
  }
  // 3. named only in English: how Chrome set to Gujarati writes it ("Oats" -> "ઓટ્સ")
  if (!guWords.length) for (const w of words.filter(isLatin)) offer(w.split(' ').map(latinToGu).join(' '));
  return out;
}
