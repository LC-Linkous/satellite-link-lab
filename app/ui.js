// Control builders. Every input gets an accessible name (its visible label, or aria-label).

export const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'style') e.style.cssText = v; // not the attribute, which the page's security policy blocks
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) e.append(c);
  return e;
};

let uid = 0;

/** Labelled slider with a live value readout. fmt(value) -> string. */
export function slider(label, value, { min, max, step, fmt = String, onInput, hint } = {}) {
  const id = `ctl-${++uid}`;
  const out = el('output', { class: 'ctl-value', for: id, text: fmt(value) });
  const input = el('input', { id, type: 'range', min, max, step, value });
  input.addEventListener('input', () => { const v = parseFloat(input.value); out.textContent = fmt(v); onInput?.(v); });
  const wrap = el('div', { class: 'ctl' },
    el('div', { class: 'ctl-head' }, el('label', { for: id, text: label }), out),
    input,
    hint ? el('p', { class: 'hint', text: hint }) : null);
  wrap.input = input;
  wrap.set = (v) => { input.value = v; out.textContent = fmt(+v); };
  wrap.setDisabled = (d) => { input.disabled = d; wrap.classList.toggle('disabled', d); };
  return wrap;
}

/** Labelled <select>. options: [[value, text]]. */
export function select(label, options, value, onChange) {
  const id = `ctl-${++uid}`;
  const s = el('select', { id });
  for (const [v, t] of options) s.append(el('option', { value: v, text: t }));
  s.value = value;
  s.addEventListener('change', () => onChange?.(s.value));
  const wrap = el('div', { class: 'ctl' }, el('label', { for: id, text: label }), s);
  wrap.input = s;
  return wrap;
}

/** Labelled <select> with option groups. groups: [[groupLabel, [[value, text], ...]], ...]. */
export function selectGrouped(label, groups, value, onChange) {
  const id = `ctl-${++uid}`;
  const s = el('select', { id });
  for (const [g, opts] of groups) {
    const og = el('optgroup', { label: g });
    for (const [v, t] of opts) og.append(el('option', { value: v, text: t }));
    s.append(og);
  }
  s.value = value;
  s.addEventListener('change', () => onChange?.(s.value));
  const wrap = el('div', { class: 'ctl' }, el('label', { for: id, text: label }), s);
  wrap.input = s;
  return wrap;
}

/** A row of toggle buttons, one selected. options: [[value, text]]. */
export function segmented(label, options, value, onChange, { cols } = {}) {
  const group = el('div', { class: 'seg', role: 'group', 'aria-label': label });
  if (cols) group.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  const buttons = options.map(([v, t]) => {
    const b = el('button', { type: 'button', class: 'seg-btn', 'data-value': v, 'aria-pressed': String(v === value), text: t });
    b.addEventListener('click', () => { set(v); onChange?.(v); });
    group.append(b);
    return b;
  });
  const set = (v) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
  const wrap = el('div', { class: 'ctl' }, el('span', { class: 'ctl-label', text: label }), group);
  wrap.set = set;
  return wrap;
}

export function checkbox(label, checked, onChange) {
  const input = el('input', { type: 'checkbox' });
  input.checked = checked;
  input.addEventListener('change', () => onChange?.(input.checked));
  const wrap = el('label', { class: 'check' }, input, el('span', { text: label }));
  wrap.input = input;
  return wrap;
}

export function textInput(label, value, { maxlength, onInput, placeholder } = {}) {
  const id = `ctl-${++uid}`;
  const input = el('input', { id, type: 'text', value, maxlength, placeholder, autocomplete: 'off', spellcheck: 'false' });
  input.addEventListener('input', () => onInput?.(input.value));
  const wrap = el('div', { class: 'ctl' }, el('label', { for: id, text: label }), input);
  wrap.input = input;
  return wrap;
}

export function button(text, onClick, cls = 'btn') {
  return el('button', { type: 'button', class: cls, text, onclick: onClick });
}

export const fmtKHz = (v) => `${+(+v).toFixed(2)} kHz`;

/** toFixed without a negative zero: −0.0004 to 3 places reads "0.000", not "-0.000". */
export function fixed(v, digits = 0) {
  return (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits);
}
