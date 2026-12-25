// The Plan tab holds two pages: what must be paid, and what is kept.
import { h } from './dom.js';

const PAGES = [['commitments', 'Commitments'], ['savings', 'Savings']];

export const planHeader = (current, go) => [h('h1', null, 'Plan'),
  h('div', { class: 'switch', role: 'group', 'aria-label': 'Plan section' }, PAGES.map(([k, name]) => h('button', { 'aria-pressed': String(k === current), onclick: () => go(k) }, name)))];
