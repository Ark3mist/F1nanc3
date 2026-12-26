// Statement text is untrusted. It reaches the page only as text nodes or
// values: there is no innerHTML anywhere in this app.

export function h(tag, props, ...kids) {
  const svg = ['svg', 'g', 'path', 'line', 'text', 'rect', 'title'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (['value', 'checked', 'disabled', 'selected', 'indeterminate'].includes(k) && !svg) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

export const select = (options, value, onchange, props = {}) => {
  const el = h('select', { ...props, onchange: (e) => onchange?.(e.target.value) },
    options.map((o) => {
      const [v, label] = Array.isArray(o) ? o : [o, o];
      return h('option', { value: String(v) }, label);
    }));
  el.value = String(value);
  return el;
};

export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', null, label), control, hint && h('small', null, hint));

export const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', null, title), ...kids);

export function table(heads, rows, cls = '') {
  return h('div', { class: 'table-wrap', tabindex: '0' }, h('table', { class: cls },
    h('thead', null, h('tr', null, heads.map((x) => h('th', { class: x.num ? 'num' : null, scope: 'col' }, x.label ?? x)))),
    h('tbody', null, rows)));
}
export const num = (...kids) => h('td', { class: 'num' }, ...kids);
export const td = (...kids) => h('td', null, ...kids);

let toastTimer;
export function toast(message, kind = 'info') {
  let el = document.getElementById('toast');
  if (!el) document.body.append(el = h('div', { id: 'toast', role: 'status' }));
  el.textContent = message;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, kind === 'error' ? 8000 : 4000);
}

/**
 * Modal form. onSubmit(formData) may throw to show an error and stay open.
 * Resolves with its return value, or null when cancelled.
 */
export function dialog({ title, body, submit = 'OK', cancel = 'Cancel', danger = false, onSubmit = () => true }) {
  return new Promise((resolve) => {
    const error = h('p', { class: 'error', role: 'alert' });
    const ok = h('button', { type: 'submit', class: danger ? 'danger' : 'primary' }, submit);
    let result = null;
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        error.textContent = '';
        ok.disabled = true;
        try {
          result = await onSubmit(new FormData(form));
          dlg.close();
        } catch (err) { error.textContent = err.message; } finally { ok.disabled = false; }
      },
    }, h('h2', null, title), body, error,
    h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => dlg.close() }, cancel), ok));
    const dlg = h('dialog', { onclose: () => { dlg.remove(); resolve(result); } }, form);
    document.body.append(dlg);
    dlg.showModal();
  });
}

export const confirmDialog = (title, message, submit, danger = true) => dialog({ title, body: h('p', null, message), submit, danger });

/** Run an async handler and surface any failure instead of losing it. */
export const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { toast(e.message || String(e), 'error'); return undefined; }
};
