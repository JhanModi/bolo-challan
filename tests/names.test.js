import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestNames, guVariants, toLatin, latinToGu, coreWords, KNOWN } from '../js/names.js';
import { parseOrder, matchItem, normalize } from '../js/parser.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

const newItem = (gu, en = '') => ({ id: 'item-new', gu, en, aliases: [] });
const withItem = (it, names) => [...CAT, { ...it, unit: 'kg', price: 100, aliases: names }];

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
  assert.equal(latinToGu('oats'), 'ઓટ્સ');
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
  assert.ok(suggestNames(newItem('', 'Oats'), CAT).includes('ઓટ્સ'));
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
  assert.ok(suggestNames(newItem('હળદર'), CAT).length <= 14);
});

test('the default items have most of their names already', () => {
  for (const it of CAT) assert.ok(suggestNames(it, CAT).length <= 6, it.id); // a few accent spellings at most
});

test('a new item with generated names is heard by voice, and old items still are', () => {
  const it = newItem('હળદર', 'Turmeric');
  const cat = withItem(it, suggestNames(it, CAT));
  for (const said of ['બસો ગ્રામ હળદર', 'બસો ગ્રામ હલદર', 'બસો ગ્રામ haldi']) {
    assert.equal(parseOrder(said, cat).lines[0].itemId, 'item-new', said);
  }
  assert.equal(parseOrder('બે કિલો જાર', cat).lines[0].itemId, 'jowar');
  assert.equal(parseOrder('બે કિલો ઘઉં', cat).lines[0].itemId, 'wheat');
});
