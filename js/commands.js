// Spoken commands, so a whole bill can be made without touching the phone:
//
//   "હેલો અઢીસો ચણા બે કિલો ઘઉં બસ"   open a bill, say every item, close it
//   "કસ્ટમર રમેશભાઈ"                  who is buying
//   "પેમેન્ટ ઉધાર"                     cash / UPI / credit (ઉધાર)
//   "એડિટ ઘઉં ત્રણ કિલો"               change a line already on the bill
//   "એડિટ ચણા કાઢી નાખો"               take a line off ("એડિટ કાઢો" = the last line)
//   "કેન્સલ"                          throw the whole bill away (Undo on screen)
//
// One breath can hold several: "હેલો બે કિલો ઘઉં કસ્ટમર રમેશભાઈ પેમેન્ટ ઉધાર બસ".
// With the speech language set to Gujarati, Chrome writes these English words in
// Gujarati letters ("કસ્ટમર", "પેમેન્ટ"), so both spellings are listed.
//
// Pure module: no DOM, so it runs in the browser and under `node --test`.
import { normalize, tokenize } from './parser.js';

const keyOf = (w) => normalize(w).replace(/[.,/]/g, ' ').trim();
const lookup = (groups) => {
  const m = new Map();
  for (const [k, words] of Object.entries(groups)) for (const w of words) m.set(keyOf(w), k);
  return m;
};

const COMMANDS = lookup({
  start: ['hello', 'helo', 'hallo', 'hullo', 'હેલો', 'હલો', 'હેલ્લો', 'હલ્લો', 'હેલોવ', 'હૅલો', 'हेलो', 'हैलो'],
  end: ['bas', 'bass', 'bus', 'buss', 'બસ', 'બસ્સ', 'बस', 'done', 'ડન'],
  customer: ['customer', 'costumer', 'custmer', 'કસ્ટમર', 'કષ્ટમર', 'કસ્ટમેર', 'કસ્ટમ્બર', 'ગ્રાહક', 'ઘરાક', 'party', 'પાર્ટી', 'grahak', 'gharak', 'कस्टमर'],
  payment: ['payment', 'payments', 'pement', 'paiment', 'પેમેન્ટ', 'પેમેંટ', 'પેમેન્ટ્સ', 'પેમેન', 'ચુકવણી', 'पेमेंट'],
  edit: ['edit', 'edits', 'એડિટ', 'એડીટ', 'ઍડિટ', 'એડિત', 'એડિટ્સ', 'સુધારો', 'સુધારી', 'ફેરફાર', 'एडिट'],
  cancel: ['cancel', 'cancle', 'કેન્સલ', 'કૅન્સલ', 'કેન્સલ્ડ', 'कैंसल'],
});
// "કસ્ટમરનું નામ …", "પેમેન્ટમાં ઉધાર"
const KEY_SUFFIXES = ['નું', 'નુ', 'નો', 'ની', 'ના', 'માં', 'મા', 'ને'].map((s) => s.normalize('NFC'));

function commandOf(word) {
  const k = keyOf(word);
  if (!k || k.includes(' ')) return null;
  if (COMMANDS.has(k)) return COMMANDS.get(k);
  for (const s of KEY_SUFFIXES) {
    if (k.length > s.length + 2 && k.endsWith(s) && COMMANDS.has(k.slice(0, -s.length))) return COMMANDS.get(k.slice(0, -s.length));
  }
  return null;
}

const isUnitWord = (w) => !!w && tokenize(w)[0]?.t === 'unit';

/**
 * Split one utterance at the command words.
 * "હેલો બે કિલો ઘઉં બસ" -> [{ cmd: 'start', text: 'બે કિલો ઘઉં' }, { cmd: 'end', text: '' }]
 * Words before the first command come back with cmd: null.
 */
export function splitCommands(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const segs = [{ cmd: null, words: [] }];
  words.forEach((w, i) => {
    let cmd = commandOf(w);
    let word = w;
    // "બસો ગ્રામ" (200 g) heard as "બસ ગ્રામ": a number, not "that's all"
    if (cmd === 'end' && isUnitWord(words[i + 1])) { cmd = null; word = 'બસો'; }
    // "એડિટ ચણા કેન્સલ": inside an edit it takes one line off, not the whole bill
    if (cmd === 'cancel' && segs[segs.length - 1].cmd === 'edit') cmd = null;
    if (cmd) segs.push({ cmd, words: [] });
    else segs[segs.length - 1].words.push(word);
  });
  return segs.filter((s) => s.cmd || s.words.length).map((s) => ({ cmd: s.cmd, text: s.words.join(' ').replace(/^[\s,.;।]+|[\s,.;।]+$/g, '') }));
}

/**
 * Commands in what Chrome heard (up to 3 guesses, best first). The command
 * words are read from the best guess; each part's text keeps the matching part
 * of the other guesses when they split the same way, so the order parser can
 * still choose between them.
 * Returns { any, segments: [{ cmd, alts }] }.
 */
export function readCommands(alternatives) {
  const alts = (alternatives || []).filter((a) => a && a.trim());
  if (!alts.length) return { any: false, segments: [] };
  let base = 0;
  let main = splitCommands(alts[0]);
  if (!main.some((s) => s.cmd)) {
    // "Hello" misheard in the first guess: a later guess that starts with it
    base = alts.findIndex((a, i) => i > 0 && splitCommands(a)[0]?.cmd === 'start');
    if (base < 0) return { any: false, segments: [{ cmd: null, alts }] };
    main = splitCommands(alts[base]);
  }
  const sig = (segs) => segs.map((s) => s.cmd).join('|');
  const others = alts.filter((_, i) => i !== base).map(splitCommands).filter((s) => sig(s) === sig(main));
  return {
    any: true,
    segments: main.map((s, i) => ({ cmd: s.cmd, alts: [...new Set([s.text, ...others.map((o) => o[i].text)].filter(Boolean))] })),
  };
}

// ---------------------------------------------------------------- payment

const PAY = lookup({
  cash: ['cash', 'kesh', 'kash', 'કેશ', 'કેસ', 'કૅશ', 'રોકડા', 'રોકડ', 'રોકડું', 'rokda', 'rokad', 'નકદ', 'નગદ', 'nakad', 'nagad', 'कैश', 'नकद'],
  upi: ['upi', 'યુપીઆઈ', 'યુપીઆઇ', 'online', 'ઓનલાઇન', 'ઓનલાઈન', 'gpay', 'phonepe', 'paytm', 'google', 'ગૂગલ', 'ગુગલ', 'ફોનપે', 'પેટીએમ', 'qr', 'ક્યુઆર', 'ક્યૂઆર', 'scan', 'સ્કેન', 'यूपीआई'],
  credit: ['udhar', 'udhaar', 'udhari', 'ઉધાર', 'ઉધારે', 'ઉધારી', 'ઉદાર', 'credit', 'ક્રેડિટ', 'ક્રેડીટ', 'khate', 'khata', 'ખાતે', 'ખાતું', 'ખાતામાં', 'ખાતા', 'baki', 'baaki', 'બાકી', 'उधार'],
});
const PAY_NOISE = new Set(['પે', 'pay', 'થી', 'માં', 'મા', 'કરો', 'કરી', 'છે', 'થશે', 'આપશે', 'આપ્યા', 'ભાઈ', 'લખો', 'લખી', 'રાખો', 'માટે', 'by', 'in', 'se', 'me', 'karo'].map(keyOf));

/** "ઉધાર" -> credit; "યુ પી આઈ" spelled out -> upi. Returns { payment, rest } (rest: other words, maybe a name). */
export function readPayment(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let payment = null;
  const rest = [];
  for (const w of words) {
    const p = PAY.get(keyOf(w));
    if (p) payment = payment || p;
    else if (!PAY_NOISE.has(keyOf(w))) rest.push(w);
  }
  if (!payment) {
    const compact = normalize(text).replace(/[\s,.]/g, '');
    if (/upi|યુપીઆ[ઈઇ]|યૂપીઆ[ઈઇ]/.test(compact)) return { payment: 'upi', rest: '' };
  }
  return { payment, rest: rest.join(' ') };
}

// ---------------------------------------------------------------- edit

const REMOVE = new Set(['કાઢો', 'કાઢી', 'કાઢ', 'કાઢજો', 'કાઢવું', 'kadho', 'kadhi', 'kadhvu', 'nikalo', 'nikal', 'remove', 'delete', 'ડિલીટ', 'ડીલીટ', 'રિમૂવ', 'રીમુવ', 'હટાવો', 'હટાવી', 'hatao', 'રદ', 'cancel', 'cancle', 'કેન્સલ', 'કૅન્સલ', 'નથી', 'nathi', 'zero', 'ઝીરો', 'શૂન્ય'].map(keyOf));
const REMOVE_TAIL = new Set(['નાખો', 'નાખી', 'નાખજો', 'દો', 'દેજો', 'જોઈતું', 'જોઇતું', 'જોઈએ', 'nakho', 'nakhi', 'do', 'joitu', 'karo', 'કરો'].map(keyOf));
const LAST = new Set(['છેલ્લું', 'છેલ્લી', 'છેલ્લો', 'છેલ્લુ', 'last', 'લાસ્ટ', 'chhellu', 'chellu'].map(keyOf));

/**
 * "ઘઉં ત્રણ કિલો" -> { remove: false, last: false, text: 'ઘઉં ત્રણ કિલો' }
 * "ચણા કાઢી નાખો" -> { remove: true, text: 'ચણા' }; "કાઢો" / "છેલ્લું કાઢો" -> { remove: true, last: true }
 */
export function readEdit(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const remove = words.some((w) => REMOVE.has(keyOf(w)));
  const last = words.some((w) => LAST.has(keyOf(w)));
  const kept = words.filter((w) => !REMOVE.has(keyOf(w)) && !LAST.has(keyOf(w)) && !(remove && REMOVE_TAIL.has(keyOf(w))));
  return { remove, last: last || (remove && !kept.length), text: kept.join(' ') };
}

// ---------------------------------------------------------------- yes / no

const YES = new Set(['હા', 'હાં', 'હો', 'હાજી', 'ha', 'haa', 'haan', 'han', 'yes', 'ok', 'okay', 'ઓકે', 'ઓક', 'બરાબર', 'barabar', 'સાચું', 'સાચુ', 'sachu', 'save', 'સેવ', 'ચાલશે', 'chalse', 'हाँ', 'हां', 'ठीक'].map(keyOf));
const NO = new Set(['ના', 'નહીં', 'નહિ', 'નઈ', 'na', 'naa', 'nahi', 'nai', 'no', 'cancel', 'કેન્સલ', 'રહેવા', 'રદ', 'नहीं', 'ना'].map(keyOf));

/** A short spoken answer to a question on screen: 'yes', 'no' or null. */
export function yesNo(text) {
  const words = normalize(text).split(' ').filter((w) => w && w !== ',');
  if (!words.length || words.length > 4) return null;
  const y = words.some((w) => YES.has(w));
  const n = words.some((w) => NO.has(w));
  return y && !n ? 'yes' : n && !y ? 'no' : null;
}

// ---------------------------------------------------------------- shop talk

/**
 * Hands-free, the phone hears everyone in the shop. A parsed line is talk, not
 * an order line, when it has neither a sure item nor a real quantity:
 * "કેમ છો" (no item, no quantity), "પાંચ વાગે આવજે" (a bare number, no item).
 * "બે કિલો <misheard>" stays: it has a unit, so it is a line to correct.
 */
export function isTalk(line) {
  const q = line.parsedQty;
  if (!line.itemId) return !q || (q.bare && !q.unit);
  return !q && line.flags.includes('item');
}
