// The bill being made. One line per item: an item said again adds to its line
// ("બે કિલો ઘઉં" … "એક કિલો ઘઉં" = wheat 3 kg). Each thing he said stays on the line
// as a part, so the accuracy log still has one entry per utterance.
// Pure (no DOM): tests/cart.test.js.
//
// line: { uid, itemId, qty, source, parts, edited, editedAt?, editRaw? }
//   edited: he set the quantity himself (qty sheet, "એડિટ ઘઉં ત્રણ કિલો"), so the
//   parts no longer add up to qty.
// part: { source, at, qty, guess, transcript?, heardAlts?, raw?, words?, parsedQty?,
//         assumedUnit?, byAmount?, flags?, unsure?, unitSaid?, flagged? }
//   guess: what the app first understood ({ itemId, qty }), for the accuracy log.
//   unsure: the parser was not sure of the item; its best guess went on the bill.

import { resolveQuantity } from './parser.js';
import { amountOf } from './format.js';

export const round3 = (n) => Math.round(n * 1000) / 1000;

let seq = 0;
const newUid = () => `${Date.now().toString(36)}${(seq++).toString(36)}c`;

/** A quantity he said, read for an item and made sensible: whole bags, and no ₹0 lines. */
export function readQty(parsedQty, it) {
  const q = resolveQuantity(parsedQty, it.unit, it.price, !!it.service);
  let qty = q.qty;
  if (qty > 0 && it.unit === 'pc' && Math.abs(qty - Math.round(qty)) > 1e-9) qty = Math.max(1, Math.round(qty)); // ₹15 of ₹10 bags
  // "પચાસ X" counted as 50 g came to ₹0 at this price: he meant kilos
  if (qty > 0 && q.assumedUnit && it.price > 0 && amountOf(qty, it.price) === 0 && parsedQty?.value) qty = parsedQty.value;
  return { qty: qty > 0 ? round3(qty) : null, assumedUnit: q.assumedUnit, byAmount: q.byAmount, flags: q.flags };
}

/** Put one part on the bill: onto the line for its item, or a new line. */
export function addPart(cart, itemId, part) {
  if (!cart.lines.length) cart.startedAt = Date.now();
  let line = cart.lines.find((x) => x.itemId === itemId);
  const before = line?.qty || 0;
  if (line) {
    line.parts.push(part);
    line.qty = round3(line.qty + part.qty);
  } else {
    line = { uid: newUid(), itemId, qty: part.qty, source: part.source, parts: [part], edited: false };
    cart.lines.push(line);
  }
  return { line, part, before };
}

/** Take one part off its line; the line goes when nothing is left of it. */
export function takePart(cart, line, part) {
  line.parts = line.parts.filter((p) => p !== part);
  const left = round3(line.qty - part.qty);
  if (!line.parts.length || !(left > 0)) cart.lines = cart.lines.filter((l) => l !== line);
  else line.qty = left;
}

/** The newest part (that passes test), with its line. */
export function lastPart(cart, test = () => true) {
  let best = null;
  for (const line of cart.lines) for (const part of line.parts || []) if (test(part) && (!best || part.at >= best.part.at)) best = { line, part };
  return best;
}

/**
 * One accuracy-log event per thing he said (an item said twice is two events).
 * final: what the bill kept for it; null when he threw it away.
 */
export function partEvents(line, ts, discarded = false) {
  return (line.parts || []).filter((p) => p.source !== 'tap').map((p) => {
    let final = null;
    if (!discarded) final = line.edited ? { itemId: line.itemId, qty: line.parts.length === 1 ? line.qty : null } : { itemId: line.itemId, qty: p.qty };
    return {
      ts, source: p.source, transcript: p.transcript, alts: p.heardAlts, raw: p.raw, words: p.words, guess: p.guess, final,
      flagged: !!p.flagged, edited: !final || p.guess?.itemId !== final.itemId || p.guess?.qty !== final.qty,
    };
  });
}

/**
 * A cart saved by an older version (one line per utterance, yellow flags): one line
 * per item with parts. Lines with no known item or no quantity are dropped.
 */
export function upgradeLines(lines, known) {
  const out = [];
  for (const l of lines || []) {
    if (!known(l.itemId) || !(l.qty > 0)) continue;
    const guess = l.guess || { itemId: l.itemId, qty: l.qty };
    const parts = l.parts || [l.source === 'tap'
      ? { source: 'tap', at: 0, qty: l.qty, guess }
      : { source: l.source, at: 0, transcript: l.transcript, heardAlts: l.heardAlts, raw: l.raw, words: l.words, qty: l.qty,
        parsedQty: l.parsedQty, assumedUnit: l.assumedUnit, byAmount: l.byAmount, flags: l.flags || [], guess, flagged: !!l.flagged }];
    const same = out.find((x) => x.itemId === l.itemId);
    if (same) {
      same.parts.push(...parts);
      same.qty = round3(same.qty + l.qty);
      same.edited = same.edited || !!l.edited;
    } else {
      out.push({ uid: l.uid || newUid(), itemId: l.itemId, qty: l.qty, source: l.source, parts, edited: !!l.edited, editRaw: l.editRaw, editedAt: l.editedAt });
    }
  }
  return out;
}
