import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitCommands, readCommands, readPayment, readEdit, yesNo, isTalk } from '../js/commands.js';
import { parseOrder, pickBestParse } from '../js/parser.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';

const cmds = (text) => splitCommands(text).map((s) => s.cmd);

test('one breath: Hello, the items, customer, payment, bas', () => {
  const segs = splitCommands('હેલો અઢીસો ચણા બે કિલો ઘઉં કસ્ટમર રમેશભાઈ પેમેન્ટ ઉધાર બસ');
  assert.deepEqual(segs, [
    { cmd: 'start', text: 'અઢીસો ચણા બે કિલો ઘઉં' },
    { cmd: 'customer', text: 'રમેશભાઈ' },
    { cmd: 'payment', text: 'ઉધાર' },
    { cmd: 'end', text: '' },
  ]);
  const order = pickBestParse([segs[0].text], CAT);
  assert.deepEqual(order.lines.map((l) => [l.itemId, l.qty]), [['besan', 0.25], ['wheat', 2]]);
});

test('commands in English letters, with commas and capitals', () => {
  assert.deepEqual(splitCommands('Hello, 2 kilo wheat, Customer Ramesh bhai, Payment UPI, bas.'), [
    { cmd: 'start', text: '2 kilo wheat' },
    { cmd: 'customer', text: 'Ramesh bhai' },
    { cmd: 'payment', text: 'UPI' },
    { cmd: 'end', text: '' },
  ]);
  assert.deepEqual(cmds('hello be kilo ghau bus'), ['start', 'end']);
});

test('each command can come on its own, as its own utterance', () => {
  assert.deepEqual(splitCommands('હેલો'), [{ cmd: 'start', text: '' }]);
  assert.deepEqual(splitCommands('કસ્ટમર'), [{ cmd: 'customer', text: '' }]);
  assert.deepEqual(splitCommands('એડિટ ઘઉં ત્રણ કિલો'), [{ cmd: 'edit', text: 'ઘઉં ત્રણ કિલો' }]);
  assert.deepEqual(splitCommands('કેન્સલ'), [{ cmd: 'cancel', text: '' }]);
  assert.deepEqual(splitCommands('બસ'), [{ cmd: 'end', text: '' }]);
});

test('command words with Gujarati endings: "કસ્ટમરનું નામ", "પેમેન્ટમાં"', () => {
  assert.deepEqual(splitCommands('કસ્ટમરનું નામ રમેશભાઈ'), [{ cmd: 'customer', text: 'નામ રમેશભાઈ' }]);
  assert.deepEqual(splitCommands('પેમેન્ટમાં ઉધાર'), [{ cmd: 'payment', text: 'ઉધાર' }]);
});

test('"બસ ગ્રામ" is બસો (200 g), not "that\'s all"', () => {
  const segs = splitCommands('હેલો બસ ગ્રામ ચણા');
  assert.deepEqual(segs.map((s) => s.cmd), ['start']);
  const line = parseOrder(segs[0].text, CAT).lines[0];
  assert.equal(line.itemId, 'besan');
  assert.equal(line.qty, 0.2);
});

test('cancel inside an edit removes that line, not the whole bill', () => {
  assert.deepEqual(splitCommands('એડિટ ચણા કેન્સલ'), [{ cmd: 'edit', text: 'ચણા કેન્સલ' }]);
  assert.deepEqual(cmds('કેન્સલ'), ['cancel']);
});

test('ordinary orders never contain a command word', () => {
  for (const order of [
    'અઢીસો ચણાનો લોટ બે કિલો ઘઉંનો લોટ', 'પાંચ કિલો બાજરી અને અડધો કિલો રવો', 'બસો ગ્રામ ચણા',
    'પચાસ રૂપિયાનો ચણાનો લોટ', 'સવા કિલો મકાઇ ને ચણાનો લોટ', 'adhiso besan be kilo ghau', 'ek kilo bajri',
    'દોઢ કિલો જુવાર', 'ત્રણ થેલી', 'દસ કિલો દળામણ',
  ]) assert.deepEqual(cmds(order), [null], order);
});

test('reading the guesses: commands from the best one, the other guesses kept for the order', () => {
  const r = readCommands(['હેલો બે કિલો ઘઉં બસ', 'હેલો બે કિલો ગઉં બસ', 'હેલો બે કિલો ઘઉં']);
  assert.equal(r.any, true);
  assert.deepEqual(r.segments.map((s) => s.cmd), ['start', 'end']);
  assert.deepEqual(r.segments[0].alts, ['બે કિલો ઘઉં', 'બે કિલો ગઉં']); // the third guess split differently
});

test('a "Hello" misheard in the first guess is found in a later one', () => {
  const r = readCommands(['હલ્લા બે કિલો ઘઉં', 'હેલો બે કિલો ઘઉં']);
  assert.equal(r.any, true);
  assert.deepEqual(r.segments, [{ cmd: 'start', alts: ['બે કિલો ઘઉં'] }]);
  assert.equal(readCommands(['બે કિલો ઘઉં', 'બે કિલો ગઉં']).any, false);
});

test('payment words: Gujarati, English, and English written in Gujarati letters', () => {
  for (const [said, p] of [
    ['ઉધાર', 'credit'], ['udhaar', 'credit'], ['ક્રેડિટ', 'credit'], ['ખાતે', 'credit'],
    ['રોકડા', 'cash'], ['cash', 'cash'], ['કેશ', 'cash'],
    ['UPI', 'upi'], ['યુપીઆઈ', 'upi'], ['યુ પી આઈ', 'upi'], ['u p i', 'upi'], ['ગૂગલ પે', 'upi'], ['ઓનલાઇન', 'upi'],
  ]) assert.equal(readPayment(said).payment, p, said);
  assert.deepEqual(readPayment('ઉધાર રમેશભાઈ'), { payment: 'credit', rest: 'રમેશભાઈ' });
  assert.equal(readPayment('ખબર નથી').payment, null);
});

test('edit: a new quantity, a line to remove, or the last line', () => {
  assert.deepEqual(readEdit('ઘઉં ત્રણ કિલો'), { remove: false, last: false, text: 'ઘઉં ત્રણ કિલો' });
  assert.deepEqual(readEdit('ચણા કાઢી નાખો'), { remove: true, last: false, text: 'ચણા' });
  assert.deepEqual(readEdit('besan remove'), { remove: true, last: false, text: 'besan' });
  assert.deepEqual(readEdit('કાઢો'), { remove: true, last: true, text: '' });
  assert.deepEqual(readEdit('છેલ્લું કાઢો'), { remove: true, last: true, text: '' });
});

test('spoken yes and no for a question on screen', () => {
  for (const y of ['હા', 'હા બરાબર', 'ઓકે', 'yes', 'હા સેવ કરો']) assert.equal(yesNo(y), 'yes', y);
  for (const n of ['ના', 'નહીં', 'no', 'ના ભાઈ']) assert.equal(yesNo(n), 'no', n);
  assert.equal(yesNo('હા ના'), null);
  assert.equal(yesNo('બે કિલો ઘઉં'), null);
  assert.equal(yesNo('હા પણ પછી બે કિલો ઘઉં આપજો'), null); // a sentence, not an answer
});

test('hands-free drops shop talk but keeps lines to correct', () => {
  const lines = (text) => parseOrder(text, CAT).lines;
  assert.ok(lines('કેમ છો').every(isTalk), 'greeting');
  assert.ok(lines('પાંચ વાગે આવજે').every(isTalk), 'a bare number with no item');
  assert.ok(!isTalk(lines('બે કિલો ઘઉં')[0]));
  assert.ok(!isTalk(lines('ઘઉં')[0]), 'an item with no quantity is asked about, not dropped');
  assert.ok(!isTalk(lines('બે કિલો ઝુઝુઝુ')[0]), 'a quantity with a unit is a line to correct');
});
