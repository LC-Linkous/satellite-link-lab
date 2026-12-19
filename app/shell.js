// The shell: tab bar, the control panel on the left, the plot cards in the middle, and the
// readouts / explore / export panel on the right. Tabs plug in through the contract
// described in docs/architecture.md; the shell owns redraws, URL state and exports.

import { Plot } from './plot.js';
import { el, segmented } from './ui.js';
import { readState, writeState, copyToClipboard, download, getStr } from './state.js';
import { cleanState } from './sanitize.js';
import { stop as stopAudio, play } from './audio.js';
import { Clock, MAX_OFFSET } from './clock.js';
import { Mission } from './mission.js';
import { renderAbout } from './about.js';
import { SEMESTER, REPO } from './version.js';
import { initTheme } from './theme.js';
import { listenForKeys, listenForFiles } from './input.js';

export { REPO };

/** New-issue URL for the bug form with the share link and build prefilled (GitHub issue-form query params). */
export function reportUrl(shareLink, template = 'bug_report.yml') {
  const q = new URLSearchParams({ template, share_link: shareLink, build: SEMESTER });
  return `${REPO}/issues/new?${q.toString()}`;
}

export class Shell {
  constructor(tabs) {
    this.tabs = tabs;
    // Everything from the URL goes through the sanitizer first (app/sanitize.js).
    this.state = cleanState(readState(), tabs.map((t) => t.prefix));
    this.tabsEl = document.getElementById('tabs');
    this.controlsEl = document.getElementById('controls');
    this.stageEl = document.getElementById('stage');
    this.readoutsEl = document.getElementById('readouts');
    this.listenEl = document.getElementById('listen');
    this.exploreEl = document.getElementById('explore');
    this.statusEl = document.getElementById('status');
    this.plots = new Map();
    this.kept = new Map(); // how each tab was left, for when you come back to it
    this.openClock(); // the clock, satellite and station are shared: switching tabs keeps them
    this.pending = false;

    // tabs in topic groups, each with a small label (as in intro-emf-lab)
    const groups = new Map();
    for (const t of [...tabs, { id: 'about', title: 'About', group: 'Help' }]) {
      const g = t.group ?? 'Other';
      if (!groups.has(g)) {
        const row = el('div', { class: 'tab-row' });
        const box = el('div', { class: 'tab-group', 'data-group': g, role: 'group', 'aria-label': g }, el('span', { class: 'tab-group-label', text: g }), row);
        this.tabsEl.append(box);
        groups.set(g, row);
      }
      const b = el('button', { type: 'button', class: 'tab', 'data-id': t.id, text: t.short ?? t.title, title: t.title });
      b.addEventListener('click', () => this.go(t.id));
      groups.get(g).append(b);
    }
    this.tabButtons = [...this.tabsEl.querySelectorAll('.tab')];
    document.getElementById('share-btn').addEventListener('click', () => this.share());
    document.getElementById('reset-btn').addEventListener('click', () => this.reset());
    // "Report" opens the bug form with this view's share link and the build tag filled in
    const report = document.getElementById('report-btn');
    const fillReport = () => { report.href = reportUrl(this.tab ? this.syncUrl() : location.href); };
    report.addEventListener('pointerdown', fillReport);
    report.addEventListener('focus', fillReport);
    const sheet = document.getElementById('controls-btn');
    sheet.addEventListener('click', () => this.openControls(sheet.getAttribute('aria-expanded') !== 'true'));
    listenForKeys(this);
    listenForFiles(this);
    document.getElementById('export-csv').addEventListener('click', () => this.exportCsv());
    document.getElementById('export-png').addEventListener('click', () => this.exportPng());
    document.getElementById('foot-version').textContent = SEMESTER;
    initTheme(document.getElementById('theme-btn'), () => this.redraw());
    new ResizeObserver(() => this.redraw()).observe(this.stageEl);

    const first = this.state.tab && [...tabs.map((t) => t.id), 'about'].includes(this.state.tab) ? this.state.tab : tabs[0].id;
    this.select(first);
  }

  openClock() {
    this.clock?.pause();
    this.clock = new Clock(this.state);
    this.mission = new Mission(this.state, this.clock);
    this.clock.mount(document.getElementById('clock'), {
      onTick: () => this.tick(),
      onSeek: () => this.update(),
      onRestart: () => { this.mission.restart(); this.reload(); },
      onNext: () => this.nextPass(),
    });
  }

  /** Move the clock to the next rise. A tab with a pass list of its own (Pass, Link) goes by that. */
  nextPass() {
    if (!this.tab) return;
    const list = Array.isArray(this.tab.passes) ? this.tab.passes : this.mission.passes(), { start, ms } = this.clock, name = this.mission.info.name;
    const p = list.find((x) => !x.openStart && x.rise > ms + 1000);
    if (p && p.rise - start <= MAX_OFFSET * 1000) this.clock.seek(p.rise);
    else if (list.some((x) => x.openStart && x.openEnd)) this.flash(`${name} never sets here`);
    else this.flash(p ? 'That is past the end of the clock. Press Now to start it again' : `${name} does not rise here in the next three days`);
  }

  /** On a phone the controls are a sheet over the bottom of the page, so a plot can be watched meanwhile. */
  openControls(on) {
    document.body.classList.toggle('controls-open', on);
    const b = document.getElementById('controls-btn');
    b.setAttribute('aria-expanded', String(on));
    b.textContent = on ? 'Close controls' : 'Controls';
  }

  /** Time moved on by itself: redraw, but leave the URL alone and the readouts readable. */
  tick() {
    if (!this.tab) return;
    this.tab.compute();
    this.redraw();
    const now = performance.now();
    if (now - (this.lastReadout ?? 0) > 200) { this.lastReadout = now; this.renderReadouts(); }
  }

  /** Change tab, as a person does: the one you leave is kept as it is, and found that way again. */
  go(id) {
    if (this.tab ? this.tab.id === id : document.body.classList.contains('about-mode') && id === 'about') return;
    if (this.tab) this.kept.set(this.tab.id, { sat: this.mission.id, state: this.tabState() });
    const was = this.kept.get(id), state = { ...was?.state }, now = this.mission.id;
    // some settings came with the satellite (its power, its usual antenna): another one brings its own
    if (was && was.sat !== now && now !== 'own') for (const k of this.tabs.find((t) => t.id === id)?.satKeys ?? []) delete state[k];
    this.state = state;
    this.openControls(false);
    this.select(id);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    this.stageEl.scrollTop = 0;
  }

  /** Build tab `id` from this.state. */
  select(id) {
    stopAudio();
    this.tab?.destroy?.();
    for (const b of this.tabButtons) { if (b.dataset.id === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    document.body.classList.toggle('about-mode', id === 'about');
    this.controlsEl.replaceChildren();
    this.stageEl.replaceChildren();
    this.plots.clear();
    if (id === 'about') {
      this.clock.pause();
      this.tab = null;
      this.stageEl.append(renderAbout(this.tabs, (tid) => this.go(tid)));
      writeState({ tab: 'about', ...this.shared() });
      return;
    }
    const tab = this.tabs.find((t) => t.id === id);
    this.tab = tab;
    this.controlsEl.append(
      el('h1', { text: tab.title }),
      el('p', { class: 'lead', text: tab.lead }),
    );
    this.stageEl.dataset.cols = String(tab.columns ?? 2);
    this.buildModelControl(tab);
    tab.init(this, this.state);
    for (const card of tab.cards) {
      const fig = el('figure', { class: `card span-${card.span ?? 1}${card.rows ? ` rows-${card.rows}` : ''}`, 'data-card': card.id });
      fig.append(el('figcaption', { text: card.title }));
      if (card.kind === 'html') {
        const body = el('div', { class: 'card-html' });
        fig.append(body);
        this.plots.set(card.id, { html: body, fig });
      } else {
        const box = el('div', { class: 'plot-box' });
        // wide cards (aspect up to 4.8) would be thin strips on a phone: below 700 px the CSS
        // switches to --aspect-narrow, capped at 1.8
        const aspect = card.aspect ?? 2.1;
        box.style.setProperty('--aspect', String(aspect));
        box.style.setProperty('--aspect-narrow', String(Math.min(aspect, 1.8)));
        const canvas = el('canvas', { role: 'img', 'aria-label': card.title });
        box.append(canvas);
        fig.append(box);
        this.plots.set(card.id, { plot: new Plot(canvas), canvas, title: card.title, fig });
      }
      this.stageEl.append(fig);
    }
    this.listenKey = null;
    this.renderExplore();
    this.update(true);
  }

  /** Recompute and redraw on the next frame (slider drags call this many times per frame). */
  update(now = false) {
    if (now) return this.flush();
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => this.flush());
  }

  flush() {
    this.pending = false;
    if (!this.tab) return;
    const t0 = performance.now();
    this.tab.compute();
    this.redraw();
    this.renderReadouts();
    this.renderListen();
    this.syncUrl();
    this.statusEl.textContent = `${this.tab.status?.() ?? ''}${this.tab.status ? ' · ' : ''}computed in ${Math.round(performance.now() - t0)} ms`;
  }

  redraw() {
    if (!this.tab) return;
    for (const [id, p] of this.plots) {
      // tabs with modes can hide cards that do not apply (tab.cardVisible)
      const vis = this.tab.cardVisible ? this.tab.cardVisible(id) : true;
      if (p.fig.hidden === vis) p.fig.hidden = !vis;
      if (!vis) continue;
      if (p.html) this.tab.draw(id, p.html);
      else { this.tab.draw(id, p.plot); p.plot.end(); }
    }
  }

  /**
   * The simple/full convention (docs/architecture.md). A tab that models the same thing two ways
   * declares `models: { simple, full, note }`; the shell puts one segmented control at the top of
   * the panel, keeps the choice in `<prefix>_mdl`, and shows the tab's `modelError()` in a fixed
   * place in the readouts. Full is the default: the lab is right out of the box, and the simple
   * model is there to be switched on and watched as it breaks.
   */
  buildModelControl(tab) {
    this.model = 'f';
    if (!tab.models) return;
    this.model = getStr(this.state, `${tab.prefix}_mdl`, 'f', ['s', 'f']);
    tab.model = this.model;
    const ctl = segmented('Model', [['s', tab.models.simple], ['f', tab.models.full]], this.model,
      (v) => { this.model = v; tab.model = v; this.update(); }, { cols: 2 });
    ctl.classList.add('ctl-model');
    this.controlsEl.append(ctl);
    if (tab.models.note) this.controlsEl.append(el('p', { class: 'hint hint-model', text: tab.models.note }));
  }

  renderReadouts() {
    const rows = this.tab.readouts();
    const body = el('tbody');
    // the model-error row sits first, in the same place and style on every tab that has one
    const me = this.tab.models && this.tab.modelError?.();
    if (me) body.append(el('tr', { class: 'model-row' }, el('td', { text: me.label }), el('td', { text: me.value, title: me.note ?? '' })));
    for (const r of rows) {
      if (r.warn) { body.append(el('tr', { class: 'warn-row' }, el('td', { colspan: 2 }, el('span', { class: 'badge badge-warn', text: r.warn })))); continue; }
      body.append(el('tr', {}, el('td', { text: r.label }), el('td', { text: r.value, title: r.note ?? '' })));
    }
    this.readoutsEl.replaceChildren(el('table', { class: 'readout-table' }, body));
  }

  /** Buttons that play a sound the tab makes. Optional: a tab without `listen` hides the section. */
  renderListen() {
    const items = this.tab.listen ?? [], key = items.map((i) => i.label).join('|');
    this.listenItems = items;
    if (key === this.listenKey) return; // keep the buttons, and any playing state
    this.listenKey = key;
    this.listenEl.closest('section').hidden = items.length === 0;
    this.listenEl.replaceChildren(...items.map((it, i) => {
      const b = el('button', { type: 'button', class: 'btn btn-listen', text: `▶ ${it.label}` });
      b.addEventListener('click', () => {
        for (const x of this.listenEl.querySelectorAll('.btn-listen')) x.classList.remove('playing');
        b.classList.add('playing');
        play(this.listenItems[i].make(), () => b.classList.remove('playing'));
      });
      return b;
    }));
    if (items.length && this.tab.listenNote) this.listenEl.append(el('p', { class: 'hint', text: this.tab.listenNote }));
  }

  /** Things to go and see. Each is [text] or [text, setup]; a setup gets a button that takes you there. */
  renderExplore() {
    this.exploreEl.replaceChildren(el('ul', { class: 'explore-list' }, (this.tab.explore ?? []).map(([text, setup]) => {
      const li = el('li', {}, el('span', { text }));
      if (setup) {
        const b = el('button', { type: 'button', class: 'btn btn-small btn-quiet', text: 'Show me', 'aria-label': `Show me: ${text}` });
        b.addEventListener('click', () => this.visit(setup));
        li.append(b);
      }
      return li;
    })));
  }

  /**
   * Set this tab up as `setup` says: URL keys and values, as in a share link. The station and the
   * day stay as they are. pass also moves the clock, to the peak of a pass in the next three days:
   * 'high' the highest, 'middle' the one nearest 45° up, 'low' one that stays low.
   */
  visit({ pass, ...set }) {
    const { t0, rate, lat, lon } = this.shared(), id = this.tab.id;
    this.state = { t0, rate: String(rate), lat: String(lat), lon: String(lon), ...set };
    this.openClock();
    if (pass) {
      const up = this.mission.passes('full', 0).filter((p) => !p.openStart), list = [...up].sort((a, b) => b.maxEl - a.maxEl);
      const p = pass === 'high' ? list[0] : pass === 'middle' ? [...up].sort((a, b) => Math.abs(a.maxEl - 0.785) - Math.abs(b.maxEl - 0.785))[0] : list.filter((x) => x.maxEl > 0.09).at(-1) ?? list.at(-1); // low, but over 5°
      if (p) { this.clock.offset = Math.max(0, (p.peak - this.clock.start) / 1000); this.clock.sync(); }
    }
    this.tab.destroy?.();
    this.tab = null;
    this.select(id);
    this.stageEl.scrollTop = 0;
  }

  /** URL parameters every tab shares: the time, the satellite and the station. */
  shared() { return { ...this.clock.getState(), ...this.mission.getState() }; }

  syncUrl() {
    const mdl = this.tab.models ? { [`${this.tab.prefix}_mdl`]: this.model } : {};
    return writeState({ tab: this.tab.id, ...this.shared(), ...this.tab.getState(), ...mdl });
  }

  async share() {
    const url = this.tab ? this.syncUrl() : writeState({ tab: 'about', ...this.shared() });
    const ok = await copyToClipboard(url);
    this.flash(ok ? 'Link copied' : 'Copy failed: use the address bar');
  }

  /** Rebuild the current tab from its own getState() (after a tab changes several values at once). */
  reload() {
    if (!this.tab) return;
    this.state = this.tabState();
    this.select(this.tab.id);
  }

  /** This tab's settings as a link would hold them. */
  tabState() {
    const out = {};
    for (const [k, v] of Object.entries(this.tab.getState())) out[k] = String(v);
    // the Simple / Full choice lives in the shell, not in the tab's getState(); keep it
    if (this.tab.models) out[`${this.tab.prefix}_mdl`] = this.model;
    return out;
  }

  reset() {
    if (!this.tab) return;
    this.state = Object.create(null);
    this.openClock();
    const id = this.tab.id;
    this.tab = null;
    this.select(id);
  }

  exportCsv() {
    if (!this.tab?.csv) return;
    download(`${this.tab.id}-traces.csv`, this.tab.csv());
  }

  exportPng() {
    if (!this.tab) return;
    const items = [...this.plots.values()].filter((p) => p.canvas && !p.fig.hidden);
    const dpr = window.devicePixelRatio || 1, pad = 12 * dpr, head = 22 * dpr;
    const W = Math.max(...items.map((p) => p.canvas.width));
    const H = items.reduce((s, p) => s + p.canvas.height + head + pad, pad);
    const out = document.createElement('canvas'); out.width = W + 2 * pad; out.height = H;
    const c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    let y = pad;
    c.font = `${13 * dpr}px system-ui, sans-serif`; c.fillStyle = '#1c1c1a'; c.textBaseline = 'top';
    for (const p of items) {
      c.fillText(p.title, pad, y); y += head;
      c.drawImage(p.canvas, pad, y); y += p.canvas.height + pad;
    }
    out.toBlob((b) => download(`${this.tab.id}-plots.png`, b, 'image/png'));
  }

  flash(text) {
    const n = document.getElementById('flash');
    n.textContent = text; n.hidden = false;
    clearTimeout(this.flashT); this.flashT = setTimeout(() => { n.hidden = true; }, 1200 + 40 * text.length); // time to read it
  }
}
