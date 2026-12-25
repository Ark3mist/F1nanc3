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

/** Magnitude across named categories: one hue, value at the bar tip. */
export function categoryBars(byCategory, currency, onpick) {
  const items = Object.entries(byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!items.length) return h('p', { class: 'muted' }, 'No spending recorded for this month.');
  const total = items.reduce((a, [, v]) => a + v, 0);
  const max = items[0][1];
  return h('div', { class: 'bars' }, items.map(([name, v]) => hover(h('button', { class: 'bar-row', type: 'button', onclick: () => onpick(name) },
    h('span', { class: 'bar-name' }, name),
    h('span', { class: 'bar-track' },
      h('span', { class: 'bar-fill', style: { width: `${(v / max) * 72}%` } }),
      h('span', { class: 'bar-value' }, formatNumber(v)))),
  [name, `${formatMoney(v, currency)} (${((v / total) * 100).toFixed(1)}% of spending)`, 'Select to see transactions'])));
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
  // Narrower drawing on phones, so the 12px labels are not scaled down.
  const [W, H, L, B, T] = [innerWidth < 640 ? 330 : 520, 220, 42, 24, 10];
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
