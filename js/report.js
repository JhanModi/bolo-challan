// Monthly report: computed on the phone from the challans in IndexedDB.
import { t, getLang } from './i18n.js';
import { esc, money, moneyShort, kgText, monthText, qtyText, dateKey } from './format.js';
import { icon } from './icons.js';

const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const inMonth = (y, m) => (c) => { const d = new Date(c.ts); return d.getFullYear() === y && d.getMonth() === m; };

export function computeReport(challans, events, catalog, y, m) {
  const live = challans.filter((c) => !c.voided);
  const cur = live.filter(inMonth(y, m));
  const py = m === 0 ? y - 1 : y;
  const pm = m === 0 ? 11 : m - 1;
  // A month still in progress is compared with the same days of last month,
  // otherwise 17 days of December would always "lose" to all of November.
  const today = new Date();
  const partial = today.getFullYear() === y && today.getMonth() === m;
  const cutoff = partial ? today.getDate() : 31;
  const prev = live.filter(inMonth(py, pm)).filter((c) => new Date(c.ts).getDate() <= cutoff);

  const days = new Date(y, m + 1, 0).getDate();
  const daily = Array.from({ length: days }, (_, i) => ({ day: i + 1, total: 0, count: 0 }));
  const hours = Array.from({ length: 24 }, () => 0);
  const items = new Map();
  const pay = { cash: { amount: 0, count: 0 }, upi: { amount: 0, count: 0 }, credit: { amount: 0, count: 0 } };
  let flourKg = 0;

  for (const c of cur) {
    const d = new Date(c.ts);
    daily[d.getDate() - 1].total += c.total;
    daily[d.getDate() - 1].count += 1;
    hours[d.getHours()] += 1;
    (pay[c.payment] || pay.cash).amount += c.total;
    (pay[c.payment] || pay.cash).count += 1;
    for (const l of c.lines) {
      const k = l.itemId || l.gu;
      const it = items.get(k) || { id: l.itemId, gu: l.gu, en: l.en, unit: l.unit, hue: l.hue, qty: 0, amount: 0 };
      it.qty += l.qty;
      it.amount += l.amount;
      items.set(k, it);
      if (l.unit === 'kg' && !l.service) flourKg += l.qty;
    }
  }
  const total = sum(cur, (c) => c.total);
  const prevTotal = sum(prev, (c) => c.total);

  // voice / typing accuracy from the parse log
  const ev = events.filter(inMonth(y, m));
  const exact = ev.filter((e) => e.final && !e.edited && !e.flagged).length;
  const flagged = ev.filter((e) => e.flagged).length;
  const fixed = ev.filter((e) => e.edited || !e.final).length;
  const fixMap = new Map();
  for (const e of ev) {
    if (!e.final || !e.guess || e.guess.itemId === e.final.itemId) continue;
    const words = e.words || e.raw;
    const k = `${words}→${e.final.itemId}`;
    const f = fixMap.get(k) || { words, itemId: e.final.itemId, n: 0 };
    f.n += 1;
    fixMap.set(k, f);
  }
  const topFixes = [...fixMap.values()].sort((a, b) => b.n - a.n).slice(0, 5);

  // pilot numbers: how fast is a bill, and which input does he actually use?
  const durations = cur.map((c) => c.durationMs).filter((d) => Number.isFinite(d) && d > 0).sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor((durations.length - 1) / 2)] : null;
  const inputs = { voice: 0, text: 0, tap: 0 };
  for (const c of cur) for (const k of Object.keys(inputs)) inputs[k] += c.sources?.[k] || 0;
  const inputTotal = inputs.voice + inputs.text + inputs.tap;

  return {
    y, m, days, cur, total, prevTotal, count: cur.length, prevCount: prev.length, partial,
    avg: cur.length ? total / cur.length : 0, flourKg, daily, hours, pay,
    items: [...items.values()].sort((a, b) => b.amount - a.amount),
    voice: { n: ev.length, exact, flagged, fixed, topFixes },
    speed: { median, n: durations.length },
    inputs: { ...inputs, total: inputTotal },
    catalog,
  };
}

// ------------------------------------------------------------ rendering

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function delta(cur, prev, partial) {
  if (!prev) return '';
  const d = Math.round(((cur - prev) / prev) * 100);
  const up = d >= 0;
  return `<span class="delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(d)}% <span>${esc(t(partial ? 'vs_same_days' : 'vs_last_month'))}</span></span>`;
}

const name = (it) => (getLang() === 'en' ? it.en || it.gu : it.gu || it.en);

export function reportHTML(r) {
  if (!r.count) {
    return `<div class="empty card">${icon('chart', 32)}<h3>${esc(t('no_sales_month'))}</h3><p>${esc(t('no_sales_body'))}</p></div>`;
  }
  const best = r.daily.reduce((a, b) => (b.total > a.total ? b : a), r.daily[0]);
  const payRows = [['cash', 'pay_cash'], ['upi', 'pay_upi'], ['credit', 'pay_credit']]
    .map(([k, lbl]) => ({ k, lbl, ...r.pay[k] }))
    .sort((a, b) => b.amount - a.amount);
  const maxItem = r.items[0]?.amount || 1;
  const maxPay = Math.max(...payRows.map((p) => p.amount), 1);

  return `
  <div class="kpis">
    <div class="kpi kpi-hero"><span class="kpi-label">${esc(t('kpi_sales'))}</span><span class="kpi-value">${money(r.total)}</span>${delta(r.total, r.prevTotal, r.partial)}</div>
    <div class="kpi"><span class="kpi-label">${esc(t('kpi_challans'))}</span><span class="kpi-value">${r.count.toLocaleString('en-IN')}</span>${delta(r.count, r.prevCount, r.partial)}</div>
    <div class="kpi"><span class="kpi-label">${esc(t('kpi_flour'))}</span><span class="kpi-value">${esc(kgText(r.flourKg))}</span></div>
    <div class="kpi"><span class="kpi-label">${esc(t('kpi_avg'))}</span><span class="kpi-value">${money(r.avg)}</span></div>
  </div>

  <section class="card chart-card">
    <div class="card-head">
      <div><h3>${esc(t('daily_sales'))}</h3><p class="muted">${esc(t('best_day'))}: <b>${best.day} ${esc(monthText(r.y, r.m).split(' ')[0])}</b> · ${money(best.total)}</p></div>
      <div class="seg seg-sm" role="tablist">
        <button class="seg-btn is-on" data-action="daily-view" data-v="chart" role="tab" aria-selected="true">${esc(t('show_chart'))}</button>
        <button class="seg-btn" data-action="daily-view" data-v="table" role="tab" aria-selected="false">${esc(t('show_table'))}</button>
      </div>
    </div>
    <div class="daily-chart" data-best="${best.day}"></div>
    <div class="daily-table" hidden>
      <table class="tbl"><thead><tr><th>${esc(t('day'))}</th><th class="num">${esc(t('kpi_challans'))}</th><th class="num">${esc(t('kpi_sales'))}</th></tr></thead>
      <tbody>${r.daily.filter((d) => d.count).map((d) => `<tr><td>${d.day}</td><td class="num">${d.count}</td><td class="num">${money(d.total)}</td></tr>`).join('')}</tbody></table>
    </div>
  </section>

  <div class="report-grid">
    <section class="card">
      <div class="card-head"><h3>${esc(t('by_item'))}</h3></div>
      <table class="tbl tbl-items">
        <thead><tr><th>${esc(t('item'))}</th><th class="num">${esc(t('qty'))}</th><th class="num">${esc(t('amount'))}</th><th class="share-col">${esc(t('share_pct'))}</th></tr></thead>
        <tbody>${r.items.map((it) => `
          <tr>
            <td><span class="item-cell"><span class="dot" style="--h:${Number(it.hue) || 0}"></span>${esc(name(it))}</span></td>
            <td class="num">${esc(it.unit === 'pc' ? qtyText(it.qty, 'pc') : kgText(it.qty))}</td>
            <td class="num">${money(it.amount)}</td>
            <td class="share-col"><span class="bar-track"><span class="bar-fill" style="width:${(it.amount / maxItem) * 100}%"></span></span><span class="share-num">${pct(it.amount, r.total)}%</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </section>

    <div class="stack">
      <section class="card">
        <div class="card-head"><h3>${esc(t('by_payment'))}</h3></div>
        <div class="hbars">${payRows.map((p) => `
          <div class="hbar">
            <div class="hbar-top"><span><span class="badge badge-${p.k}">${esc(t(p.lbl))}</span> <span class="muted">${p.count}</span></span><b>${money(p.amount)}</b></div>
            <span class="bar-track"><span class="bar-fill" style="width:${(p.amount / maxPay) * 100}%"></span></span>
          </div>`).join('')}
        </div>
      </section>

      <section class="card">
        <div class="card-head"><h3>${esc(t('busy_hours'))}</h3></div>
        ${hoursHTML(r.hours)}
      </section>
    </div>
  </div>

  ${voiceHTML(r)}`;
}

function hoursHTML(hours) {
  const from = 7, to = 21;
  const slice = hours.slice(from, to + 1);
  const max = Math.max(...slice, 1);
  const peak = slice.indexOf(Math.max(...slice)) + from;
  const label = (h) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;
  return `<div class="hours" role="img" aria-label="${esc(t('busy_hours'))}: ${label(peak)}">
    ${slice.map((v, i) => `<div class="hour ${i + from === peak ? 'is-peak' : ''}" title="${label(i + from)} · ${v}">
      <span class="hour-bar" style="height:${Math.max((v / max) * 100, v ? 4 : 0)}%"></span>
      <span class="hour-lbl">${(i + from) % 3 === 0 || i + from === peak ? label(i + from) : ''}</span></div>`).join('')}
  </div>`;
}

function pilotHTML(r) {
  const { speed, inputs } = r;
  if (!speed.n && !inputs.total) return '';
  const parts = [['voice', 'src_voice'], ['text', 'src_text'], ['tap', 'src_tap']];
  return `<div class="pilot-row">
    ${speed.n ? `<div class="voice-mini"><b>${esc(t('seconds', { n: Math.round(speed.median / 1000) }))}</b><span>${esc(t('time_per_bill'))}</span></div>` : ''}
    ${inputs.total ? `<div class="input-split"><span class="muted small">${esc(t('input_split'))}</span>
      <div class="split-bar" role="img" aria-label="${parts.map(([k, l]) => `${t(l)} ${pct(inputs[k], inputs.total)}%`).join(', ')}">
        ${parts.map(([k]) => (inputs[k] ? `<span class="seg-${k}" style="flex:${inputs[k]}"></span>` : '')).join('')}
      </div>
      <div class="split-legend">${parts.map(([k, l]) => `<span><i class="sw sw-${k}"></i>${esc(t(l))} <b>${pct(inputs[k], inputs.total)}%</b></span>`).join('')}</div>
    </div>` : ''}
  </div>`;
}

function voiceHTML(r) {
  const v = r.voice;
  const body = !v.n
    ? `${pilotHTML(r)}<p class="muted">${esc(t('no_voice_data'))}</p>`
    : `${pilotHTML(r)}<div class="voice-stats">
        <div class="voice-hero"><span class="kpi-value">${pct(v.exact, v.n)}%</span><span class="kpi-label">${esc(t('voice_exact'))}</span></div>
        <div class="voice-mini"><b>${pct(v.flagged, v.n)}%</b><span>${esc(t('voice_flagged'))}</span></div>
        <div class="voice-mini"><b>${pct(v.fixed, v.n)}%</b><span>${esc(t('voice_fixed'))}</span></div>
      </div>
      <p class="muted small">${esc(t('voice_lines', { n: v.n }))}</p>
      ${v.topFixes.length ? `<h4>${esc(t('top_fixes'))}</h4><ul class="fixes">${v.topFixes.map((f) => {
        const it = r.catalog.find((c) => c.id === f.itemId);
        return `<li><span class="heard">“${esc(f.words)}”</span>${icon('right', 14)}<b>${esc(it ? name(it) : f.itemId)}</b><span class="muted">×${f.n}</span></li>`;
      }).join('')}</ul>` : ''}`;
  return `<section class="card voice-card-report">
    <div class="card-head"><h3>${icon('mic', 18)} ${esc(t('voice_quality'))}</h3>
      <button class="btn btn-ghost btn-sm" data-action="export-log">${icon('download', 16)} ${esc(t('export_log'))}</button>
    </div>${body}</section>`;
}

/** Daily sales bars. Sized to the real container width so text never shrinks. */
export function mountDailyChart(el, r) {
  const draw = () => {
    const W = Math.max(el.clientWidth, 280);
    const H = 220;
    const pad = { l: 46, r: 6, t: 22, b: 26 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const max = Math.max(...r.daily.map((d) => d.total), 1);
    const step = niceStep(max / 3);
    const top = Math.ceil(max / step) * step;
    const col = pw / r.days;
    const bw = Math.max(col - 2, 2);
    const best = Number(el.dataset.best);
    const now = new Date();
    const isCurMonth = now.getFullYear() === r.y && now.getMonth() === r.m;
    const yv = (v) => pad.t + ph - (v / top) * ph;

    let grid = '';
    for (let v = 0; v <= top; v += step) {
      grid += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${yv(v)}" y2="${yv(v)}" class="grid"/>`;
      grid += `<text x="${pad.l - 8}" y="${yv(v) + 4}" class="tick" text-anchor="end">${moneyShort(v)}</text>`;
    }
    let bars = '';
    let hits = '';
    let labels = '';
    r.daily.forEach((d, i) => {
      const x = pad.l + i * col + 1;
      if (d.total > 0) {
        const h = Math.max((d.total / top) * ph, 2);
        const y = pad.t + ph - h;
        const rr = Math.min(4, bw / 2, h);
        bars += `<path class="bar ${d.day === best ? 'is-best' : ''}" d="M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + bw - rr}Q${x + bw},${y} ${x + bw},${y + rr}V${y + h}Z"/>`;
        if (d.day === best) labels += `<text x="${x + bw / 2}" y="${y - 6}" class="direct" text-anchor="middle">${moneyShort(d.total)}</text>`;
      }
      const isToday = isCurMonth && d.day === now.getDate();
      const nearToday = isCurMonth && !isToday && Math.abs(d.day - now.getDate()) <= 2;
      const showTick = isToday || ((d.day === 1 || d.day % 5 === 0) && !nearToday);
      if (showTick) labels += `<text x="${x + bw / 2}" y="${H - 8}" class="tick ${isCurMonth && d.day === now.getDate() ? 'is-today' : ''}" text-anchor="middle">${d.day}</text>`;
      hits += `<rect class="hit" x="${pad.l + i * col}" y="${pad.t}" width="${col}" height="${ph}" data-i="${i}" tabindex="${d.count ? 0 : -1}" aria-label="${d.day}: ${money(d.total)}, ${d.count}"/>`;
    });

    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('daily_sales'))}">
      ${grid}<line x1="${pad.l}" x2="${W - pad.r}" y1="${pad.t + ph}" y2="${pad.t + ph}" class="axis"/>${bars}${labels}${hits}</svg>
      <div class="tip" hidden></div>`;

    const tip = el.querySelector('.tip');
    const show = (target) => {
      const i = Number(target.dataset.i);
      const d = r.daily[i];
      if (!d.count) { tip.hidden = true; return; }
      el.querySelectorAll('.bar').forEach((b) => b.classList.remove('is-hover'));
      tip.innerHTML = `<b>${d.day} ${esc(monthText(r.y, r.m).split(' ')[0])}</b><span>${money(d.total)}</span><small>${esc(t('challans_n', { n: d.count }))}</small>`;
      tip.hidden = false;
      const x = pad.l + i * col + col / 2;
      const tw = tip.offsetWidth;
      tip.style.left = `${Math.min(Math.max(x - tw / 2, 0), W - tw)}px`;
      tip.style.top = `${Math.max(yv(d.total) - tip.offsetHeight - 10, 0)}px`;
    };
    el.querySelectorAll('.hit').forEach((h) => {
      h.addEventListener('pointerenter', () => show(h));
      h.addEventListener('focus', () => show(h));
      h.addEventListener('click', () => show(h));
    });
    el.querySelector('svg').addEventListener('pointerleave', () => { tip.hidden = true; });
  };
  draw();
  const ro = new ResizeObserver(() => { if (el.isConnected) draw(); else ro.disconnect(); });
  ro.observe(el);
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function monthCSV(r) {
  const head = ['challan_no', 'date', 'time', 'item_gu', 'item_en', 'qty', 'unit', 'rate', 'amount', 'payment', 'customer'];
  const rows = [head];
  for (const c of [...r.cur].sort((a, b) => a.ts - b.ts)) {
    const d = new Date(c.ts);
    for (const l of c.lines) {
      rows.push([c.no, dateKey(d), d.toTimeString().slice(0, 5), l.gu, l.en, l.qty, l.unit, l.price, l.amount, c.payment, c.customer || '']);
    }
  }
  return '﻿' + rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
}
