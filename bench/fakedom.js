// Just enough DOM for a tab's init() to build its controls under node, so the bench can run the
// real tab code (init -> compute -> readouts) instead of re-implementing it. Not a browser: no
// layout, no canvas. Drawing is exercised with a recording Plot (see recordingPlot below), and
// everything visual stays the smoke test's job.

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.textContent = '';
    this.className = '';
    this.hidden = false;
    this.value = '';
    this.checked = false;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { if (on ?? !cls.has(c)) cls.add(c); else cls.delete(c); },
    };
  }
  append(...kids) { for (const k of kids) this.children.push(typeof k === 'string' ? Object.assign(new FakeElement('#text'), { textContent: k }) : k); }
  appendChild(k) { this.append(k); return k; }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this }); }
  /** Every descendant, depth first. */
  *walk() { for (const c of this.children) { yield c; if (c.walk) yield* c.walk(); } }
  all(tag) { return [...this.walk()].filter((e) => e.tagName === tag.toUpperCase()); }
  get text() { return [this.textContent, ...this.children.map((c) => c.text ?? '')].join(' '); }
}

export function installFakeDom() {
  if (globalThis.document) return;
  globalThis.document = { createElement: (t) => new FakeElement(t) };
  globalThis.window = { devicePixelRatio: 1 };
}

/** A shell with only what a tab's init() touches; reload() is recorded rather than performed. */
export function fakeShell() {
  return { controlsEl: new FakeElement('div'), reloads: 0, model: 'f', update() {}, reload() { this.reloads++; } };
}

/** Run a tab the way the shell does, from a state object of URL strings. */
export function runTab(tab, state = {}, { model = 'f' } = {}) {
  const shell = fakeShell();
  const st = Object.assign(Object.create(null), state);
  if (tab.models) tab.model = st[`${tab.prefix}_mdl`] ?? model;
  tab.init(shell, st);
  tab.compute();
  return { tab, shell, readouts: tab.readouts() };
}

/** A stand-in for Plot that records every mark and its colour, for checks on what a card draws. */
export function recordingPlot() {
  const calls = [];
  const P = { calls, px: { l: 0, r: 600, t: 0, b: 300 } };
  for (const m of ['begin', 'end', 'line', 'stems', 'points', 'vline', 'hline', 'band', 'rect', 'area', 'segment', 'text', 'heatmap', 'legend']) {
    P[m] = (...args) => { calls.push({ m, args }); return P; };
  }
  return P;
}
