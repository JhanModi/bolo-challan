import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchCustomer, matchAny, readCustomerSpeech, looksLikeName, customerInOrder, sameName, tidyName, translit,
  newCustomer, summarize, customerDetail, cleanPhone, waNumber, sanitizeCustomers, sanitizePayments,
} from '../js/customers.js';
import { validateBackup, buildBackup } from '../js/backup.js';
import { DEFAULT_CATALOG as CAT } from '../js/catalog.js';
import { dueLines } from '../js/challan.js';

const cust = (name, extra = {}) => ({ ...newCustomer({ name }), ...extra });
const people = [cust('Ramesh Patel'), cust('કિરણબેન શાહ'), cust('મહેશભાઈ'), cust('Ramesh Suthar'), cust('Kamlesh')];
const named = (name) => people.find((c) => c.name === name);

// ------------------------------------------------------------ matching names

test('names match across Gujarati and English letters, with or without bhai/ben', () => {
  for (const [said, who] of [
    ['રમેશ પટેલ', 'Ramesh Patel'], ['રમેશભાઈ પટેલ', 'Ramesh Patel'], ['kiran shah', 'કિરણબેન શાહ'],
    ['કિરણબેન', 'કિરણબેન શાહ'], ['Mahesh bhai', 'મહેશભાઈ'], ['મહેશ', 'મહેશભાઈ'], ['કમલેશ', 'Kamlesh'],
  ]) {
    const m = matchCustomer(said, people);
    assert.equal(m.top?.customer.name, who, said);
    assert.ok(m.confident, `${said} should be sure`);
  }
});

test('two customers with the same first name: ask, never guess', () => {
  const m = matchCustomer('રમેશભાઈ', people);
  assert.equal(m.confident, false);
  assert.deepEqual(m.candidates.slice(0, 2).map((c) => c.customer.name).sort(), ['Ramesh Patel', 'Ramesh Suthar']);
});

test('an unknown name is not matched to someone else', () => {
  assert.equal(matchCustomer('હેમાબેન', people).confident, false);
  assert.equal(matchCustomer('સુરેશભાઈ', people).confident, false);
  assert.equal(matchCustomer('', people).top, null);
});

test('the speech engine\'s other guesses help: the best one wins', () => {
  const m = matchAny(['રમેશ પટ્ટણી', 'રમેશ પટેલ'], people);
  assert.equal(m.top.customer.name, 'Ramesh Patel');
  assert.ok(m.confident);
});

test('learned other names (aliases) count', () => {
  const c = cust('Hotel Shreeji', { aliases: ['શ્રીજી હોટલ'] });
  assert.ok(matchCustomer('શ્રીજી હોટલ', [c, ...people]).confident);
});

test('same name: honorifics and letter case don\'t make a different person', () => {
  assert.ok(sameName('રમેશભાઈ', 'રમેશ'));
  assert.ok(sameName('ramesh patel', 'Ramesh Patel'));
  assert.ok(sameName('રમેશ પટેલ', 'Ramesh Patel'));
  assert.ok(!sameName('Ramesh Patel', 'Ramesh Suthar'));
});

test('Gujarati letters are read in English letters for comparing', () => {
  assert.equal(translit('રમેશ'), 'ramesh');
  assert.equal(translit('પટેલ'), 'patel');
  assert.equal(translit('કિરણ'), 'kiran');
  assert.equal(translit('Ramesh'), 'Ramesh');
});

// ------------------------------------------------------------ what he said

test('customer and credit words are found, the rest is the name', () => {
  assert.deepEqual(readCustomerSpeech('ગ્રાહક રમેશભાઈ'), { keyword: true, payment: null, name: 'રમેશભાઈ', qty: false });
  assert.deepEqual(readCustomerSpeech('રમેશભાઈનું ખાતું'), { keyword: true, payment: 'credit', name: 'રમેશભાઈ', qty: false });
  assert.deepEqual(readCustomerSpeech('ઉધાર કિરણબેન'), { keyword: true, payment: 'credit', name: 'કિરણબેન', qty: false });
  assert.deepEqual(readCustomerSpeech('ઉધાર'), { keyword: true, payment: 'credit', name: '', qty: false });
  assert.equal(readCustomerSpeech('party ramesh patel').name, 'Ramesh Patel');
  assert.equal(readCustomerSpeech('કિરણબેન ગૂગલ પે').payment, 'upi');
  assert.equal(readCustomerSpeech('રમેશભાઈ રોકડા').payment, 'cash');
});

test('an order is not a name', () => {
  assert.equal(readCustomerSpeech('બે કિલો ઘઉં').qty, true);
  assert.equal(readCustomerSpeech('અઢીસો ચણાનો લોટ').qty, true);
  assert.equal(readCustomerSpeech('રમેશભાઈ').qty, false);
  assert.ok(looksLikeName('રમેશભાઈ પટેલ'));
  assert.ok(!looksLikeName('bhai'));           // only an honorific
  assert.ok(!looksLikeName('a b c d e'));      // too many words
  assert.ok(!looksLikeName('12'));
});

test('a saved customer named inside an order is taken out; the order stays', () => {
  const hit = customerInOrder('બે કિલો ઘઉં રમેશભાઈ પટેલ ખાતે', people, CAT);
  assert.equal(hit.customer.name, 'Ramesh Patel');
  assert.equal(hit.rest, 'બે કિલો ઘઉં');
  assert.equal(customerInOrder('બે કિલો ઘઉં', people, CAT), null);
  assert.equal(customerInOrder('બે કિલો ઘઉં હેમાબેન', people, CAT), null); // not saved: not guessed
  assert.equal(customerInOrder('અઢીસો ચણાનો લોટ', people, CAT), null);   // item words never become a name
});

test('names are tidied for saving', () => {
  assert.equal(tidyName('  ramesh   patel '), 'Ramesh Patel');
  assert.equal(tidyName('રમેશભાઈ!'), 'રમેશભાઈ');
  assert.equal(tidyName('x'.repeat(60)).length, 40);
});

test('phone numbers: Indian mobiles kept, junk dropped, wa.me gets 91', () => {
  assert.equal(cleanPhone('98250 12345'), '9825012345');
  assert.equal(cleanPhone('+91 98250-12345'), '+919825012345');
  assert.equal(cleanPhone('12345'), '');
  assert.equal(waNumber('9825012345'), '919825012345');
  assert.equal(waNumber('09825012345'), '919825012345');
  assert.equal(waNumber('+919825012345'), '919825012345');
});

// ------------------------------------------------------------ dues

const day = (d, h = 10) => new Date(2026, 11, d, h).getTime();
const bill = (no, d, total, payment, customerId, extra = {}) => ({
  no, ts: day(d), total, payment, customerId, voided: false,
  lines: [{ itemId: 'wheat', gu: 'ઘઉં', en: 'Wheat', unit: 'kg', hue: 30, qty: total / 40, price: 40, amount: total }], ...extra,
});

test('dues = old balance + credit bills − payments; voided ones don\'t count', () => {
  const r = cust('Ramesh', { opening: 500, createdAt: day(1) });
  const challans = [
    bill(1, 2, 200, 'credit', r.id),
    bill(2, 3, 120, 'cash', r.id),                     // paid at the counter: not a due
    bill(3, 4, 300, 'credit', r.id, { voided: true }), // voided: not a due
    bill(4, 5, 100, 'credit', 'someone-else'),
  ];
  const payments = [
    { id: 'p1', customerId: r.id, amount: 400, ts: day(6), mode: 'cash', voided: false },
    { id: 'p2', customerId: r.id, amount: 999, ts: day(7), mode: 'cash', voided: true },
  ];
  const s = summarize([r], challans, payments, day(20)).get(r.id);
  assert.equal(s.balance, 500 + 200 - 400);
  assert.equal(s.bills, 2);          // the voided bill isn't a purchase
  assert.equal(s.total, 320);
  assert.equal(s.paid, 400);
});

test('"due since": payments clear the oldest credit first', () => {
  const r = cust('Ramesh', { opening: 0, createdAt: day(1) });
  const challans = [bill(1, 2, 100, 'credit', r.id), bill(2, 5, 100, 'credit', r.id), bill(3, 9, 100, 'credit', r.id)];
  const paid = (amount) => [{ id: 'p', customerId: r.id, amount, ts: day(10), mode: 'cash', voided: false }];
  assert.equal(summarize([r], challans, [], day(20)).get(r.id).dueSince, day(2));
  assert.equal(summarize([r], challans, paid(150), day(20)).get(r.id).dueSince, day(5));
  assert.equal(summarize([r], challans, paid(300), day(20)).get(r.id).dueSince, null);
});

test('customer page: months, favourite items, pay mix and a running ledger', () => {
  const r = cust('Ramesh', { opening: 100, createdAt: day(1) });
  const challans = [bill(1, 2, 200, 'credit', r.id), bill(2, 3, 80, 'upi', r.id), bill(3, 8, 120, 'credit', r.id)];
  const payments = [{ id: 'p1', customerId: r.id, amount: 250, ts: day(6), mode: 'upi', voided: false }];
  const d = customerDetail(r, challans, payments, day(20));
  assert.equal(d.balance, 100 + 200 + 120 - 250);
  assert.equal(d.months.length, 6);
  assert.equal(d.months[5].total, 400);
  assert.equal(d.items[0].itemId, 'wheat');
  assert.equal(d.items[0].times, 3);
  assert.deepEqual(d.pay, { cash: 0, upi: 80, credit: 320 });
  // newest first, each row carrying the due after it
  assert.deepEqual(d.ledger.map((e) => [e.kind, e.balance]), [['bill', 170], ['payment', 50], ['bill', 300], ['bill', 300], ['opening', 100]]);
});

test('credit challans show what was already due', () => {
  assert.deepEqual(dueLines({ payment: 'credit', total: 200, dueBefore: 500 }), { before: 500, after: 700 });
  assert.equal(dueLines({ payment: 'credit', total: 200, dueBefore: 0 }), null);
  assert.equal(dueLines({ payment: 'cash', total: 200, dueBefore: 500 }), null);
  assert.equal(dueLines({ payment: 'credit', total: 200, dueBefore: 500, voided: true }), null);
});

// ------------------------------------------------------------ backups

test('backup: customers and payments travel with the bills', () => {
  const r = cust('Ramesh', { phone: '9825012345', opening: 50 });
  const file = buildBackup({ settings: {}, catalog: CAT, counter: 0, challans: [], events: [], customers: [r], payments: [{ id: 'p1', customerId: r.id, amount: 20, ts: 1, mode: 'upi', voided: false }] });
  const res = validateBackup(JSON.parse(JSON.stringify(file)));
  assert.ok(res.ok);
  assert.equal(res.data.customers[0].name, 'Ramesh');
  assert.equal(res.data.customers[0].opening, 50);
  assert.equal(res.data.payments[0].amount, 20);
});

test('backup: a file from before customers existed still restores', () => {
  const res = validateBackup({ app: 'bolo-challan', format: 1, catalog: CAT, challans: [], counter: 0 });
  assert.ok(res.ok);
  assert.deepEqual(res.data.customers, []);
  assert.deepEqual(res.data.payments, []);
});

test('backup: bad customer/payment rows are dropped and values made plain', () => {
  const cs = sanitizeCustomers([{ id: 'a', name: '<b>Ramesh</b>', phone: 'x', opening: 'lots' }, { id: 'a', name: 'dup' }, { name: 'no id' }, null]);
  assert.equal(cs.length, 1);
  assert.ok(!cs[0].name.includes('<'));
  assert.equal(cs[0].phone, '');
  assert.equal(cs[0].opening, 0);
  const ps = sanitizePayments([{ id: 'p', customerId: 'a', amount: -5, ts: 1 }, { id: 'q', customerId: 'a', amount: 10.4, ts: 1, mode: '<x>' }]);
  assert.deepEqual(ps.map((p) => [p.amount, p.mode]), [[10, 'cash']]);
});
