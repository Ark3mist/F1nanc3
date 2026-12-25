// Reserved route. To add a module, replace render() and its entry in app.js.
import { h } from './dom.js';
import { icon } from './icons.js';

export const render = () => h('section', { class: 'card empty' }, icon('future', 'dashed'),
  h('h1', null, 'Reserved Module'), h('p', { class: 'muted' }, 'Coming soon. This slot is reserved for upcoming modules. Nothing here reads or stores your data.'));
