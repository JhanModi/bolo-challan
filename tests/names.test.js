import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestNames, guVariants, toLatin, latinToGu, latinReadings, coreWords, KNOWN } from '../js/names.js';
import { parseOrder, matchItem, normalize } from '../js/parser.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

// a new item has one name, in Gujarati or English letters, as the editor saves it
const newItem = (name) => ({ id: 'item-new', name, gu: name, en: name, aliases: [] });
const withItem = (it, names) => [...CAT, { ...it, unit: 'kg', price: 100, aliases: names }];
const heardAs = (cat, said) => parseOrder(said, cat).lines[0]?.itemId;

test('the words that name an item', () => {
  assert.deepEqual(coreWords('જુવારનો લોટ'), ['જુવાર']);
  assert.deepEqual(coreWords('Jowar (sorghum)'), ['jowar', 'sorghum']);
  assert.deepEqual(coreWords('Chokha no lot'), ['chokha']);
});

test('Gujarati in English letters, the way people type it', () => {
  assert.equal(toLatin('હળદર'), 'haldar');
  assert.equal(toLatin('મરચું'), 'marchun');
  assert.equal(toLatin('રાજગરા'), 'rajgara');
  assert.equal(toLatin('સાબુદાણા'), 'sabudana');
  assert.equal(toLatin('કોદરી'), 'kodri');
  assert.equal(toLatin('જોવાર'), 'jowar');
});

test('English letters, the way Chrome writes them in Gujarati', () => {
  assert.equal(latinToGu('locho'), 'લોચો');
  assert.equal(latinToGu('khandvi'), 'ખંદવી');
  assert.equal(latinToGu('carry'), 'કર્રી');                  // a final "y" is a vowel, not ર્ + ી
  assert.equal(latinToGu('barley'), 'બરલી');
  for (const w of ['oats', 'dhokla', 'sattu', 'kopra', 'flakes', 'soy', 'puffy']) {
    for (const r of latinReadings(w)) assert.ok(!/્[ા-ૌ]/.test(r), `${w}: ${r}`); // no vowel sign on a joined letter
  }
  assert.ok(latinReadings('oats').includes('ઓટ્સ'));          // t heard as ટ
  assert.ok(latinReadings('dhokla').includes('ઢોકળા'));       // d as ઢ, l as ળ
  assert.ok(latinReadings('kopra').includes('કોપ્રા'));
});

test('accents and mishearings', () => {
  const v = guVariants('જુવાર');
  for (const w of ['જુઆર', 'જોવાર', 'જ્વાર', 'ઝુવાર']) assert.ok(v.includes(w), w);
  assert.ok(guVariants('ઘઉં').includes('ગઉં'));      // aspirated letter heard plain
  assert.ok(guVariants('બાજરો').includes('બાજરા'));  // masculine / plural
  assert.ok(guVariants('મકાઈ').includes('મકાય'));
  assert.ok(guVariants('હળદર').includes('હલદર'));    // ળ said as લ
  assert.ok(guVariants('છાશ').includes('સાશ'));      // Kathiyawadi
});

test('known things get their names in other languages', () => {
  const h = suggestNames(newItem('હળદર'), CAT);
  for (const w of ['haldi', 'turmeric', 'हल्दी', 'haldar', 'હલદર']) assert.ok(h.includes(w), w);
  const r = suggestNames(newItem('રાજગરાનો લોટ'), CAT);
  for (const w of ['rajgira', 'amaranth', 'રાજગરો']) assert.ok(r.includes(w), w);
  assert.ok(suggestNames(newItem('Oats'), CAT).includes('ઓટ્સ'));
  // only its whole name: "Methi Gota" is not methi, "Sev Mamra" is not mamra
  assert.ok(!suggestNames(newItem('Methi Gota'), CAT).some((n) => /fenugreek/i.test(n)));
  assert.ok(!suggestNames(newItem('Sev Mamra'), CAT).includes('Murmura'));
  const p = suggestNames(newItem('Puffed rice'), CAT);         // English for a known thing: its Gujarati names
  assert.ok(p.includes('મમરા') && p.every((n) => !n.includes('રિકે')), p.join());
});

test('a name typed in English letters gets its Gujarati spellings and other endings', () => {
  const l = suggestNames(newItem('Locho'), CAT);
  for (const w of ['લોચો', 'લોચા', 'Locha', 'Lochu', 'લુચો']) assert.ok(l.includes(w), w);
  assert.ok(suggestNames(newItem('locho'), CAT).includes('locha'));    // typed in small letters: small letters
  const d = suggestNames(newItem('Dhebra'), CAT);              // not a known word: built from its letters
  for (const w of ['ધેબરા', 'ઢેબરા', 'Dhebro', 'ધેબરો']) assert.ok(d.includes(w), w);
  const m = suggestNames(newItem('Methi Gota'), CAT);          // every word of a name gets its accents
  for (const w of ['મેથી ગોતા', 'મેથી ગોટા', 'Methi Goto']) assert.ok(m.includes(w), w);
});

test('an item with a Gujarati name does not get its English name spelled in Gujarati', () => {
  const b = CAT.find((c) => c.id === 'besan');                 // "Besan (gram flour)"
  assert.ok(suggestNames(b, CAT).every((n) => !n.includes('ગ્રમ')));
  const bag = CAT.find((c) => c.id === 'bag');                 // "Carry bag"
  assert.ok(suggestNames(bag, CAT).every((n) => !n.includes('બગ')));
});

test('never a name another item answers to, a number, or a name it already has', () => {
  assert.deepEqual(suggestNames(newItem('ઘઉં'), CAT), []);    // all of them are wheat's
  assert.deepEqual(suggestNames(newItem('બાજરો'), CAT), []);
  for (const g of KNOWN) for (const it of [newItem(g[0])]) {
    for (const n of suggestNames(it, CAT)) {
      const m = matchItem(normalize(n).split(' '), CAT);
      assert.ok(!(m.itemId && m.score >= 0.75), `${g[0]}: "${n}" sounds like ${m.itemId}`);
    }
  }
  const h = suggestNames({ ...newItem('હળદર'), aliases: ['haldi'] }, CAT);
  assert.ok(!h.includes('haldi'));
  assert.ok(suggestNames(newItem('છાશ'), CAT).every((n) => n !== 'છ'));
  for (const n of ['Locho', 'Dhebra', 'Khaman Dhokla', 'હળદર']) assert.ok(suggestNames(newItem(n), CAT).length <= 20, n);
});

test('the default items get only accent spellings, none another item answers to', () => {
  for (const it of CAT) {
    const made = suggestNames(it, CAT);
    assert.ok(made.length <= 8, `${it.id}: ${made.join(', ')}`);
    const cat = CAT.map((c) => (c.id === it.id ? { ...c, aliases: [...c.aliases, ...made] } : c));
    for (const n of made) {
      const m = matchItem(normalize(n).split(' '), cat);
      assert.equal(m.itemId, it.id, `${it.id}: "${n}" is heard as ${m.itemId}`);
    }
  }
});

test('a new item with generated names is heard by voice, and old items still are', () => {
  const it = newItem('હળદર');
  const cat = withItem(it, suggestNames(it, CAT));
  for (const said of ['બસો ગ્રામ હળદર', 'બસો ગ્રામ હલદર', 'બસો ગ્રામ haldi']) assert.equal(heardAs(cat, said), 'item-new', said);
  assert.equal(heardAs(cat, 'બે કિલો જાર'), 'jowar');
  assert.equal(heardAs(cat, 'બે કિલો ઘઉં'), 'wheat');
});

test('"Locho" typed in English letters is heard however he says it', () => {
  const it = newItem('Locho');
  const cat = withItem(it, suggestNames(it, CAT));
  for (const said of ['એક કિલો લોચો', 'એક કિલો લોચા', 'એક કિલો લુચો', 'એક કિલો લોચું', 'એક કિલો locho', 'અડધો કિલો લોછો']) {
    assert.equal(heardAs(cat, said), 'item-new', said);
  }
  assert.equal(heardAs(cat, 'બે કિલો બાજરી'), 'bajri');
});
