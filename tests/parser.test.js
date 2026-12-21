import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOrder, tokenize, parseQuantity, pickBestParse, normalize, matchItem } from '../js/parser.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

const lines = (text) => parseOrder(text, CAT).lines.map((l) => ({ item: l.itemId, qty: l.qty, review: l.needsReview }));
const qty = (text) => {
  const p = parseQuantity(tokenize(text).filter((t) => t.t !== 'word' && t.t !== 'filler'));
  return p && { value: p.value, unit: p.unit };
};

// ------------------------------------------------------------ quantities

test('Gujarati quantity words', () => {
  assert.deepEqual(qty('અઢીસો'), { value: 250, unit: null });
  assert.deepEqual(qty('અઢી સો ગ્રામ'), { value: 250, unit: 'g' });
  assert.deepEqual(qty('બસો'), { value: 200, unit: null });
  assert.deepEqual(qty('પાંચસો ગ્રામ'), { value: 500, unit: 'g' });
  assert.deepEqual(qty('પાંચ સો'), { value: 500, unit: null });
  assert.deepEqual(qty('દોઢસો'), { value: 150, unit: null });
  assert.deepEqual(qty('સવાસો'), { value: 125, unit: null });
  assert.deepEqual(qty('સાડા ત્રણસો'), { value: 350, unit: null });
  assert.deepEqual(qty('સો ગ્રામ'), { value: 100, unit: 'g' });
});

test('kilo fractions: pav, adho, pono, sava, dodh, adhi, sada', () => {
  assert.deepEqual(qty('પાવ કિલો'), { value: 0.25, unit: 'kg' });
  assert.deepEqual(qty('પા કિલો'), { value: 0.25, unit: 'kg' });
  assert.deepEqual(qty('અડધો કિલો'), { value: 0.5, unit: 'kg' });
  assert.deepEqual(qty('પોણો કિલો'), { value: 0.75, unit: 'kg' });
  assert.deepEqual(qty('સવા કિલો'), { value: 1.25, unit: 'kg' });
  assert.deepEqual(qty('દોઢ કિલો'), { value: 1.5, unit: 'kg' });
  assert.deepEqual(qty('અઢી કિલો'), { value: 2.5, unit: 'kg' });
  assert.deepEqual(qty('સાડા ત્રણ કિલો'), { value: 3.5, unit: 'kg' });
  assert.deepEqual(qty('પોણા બે કિલો'), { value: 1.75, unit: 'kg' });
  assert.deepEqual(qty('સવા બે કિલો'), { value: 2.25, unit: 'kg' });
  assert.deepEqual(qty('પાશેર'), { value: 0.25, unit: 'kg' });
  assert.deepEqual(qty('કિલો'), { value: 1, unit: 'kg' });
});

test('digits, Gujarati digits, glued units, fractions', () => {
  assert.deepEqual(qty('250'), { value: 250, unit: null });
  assert.deepEqual(qty('૨૫૦ ગ્રામ'), { value: 250, unit: 'g' });
  assert.deepEqual(qty('2kg'), { value: 2, unit: 'kg' });
  assert.deepEqual(qty('2.5 કિલો'), { value: 2.5, unit: 'kg' });
  assert.deepEqual(qty('1/2 kg'), { value: 0.5, unit: 'kg' });
  assert.deepEqual(qty('½ kilo'), { value: 0.5, unit: 'kg' });
});

test('compound weights: 2 kg 250 g', () => {
  assert.deepEqual(qty('બે કિલો અઢીસો ગ્રામ'), { value: 2250, unit: 'g' });
  assert.deepEqual(qty('બે કિલો અઢીસો'), { value: 2250, unit: 'g' });
});

test('romanised (Gujlish) and Hindi quantities', () => {
  assert.deepEqual(qty('adhiso'), { value: 250, unit: null });
  assert.deepEqual(qty('pav kilo'), { value: 0.25, unit: 'kg' });
  assert.deepEqual(qty('dedh kilo'), { value: 1.5, unit: 'kg' });
  assert.deepEqual(qty('dhai sau gram'), { value: 250, unit: 'g' });
  assert.deepEqual(qty('half kilo'), { value: 0.5, unit: 'kg' });
});

// ------------------------------------------------------------ full orders

test('the original example: adhiso channa no lot', () => {
  assert.deepEqual(lines('અઢીસો ચણાનો લોટ'), [{ item: 'besan', qty: 0.25, review: false }]);
  assert.deepEqual(lines('adhiso channa no lot'), [{ item: 'besan', qty: 0.25, review: false }]);
});

test('two items in one breath, no separator', () => {
  assert.deepEqual(lines('અઢીસો ચણાનો લોટ બે કિલો ઘઉંનો લોટ'), [
    { item: 'besan', qty: 0.25, review: false },
    { item: 'wheat', qty: 2, review: false },
  ]);
});

test('three items with અને / commas', () => {
  assert.deepEqual(lines('પાંચ કિલો ઘઉં, અડધો કિલો બેસન અને દોઢ કિલો બાજરી'), [
    { item: 'wheat', qty: 5, review: false },
    { item: 'besan', qty: 0.5, review: false },
    { item: 'bajri', qty: 1.5, review: false },
  ]);
});

test('item first, quantity after', () => {
  assert.deepEqual(lines('ચણાનો લોટ અઢીસો ઘઉં બે કિલો'), [
    { item: 'besan', qty: 0.25, review: false },
    { item: 'wheat', qty: 2, review: false },
  ]);
});

test('bare small number means kilos', () => {
  assert.deepEqual(lines('બે બાજરી'), [{ item: 'bajri', qty: 2, review: false }]);
});

test('spelling variants from speech engines', () => {
  assert.deepEqual(lines('૨ કિલો ઘઉનો લોટ'), [{ item: 'wheat', qty: 2, review: false }]);
  assert.deepEqual(lines('એક કિલો મકાઇ'), [{ item: 'makai', qty: 1, review: false }]);
  assert.deepEqual(lines('અડધો કિલો મલ્ટિગ્રેન'), [{ item: 'multi', qty: 0.5, review: false }]);
});

test('fillers are ignored ("ભાઈ … આપજો")', () => {
  assert.deepEqual(lines('ભાઈ બે કિલો ઘઉંનો લોટ આપજો'), [{ item: 'wheat', qty: 2, review: false }]);
  assert.deepEqual(lines('2 kilo chane ka aata de do'), [{ item: 'besan', qty: 2, review: false }]);
});

test('pieces items', () => {
  assert.deepEqual(lines('બે થેલી'), [{ item: 'bag', qty: 2, review: false }]);
});

test('grinding charge for customer grain', () => {
  assert.deepEqual(lines('દસ કિલો દળામણ'), [{ item: 'grinding', qty: 10, review: false }]);
});

// ------------------------------------------------------------ asks instead of guessing

test('missing quantity is flagged, not guessed', () => {
  const [l] = parseOrder('ચણાનો લોટ', CAT).lines;
  assert.equal(l.itemId, 'besan');
  assert.equal(l.qty, null);
  assert.ok(l.flags.includes('qty'));
});

test('unknown item is flagged', () => {
  const [l] = parseOrder('બે કિલો ખાંડ', CAT).lines; // sugar: not in a flour mill catalog
  assert.equal(l.qty, 2);
  assert.ok(l.flags.includes('item'));
  assert.ok(l.needsReview);
});

test('huge quantity is flagged', () => {
  const [l] = parseOrder('પાંચસો કિલો ઘઉં', CAT).lines;
  assert.ok(l.flags.includes('big'));
});

test('kg for a pieces item is flagged', () => {
  const [l] = parseOrder('બે કિલો થેલી', CAT).lines;
  assert.ok(l.flags.includes('unit'));
});

test('inactive items are never matched', () => {
  const cat = CAT.map((c) => (c.id === 'ragi' ? { ...c, active: false } : c));
  const [l] = parseOrder('એક કિલો રાગી', cat).lines;
  assert.notEqual(l.itemId, 'ragi');
  assert.ok(l.needsReview);
});

test('picks the speech alternative that fits the catalog', () => {
  const best = pickBestParse(['અઢીસો ચાલો નો લોટ', 'અઢીસો ચણાનો લોટ'], CAT);
  assert.equal(best.transcript, 'અઢીસો ચણાનો લોટ');
  assert.equal(best.lines[0].itemId, 'besan');
});

test('normalize keeps decimals and splits glued units', () => {
  assert.equal(normalize('2.5kg, 250ગ્રામ.'), '2.5 kg , 250 ગ્રામ');
});

// ------------------------------------------------------------ review findings (pilot hardening)

const brief = (text) => parseOrder(text, CAT).lines.map((l) => [l.itemId, l.qty, l.flags.slice().sort().join(',')]);

test('a stray word at the start does not shift quantities onto the wrong item', () => {
  assert.deepEqual(brief('હવે બે કિલો ઘઉં અઢીસો ચણા'), [['wheat', 2, ''], ['besan', 0.25, '']]);
  assert.deepEqual(brief('રમેશભાઈ પાંચ કિલો બાજરી'), [['bajri', 5, '']]);
});

test('mixed word order splits a quantity run between two items', () => {
  assert.deepEqual(brief('ચણા બે કિલો અઢીસો ઘઉં'), [['besan', 2, ''], ['wheat', 0.25, '']]);
  // ...but a real "2 kg 250 g" is kept whole
  assert.deepEqual(brief('ચણા બે કિલો અઢીસો'), [['besan', 2.25, '']]);
  assert.deepEqual(brief('ચણા બે કિલો અઢીસો ગ્રામ ઘઉં પાંચ કિલો'), [['besan', 2.25, ''], ['wheat', 5, '']]);
});

test('when the pairing itself is unclear, every line of that part asks', () => {
  const ls = brief('ચણા બે કિલો ઘઉં');
  assert.equal(ls.length, 2);
  assert.ok(ls.every(([, , f]) => f.includes('ambiguous')));
});

test('a quantity said before "ને" joins the next item', () => {
  assert.deepEqual(brief('એક કિલો ને બસો ગ્રામ ઘઉં'), [['wheat', 1.2, '']]);
});

test('the same item twice is flagged (often a self-correction)', () => {
  const ls = brief('અઢીસો ચણા ના પાંચસો ચણા');
  assert.equal(ls.length, 2);
  assert.ok(ls.every(([id, , f]) => id === 'besan' && f.includes('dup')));
});

test('bare 50-99 is flagged grams-or-kilos; services are never grams', () => {
  assert.ok(brief('પચાસ ઘઉં')[0][2].includes('unit'));
  assert.deepEqual(brief('પચાસ દળામણ'), [['grinding', 50, '']]);       // grinding comes by the sack
  assert.deepEqual(brief('સો દળામણ'), [['grinding', 100, '']]);
  assert.deepEqual(brief('અઢીસો ચણા'), [['besan', 0.25, '']]);           // "-સો" words are clearly grams
  assert.deepEqual(brief('સાઠ કિલો દળામણ'), [['grinding', 60, '']]);    // a sack of grinding is not "too big"
  assert.ok(brief('સાઠ કિલો ઘઉં')[0][2].includes('big'));
});

test('typed numbers: leading decimal point and thousands comma', () => {
  assert.deepEqual(brief('.5 kg ઘઉં'), [['wheat', 0.5, '']]);
  assert.deepEqual(brief('1,500 ગ્રામ ઘઉં'), [['wheat', 1.5, '']]);
  assert.deepEqual(brief('બે કિલો ઘઉં, અઢીસો ચણા'), [['wheat', 2, ''], ['besan', 0.25, '']]); // list comma still splits
});

test('Gujarati number words 13-90', () => {
  assert.deepEqual(brief('તેર કિલો બાજરી'), [['bajri', 13, '']]);
  assert.deepEqual(brief('પિસ્તાલીસ કિલો ઘઉં'), [['wheat', 45, '']]);
  assert.deepEqual(brief('સિત્તેર કિલો દળામણ'), [['grinding', 70, '']]);
});

test('money orders: "₹50 of besan" becomes the matching weight', () => {
  const [l] = parseOrder('પચાસ રૂપિયાનો ચણાનો લોટ', CAT).lines;
  assert.equal(l.itemId, 'besan');
  assert.equal(l.byAmount, 50);
  assert.ok(Math.abs(l.qty * 110 - 50) < 0.06);
  assert.equal(parseOrder('₹20 besan', CAT).lines[0].byAmount, 20);
  assert.ok(parseOrder('15 રૂપિયાની થેલી', CAT).lines[0].flags.includes('unit')); // 1.5 bags?
});

test('choosing between speech guesses prefers clean lines, not more lines', () => {
  const best = (alts) => pickBestParse(alts, CAT).lines.map((l) => [l.itemId, l.qty]);
  assert.deepEqual(best(['સવાર કિલો મકાઇ', 'સવા કિલો મકાઇ']), [['makai', 1.25]]);
  assert.deepEqual(best(['બે કિલો ઘઉંનો લોટ પાંચ', 'બે કિલો ઘઉંનો લોટ']), [['wheat', 2]]);
  assert.deepEqual(best(['ભજન', 'બે કિલો ઘઉં ભજન']), [['wheat', 2]]); // understood nothing = worst
});

// ------------------------------------------------------------ vocabulary

test('jowar by every name: જાર, જુઆર, જોવાર, Hindi and English spellings', () => {
  for (const w of ['જુવાર', 'જાર', 'જવાર', 'જુઆર', 'જોવાર', 'જ્વાર', 'જુવારી', 'જોંધળા', 'jowar', 'juar', 'juwar', 'jaar', 'jowari', 'jondhla', 'ज्वार', 'sorghum']) {
    assert.deepEqual(brief(`બે કિલો ${w}`), [['jowar', 2, '']], w);
  }
  assert.deepEqual(brief('બે કિલો જારનો લોટ'), [['jowar', 2, '']]);
  assert.deepEqual(brief('જુવારનો લોટ દોઢ કિલો'), [['jowar', 1.5, '']]);
  // near-misses the speech engine writes still find it
  for (const w of ['જુવારો', 'જુવર', 'jhuar', 'joar']) assert.equal(parseOrder(`બે કિલો ${w}`, CAT).lines[0].itemId, 'jowar', w);
});

test('village and Hindi names for the other items', () => {
  const cases = [['ગઉં', 'wheat'], ['ગહું', 'wheat'], ['રોટલી', 'wheat'], ['ભજીયા', 'besan'], ['બાજર', 'bajri'], ['મક્કા', 'makai'], ['ચાવલ', 'rice'],
    ['મૈદા', 'maida'], ['ઝભલું', 'bag'], ['કોથળી', 'bag'], ['દળાઈ', 'grinding']];
  for (const [w, id] of cases) assert.equal(parseOrder(`બે ${w}`, CAT).lines[0].itemId, id, w);
});

test('every name in the catalog finds its own item, and only that one', () => {
  for (const it of CAT) {
    for (const a of [it.gu, it.en, ...it.aliases]) {
      const m = matchItem(normalize(a).split(' '), CAT);
      assert.equal(m.itemId, it.id, `${a} -> ${m.itemId}`);
      assert.ok(m.confident, `${a} is not a sure match`);
    }
  }
});

test('"about" numbers: પાંચેક કિલો is five kilos', () => {
  assert.deepEqual(brief('પાંચેક કિલો ઘઉં'), [['wheat', 5, '']]);
  assert.deepEqual(brief('દસેક કિલો બાજરી'), [['bajri', 10, '']]);
  assert.deepEqual(brief('એકાદ કિલો ચણા'), [['besan', 1, '']]);
  assert.deepEqual(brief('અર્ધો કિલો મેંદો'), [['maida', 0.5, '']]);
});
