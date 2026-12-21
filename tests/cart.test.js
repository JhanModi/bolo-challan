import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPart, takePart, lastPart, partEvents, readQty, upgradeLines } from '../js/cart.js';
import { parseOrder } from '../js/parser.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

const item = (id) => CAT.find((c) => c.id === id);
let clock = 1;
/** What the app does with one spoken order line. */
function say(cart, text) {
  return parseOrder(text, CAT).lines.map((l) => {
    const q = readQty(l.parsedQty, item(l.itemId));
    return addPart(cart, l.itemId, { source: 'voice', at: clock++, transcript: text, raw: l.raw, words: l.raw, parsedQty: l.parsedQty,
      qty: q.qty, assumedUnit: q.assumedUnit, flags: l.flags, unsure: l.flags.includes('item'), guess: { itemId: l.itemId, qty: q.qty } });
  });
}
const view = (cart) => cart.lines.map((l) => [l.itemId, l.qty]);

test('the same item said again adds to its line, not a new one', () => {
  const cart = { lines: [] };
  say(cart, 'બે કિલો ઘઉં');
  say(cart, 'અઢીસો ચણા');
  const [r] = say(cart, 'એક કિલો ઘઉં');
  assert.deepEqual(view(cart), [['wheat', 3], ['besan', 0.25]]);
  assert.equal(r.before, 2);            // for "ઘઉંનો લોટ +1 કિલો = 3 કિલો"
  assert.equal(r.line.parts.length, 2);
  say(cart, 'પાંચસો ગ્રામ ચણા');
  assert.deepEqual(view(cart), [['wheat', 3], ['besan', 0.75]]);
});

test('the same item twice in one sentence is one line too', () => {
  const cart = { lines: [] };
  say(cart, 'બે કિલો જાર અને એક કિલો જુવાર');
  assert.deepEqual(view(cart), [['jowar', 3]]);
});

test('taps add to the line he spoke, and the first line sets the start time', () => {
  const cart = { lines: [] };
  say(cart, 'એક કિલો બાજરી');
  assert.ok(cart.startedAt > 0);
  addPart(cart, 'bajri', { source: 'tap', at: clock++, qty: 1, guess: { itemId: 'bajri', qty: 1 } });
  assert.deepEqual(view(cart), [['bajri', 2]]);
});

test('"એડિટ છેલ્લું કાઢો" takes off only the last thing said', () => {
  const cart = { lines: [] };
  say(cart, 'બે કિલો ઘઉં');
  say(cart, 'એક કિલો ઘઉં');
  const { line, part } = lastPart(cart);
  takePart(cart, line, part);
  assert.deepEqual(view(cart), [['wheat', 2]]);
  const again = lastPart(cart);
  takePart(cart, again.line, again.part);
  assert.deepEqual(view(cart), []);
});

test('quantities read for the item: grinding bare = kilos, whole bags, no ₹0 lines', () => {
  assert.equal(readQty({ value: 50, unit: null, bare: true }, item('grinding')).qty, 50);
  assert.equal(readQty({ value: 15, unit: 'rs' }, item('bag')).qty, 2);   // ₹15 of ₹10 bags
  assert.equal(readQty({ value: 50, unit: null, bare: true }, item('wheat')).qty, 0.05);
  assert.equal(readQty({ value: 50, unit: null, bare: true }, { unit: 'kg', price: 4 }).qty, 50); // 50 g at ₹4/kg is ₹0: kilos
});

test('the accuracy log keeps one event per utterance', () => {
  const cart = { lines: [] };
  say(cart, 'બે કિલો ઘઉં');
  say(cart, 'એક કિલો ઘઉં');
  const evs = partEvents(cart.lines[0], 5);
  assert.equal(evs.length, 2);
  assert.deepEqual(evs.map((e) => [e.final.qty, e.edited]), [[2, false], [1, false]]);
  // he set the quantity himself: both count as corrected, the total is not split between them
  cart.lines[0].edited = true;
  cart.lines[0].qty = 4;
  assert.deepEqual(partEvents(cart.lines[0], 5).map((e) => [e.final.qty, e.edited]), [[null, true], [null, true]]);
  assert.deepEqual(partEvents(cart.lines[0], 5, true).map((e) => [e.final, e.edited]), [[null, true], [null, true]]);
  // taps are not speech
  addPart(cart, 'rice', { source: 'tap', at: clock++, qty: 1, guess: { itemId: 'rice', qty: 1 } });
  assert.equal(partEvents(cart.lines[1], 5).length, 0);
});

test('a cart saved by v0.4 becomes one line per item, without its broken lines', () => {
  const old = [
    { uid: 'a', itemId: 'wheat', qty: 2, source: 'voice', raw: 'બે કિલો ઘઉં', flags: [], guess: { itemId: 'wheat', qty: 2 } },
    { uid: 'b', itemId: null, qty: 1, source: 'voice', raw: 'એક કિલો ઝુઝુ', flags: ['item'] },
    { uid: 'c', itemId: 'wheat', qty: 1, source: 'tap', flags: [] },
    { uid: 'd', itemId: 'besan', qty: null, source: 'voice', flags: ['qty'] },
  ];
  const lines = upgradeLines(old, (id) => !!item(id));
  assert.deepEqual(lines.map((l) => [l.itemId, l.qty, l.parts.length]), [['wheat', 3, 2]]);
});
