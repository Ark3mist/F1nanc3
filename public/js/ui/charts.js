import { h, table, num, td } from './dom.js';
import { formatMoney, formatNumber } from '../core/money.js';
import { monthLabel } from '../core/dates.js';

let tip;
function hover(el, lines) {
  const show = (e) => {
    if (!tip?.isConnected) document.body.append(tip = h('div', { class: 'tip', role: 'presentation' }));
    tip.replaceChildren(...lines.map((l, i) => h('div', { class: i ? '' : 'strong' }, l)));
    tip.style.display = 'block';
    const r = e.type === 'focus' ? el.getBoundingClientRect() : null;
    const x = r ? r.left + r.width / 2 : e.clientX;
    const y = r ? r.top : e.clientY;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x + 12))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 12)}px`;
  };
  const hide = () => { if (tip) tip.style.display = 'none'; };
  for (const t of ['pointermove', 'focus']) el.addEventListener(t, show);
  for (const t of ['pointerleave', 'blur']) el.addEventListener(t, hide);
  return el;
}

const polar = (cx, cy, r, turn) => [cx - r * Math.cos(Math.PI * turn), cy - r * Math.sin(Math.PI * turn)].map((n) => +n.toFixed(2));

/** Half-ring segment between two positions, 0 = left end and 1 = right end. */
function segment(cx, cy, outer, inner, from, to) {
  const [x1, y1] = polar(cx, cy, outer, from);
  const [x2, y2] = polar(cx, cy, outer, to);
  const [x3, y3] = polar(cx, cy, inner, to);
  const [x4, y4] = polar(cx, cy, inner, from);
  return `M${x1},${y1}A${outer},${outer} 0 0 1 ${x2},${y2}L${x3},${y3}A${inner},${inner} 0 0 0 ${x4},${y4}Z`;
}

/** Share of spending by group. Small shares are named in the list, not on the arc. */
export function spendingArc(groups, currency, onpick) {
  const total = groups.reduce((a, g) => a + g.value, 0);
  const [cx, cy, R] = [180, 136, 112];
  let at = 0;
  let lastLabel = null;
  return h('svg', { viewBox: '0 0 360 140', class: 'arc', role: 'group', 'aria-label': 'Share of spending by category' }, groups.map((g) => {
    const share = g.value / total;
    const [from, to] = [at, at + share];
    at = to;
    const mid = (from + to) / 2;
    const [lx, ly] = polar(cx, cy, R + 12, mid);
    const clear = !lastLabel || Math.hypot((lx - lastLabel[0]) / 2.6, ly - lastLabel[1]) > 13;
    const named = share >= 0.06 && clear;
    if (named) lastLabel = [lx, ly];
    const pick = () => onpick(g.name);
    return hover(h('g', { class: 'seg', role: 'button', tabindex: '0', 'aria-label': `${g.name}, ${formatMoney(g.value, currency)}, ${(share * 100).toFixed(1)}%`,
      onclick: pick, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } } },
    h('path', { d: segment(cx, cy, R, 75, from, to), style: { fill: g.color } }),
    h('path', { d: segment(cx, cy, 68, 60, from, to), style: { fill: g.color } }),
    named && h('text', { x: lx, y: ly, 'text-anchor': mid < 0.42 ? 'end' : mid > 0.58 ? 'start' : 'middle' }, g.short)),
    [g.name, `${formatMoney(g.value, currency)} (${(share * 100).toFixed(1)}%)`]);
  }));
}

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 5, 8, 10].map((k) => k * p).find((k) => k >= v);
}
const compact = (c, axisMax) => (c && axisMax >= 1_000_000 ? `${+(c / 100000).toFixed(1)}K` : formatNumber(c, { decimals: 0 }));

function column(x, y, w, hgt, cls) {
  const r = Math.min(4, hgt, w / 2);
  return h('path', { class: cls, d: `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z` });
}

export function cashflowChart(trend, currency) {
  const [W, H, L, B, T] = [340, 200, 42, 24, 10];
  const peak = Math.max(...trend.flatMap((t) => [t.income, t.expense]));
  if (peak <= 0) return h('p', { class: 'muted' }, 'No cashflow yet.');
  const max = niceMax(peak);
  const y = (v) => T + (H - T - B) * (1 - Math.max(0, v) / max);
  const band = (W - L) / trend.length;
  const bw = Math.min(24, band * 0.3);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Income and expenses by month. Full figures are in the table below.' },
    [0, 0.25, 0.5, 0.75, 1].map((f) => h('g', null,
      h('line', { x1: L, x2: W, y1: y(max * f), y2: y(max * f), class: f ? 'grid' : 'axis' }),
      h('text', { x: L - 6, y: y(max * f) + 4, 'text-anchor': 'end' }, compact(max * f, max)))),
    trend.map((t, i) => {
      const cx = L + band * (i + 0.5);
      return hover(h('g', { tabindex: '0', class: 'band' },
        h('rect', { x: cx - band / 2, y: T, width: band, height: H - T, class: 'hit' }),
        t.income > 0 && column(cx - bw - 1, y(t.income), bw, y(0) - y(t.income), 's1'),
        t.expense > 0 && column(cx + 1, y(t.expense), bw, y(0) - y(t.expense), 's2'),
        h('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, monthLabel(t.month))),
      [monthLabel(t.month, true), `Income ${formatMoney(t.income, currency)}`, `Expenses ${formatMoney(t.expense, currency)}`, `Net ${formatMoney(t.net, currency)}`]);
    }));
  return h('div', null,
    h('div', { class: 'legend' }, h('span', null, h('i', { class: 'k1' }), 'Income'), h('span', null, h('i', { class: 'k2' }), 'Expenses')),
    svg,
    h('details', null, h('summary', null, 'Show as table'),
      table(['Month', { label: 'Income', num: 1 }, { label: 'Expenses', num: 1 }, { label: 'Net', num: 1 }],
        trend.map((t) => h('tr', null, td(monthLabel(t.month, true)), num(formatNumber(t.income)), num(formatNumber(t.expense)), num(formatNumber(t.net)))))));
}

/** One value a month, above or below zero. The sign is shown by position, colour and label. */
export function savingsChart(months, currency) {
  const [W, H, B, T] = [340, 180, 22, 16];
  const top = Math.max(0, ...months.map((m) => m.net));
  const low = Math.min(0, ...months.map((m) => m.net));
  const span = top - low || 1;
  const y = (v) => T + ((top - v) / span) * (H - T - B - (low < 0 ? 12 : 0));
  const band = W / months.length;
  const bw = Math.min(24, band * 0.5);
  return h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Money left over each month. Full figures are in the table below.' },
    months.map((m, i) => {
      const cx = band * (i + 0.5);
      const up = m.net >= 0;
      const hgt = Math.max(1, Math.abs(y(m.net) - y(0)));
      return hover(h('g', { class: 'band', tabindex: '0' }, h('rect', { x: cx - band / 2, y: 0, width: band, height: H, class: 'hit' }),
        up ? column(cx - bw / 2, y(m.net), bw, hgt, 's1') : h('rect', { x: cx - bw / 2, y: y(0), width: bw, height: hgt, rx: 2, class: 'neg' }),
        months.length <= 6 && h('text', { x: cx, y: up ? y(m.net) - 4 : y(m.net) + 12, 'text-anchor': 'middle' }, `${up ? '' : '\u2212'}${formatNumber(Math.abs(m.net), { decimals: 0 })}`),
        (months.length <= 8 || i % 2 === 0) && h('text', { x: cx, y: H - 5, 'text-anchor': 'middle' }, monthLabel(m.month))),
      [monthLabel(m.month, true), `${up ? 'Left over' : 'Shortfall'} ${formatMoney(Math.abs(m.net), currency)}`]);
    }), h('line', { x1: 0, x2: W, y1: y(0), y2: y(0), class: 'axis' }));
}
