// Link: the budget of the pass, with the path term moving as the satellite crosses the sky.
//
// The satellite's side (power, signal) and a sensible antenna are filled in when a satellite is
// picked. Everything can then be changed, and all of it goes in the share link.

import { slider, select, segmented, el } from '../ui.js';
import { getNum, getStr, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { deg, dur, km, MODEL } from '../format.js';
import { look } from '../../core/frames.js';
import { samplePass } from '../../core/passes.js';
import { SIGNALS, ANTENNAS, SITES, MANMADE_LIMIT, antenna, beamwidth, budget, passBudget, geometry } from '../../core/satlink.js';
import { DEG, C } from '../../core/const.js';

const PARTS = [['people', 'people', 'orange'], ['galaxy', 'galaxy', 'purple'], ['ground', 'ground', 'green'], ['air', 'air', 'teal'], ['feedline', 'feedline', 'gray'], ['receiver', 'receiver', 'blue']];
const db = (v) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
const plusDb = (v) => (Math.abs(v) < 0.05 ? '0.0 dB' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)} dB`);
const dbm = (v) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dBm`;
function amount(v, unit) {
  if (!unit) return 'voice';
  if (unit !== 'bits') return `${Math.round(v).toLocaleString('en-US')} ${unit}`;
  const B = v / 8;
  return B >= 1e9 ? `${(B / 1e9).toFixed(1)} GB` : B >= 1e6 ? `${(B / 1e6).toFixed(1)} MB` : B >= 1e3 ? `${(B / 1e3).toFixed(1)} kB` : `${Math.round(B)} bytes`;
}

export default {
  id: 'link',
  group: 'Radio',
  prefix: 'lk', // URL keys: lk_*
  satKeys: ['lk_p', 'lk_s', 'lk_a', 'lk_e'], // these come with the satellite, so a new one starts them afresh
  title: 'Can you hear it?',
  short: 'Link',
  lead: 'A pass is only worth as much as the part you can hear. Choose an antenna and see how long the link stays above the line.',
  models: { simple: 'Free space', full: 'Full', note: 'Free space has a perfect antenna and a 290 K world. Full adds pointing, polarization, the air, the feedline and a real sky.' },
  cards: [
    { id: 'margin', title: 'Margin through the pass', span: 2, aspect: 2.9 },
    { id: 'fall', title: 'The budget, term by term', span: 1, aspect: 1.35 },
    { id: 'noise', title: 'Where the noise comes from', span: 1, aspect: 1.35 },
    { id: 'table', title: 'The same pass with each antenna', span: 2, kind: 'html' },
  ],
  explore: [
    ['A simple whip struggles just when the ISS is closest, because it hears almost nothing overhead.', { sat: 'iss', lk_a: 'whip', pass: 'high' }],
    ['A big antenna held still hears less of a pass than a small one that sees the whole sky.', { sat: 'iss', lk_a: 'crossed', lk_m: 'still', pass: 'high' }],
    ['Take Meteor-M2 4 out into the country and watch the noise from people fall away.', { sat: 'meteor', lk_q: 'rural', pass: 'high' }],
    ['GPS arrives far below the noise and still gets through.', { sat: 'gps', pass: 'high' }],
    ['Shrink the dish on GOES-19 until the link breaks. NOAA suggests 1.0 m.', { sat: 'goes' }],
  ],

  /** What a satellite brings with it. Your own orbit keeps whatever is set. */
  typical(info) { return { eirp: info.eirp ?? 37, sig: info.mode ?? 'fm', ant: info.rig ?? 'yagi' }; },

  /** A hand wanders by about 5°; a dish is set up with care. */
  wander(ant) { return ant === 'dish' ? 1 : 5; },

  /** Time heard and amount received. A satellite that never sets is counted by the day. */
  heard(r) {
    const p = this.pass, total = (p.set - p.rise) / 1000, always = p.openStart && p.openEnd, scale = always ? 86400 / total : 1, sig = SIGNALS[this.sig];
    return { share: r.seconds / total, time: !r.seconds ? 'never' : always && r.seconds > 0.999 * total ? 'all the time' : `${dur(r.seconds * scale)}${always ? ' a day' : ''}`, got: r.seconds ? `${amount(r.amount * scale, sig.unit)}${always ? ' a day' : ''}` : 'nothing' };
  },

  init(shell, st) {
    this.shell = shell;
    const m = shell.mission, c = shell.controlsEl, up = () => shell.update(), d = this.typical(m.info);
    this.eirp = getNum(st, 'lk_p', d.eirp, 0, 70);
    this.sig = getStr(st, 'lk_s', d.sig, Object.keys(SIGNALS));
    this.ant = getStr(st, 'lk_a', d.ant, ANTENNAS.map((a) => a.id));
    this.dish = getNum(st, 'lk_d', 1, 0.3, 5);
    this.aim = getStr(st, 'lk_m', 'follow', ['follow', 'still']);
    this.miss = getNum(st, 'lk_e', this.wander(this.ant), 0, 45);
    this.line = getNum(st, 'lk_l', 1, 0, 8);
    this.nf = getNum(st, 'lk_n', 2, 0.3, 10);
    this.site = getStr(st, 'lk_q', 'residential', Object.keys(SITES));
    this.key = null;

    const pickedSat = () => {
      if (m.id !== 'own') {
        const t = this.typical(m.info);
        this.eirp = t.eirp; this.sig = t.sig; this.ant = t.ant;
        this.ctl.eirp.set(t.eirp); this.ctl.sig.input.value = t.sig; this.ctl.ant.input.value = t.ant;
        this.miss = this.wander(t.ant); this.ctl.miss.set(this.miss);
      }
      this.sat.refresh(); up();
    };
    this.sat = m.satelliteControl(pickedSat);
    c.append(this.sat, m.pasteControl(pickedSat));
    const s = (label, key, o) => slider(label, this[key], { ...o, onInput: (v) => { this[key] = v; up(); } });
    this.ctl = {
      eirp: s('Satellite power, EIRP', 'eirp', { min: 0, max: 70, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} dBm` }),
      sig: select('Signal', Object.entries(SIGNALS).map(([k, v]) => [k, v.name]), this.sig, (v) => { this.sig = v; up(); }),
      ant: select('Your antenna', ANTENNAS.map((a) => [a.id, a.name]), this.ant, (v) => { this.ant = v; this.miss = this.wander(v); this.ctl.miss.set(this.miss); up(); }),
      dish: s('Dish diameter', 'dish', { min: 0.3, max: 5, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} m` }),
      aim: segmented('Aim', [['follow', 'Follow it'], ['still', 'Hold still']], this.aim, (v) => { this.aim = v; up(); }, { cols: 2 }),
      miss: s('Pointing error', 'miss', { min: 0, max: 45, step: 0.5, fmt: (v) => `${(+v).toFixed(1)}°` }),
      line: s('Feedline loss', 'line', { min: 0, max: 8, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} dB` }),
      nf: s('Receiver noise figure', 'nf', { min: 0.3, max: 10, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} dB` }),
      site: select('Your surroundings', Object.entries(SITES).map(([k, v]) => [k, v[0]]), this.site, (v) => { this.site = v; up(); }),
    };
    this.source = el('p', { class: 'hint' });
    this.ctl.eirp.append(this.source);
    c.append(...Object.values(this.ctl), el('div', { class: 'ctl-group' }, m.stationControls(up)));
  },

  params(ant = this.ant) {
    const { info } = this.shell.mission;
    return { f: info.f, eirp: this.eirp, satPol: info.pol ?? 'linear', signal: this.sig, antenna: ant, dish: this.dish, line: this.line, nf: this.nf, site: this.site };
  },

  compute() {
    const { mission: m, clock } = this.shell, ms = clock.ms, at = (t) => m.orbit.at(t), a = antenna(this.ant);
    this.ms = ms;
    this.ctl.dish.hidden = this.ant !== 'dish';
    this.ctl.aim.hidden = !a.beam;
    this.ctl.miss.hidden = !a.beam || this.aim === 'still';
    this.source.textContent = this.eirp === m.info.eirp ? m.info.eirpNote : 'Your own figure.';
    this.passes = m.passes('full', 0);
    this.pass = this.passes.find((p) => p.set > ms) ?? null;
    if (!this.pass) { this.run = null; this.key = null; return; }
    const key = JSON.stringify([this.params(), this.aim, this.miss]), aim = { aim: this.aim, miss: this.miss * DEG };
    if (this.pass !== this.lastPass || key !== this.key) {
      this.run = samplePass(at, m.station, this.pass); this.lastPass = this.pass; this.key = key;
      this.full = passBudget(this.params(), this.run, this.pass, aim);
      this.simple = passBudget(this.params(), this.run, this.pass, aim, true);
      this.each = ANTENNAS.flatMap((x) => (x.beam ? ['follow', 'still'] : ['']).map((w) => ({ x, w, r: passBudget(this.params(x.id), this.run, this.pass, { aim: w || 'follow', miss: w === 'follow' ? (x.id === this.ant ? this.miss : this.wander(x.id)) * DEG : 0 }) })));
    }
    this.up = ms >= this.pass.rise;
    const t = this.up ? ms : this.pass.peak, s = at(t), l = look(m.station, s.r, s.v, t); // before it rises, show the peak
    this.where = { ...l, t };
    const g = geometry(l, { az: this.pass.peakAz, el: this.pass.maxEl }, this.aim, this.miss * DEG);
    this.b = { f: budget(this.params(), g), s: budget(this.params(), g, true) };
  },

  get chosen() { return this.model === 's' ? this.simple : this.full; },
  get budgetNow() { return this.model === 's' ? this.b.s : this.b.f; },

  draw(id, P) {
    if (id === 'table') return this.drawTable(P);
    if (!this.run) { P.begin({ x: [0, 1], y: [0, 1], xTicks: [], yTicks: [] }); P.text(0.5, 0.5, 'No pass in the next three days', { align: 'center', color: COLORS.ink2 }); return undefined; }
    if (id === 'margin') this.drawMargin(P);
    else if (id === 'fall') this.drawFall(P);
    else this.drawNoise(P);
    return undefined;
  },

  drawMargin(P) {
    const p = this.pass, t = this.run.t, long = p.set - p.rise > 2.4 * 3600000, unit = long ? 3600000 : 60000, x = t.map((v) => (v - p.rise) / unit);
    const a = this.chosen.margin, b = (this.model === 's' ? this.full : this.simple).margin, all = [...a, ...b].filter((v) => v > -60);
    const lo = Math.max(-40, Math.min(-5, ...all) - 3), hi = Math.max(5, ...all) + 4;
    P.begin({ x: [0, x[x.length - 1]], y: [lo, hi], xLabel: `${long ? 'hours' : 'minutes'} since ${p.openStart ? 'the start of the list' : 'it rose'}`, yLabel: 'margin (dB)' });
    for (let k = 1; k < x.length; k++) if (a[k - 1] >= 0 || a[k] >= 0) P.rect(x[k - 1], lo, x[k], hi, { fill: COLORS.green, alpha: 0.1 });
    P.hline(0, { color: COLORS.ink, dash: null });
    P.line(x, b, { color: COLORS.gray, width: 1.4, dash: [5, 4] });
    P.line(x, a, { color: this.model === 's' ? COLORS.red : COLORS.blue, width: 2.4 });
    P.text(0, 0, 'heard above this line', { dx: 8, dy: -9, color: COLORS.green, bg: COLORS.labelBg });
    if (this.up) { const h = (this.ms - p.rise) / unit; P.vline(h, { color: COLORS.red, dash: null }); P.points([h], [this.budgetNow.margin], { color: COLORS.red, r: 4.5 }); }
  },

  drawFall(P) {
    const b = this.budgetNow, steps = [['sent', this.eirp, true], ['distance', -b.path], ['air', -b.air], ['polariz.', -b.pol], ['antenna', b.gain], ['feedline', -b.line]];
    const bars = []; let v = 0;
    for (const [name, d, first] of steps) { bars.push({ name, from: first ? d : v, to: v + d, d, first }); v += d; }
    const short = P.canvas.clientWidth < 420 ? { distance: 'dist.', 'polariz.': 'pol.', antenna: 'ant.', feedline: 'line' } : {}; // or they run together
    const lo = Math.min(b.n, b.c, ...bars.map((x) => x.to)) - 12, hi = this.eirp + 14, need = b.n + SIGNALS[this.sig].cn;
    P.begin({ x: [-0.5, bars.length + 0.5], y: [lo, hi], yLabel: 'dBm', xTicks: [...bars.map((_, k) => k), bars.length], xFmt: (k) => short[bars[k]?.name] ?? bars[k]?.name ?? 'heard' });
    bars.forEach((x, k) => {
      if (x.first) P.rect(k - 0.33, lo, k + 0.33, x.to, { fill: COLORS.gray, alpha: 0.6 });
      else P.rect(k - 0.33, x.from, k + 0.33, x.to, { fill: x.d < 0 ? COLORS.red : COLORS.green, alpha: 0.75 });
      P.text(k, Math.max(x.from, x.to), x.first ? dbm(x.d).replace(' dBm', '') : plusDb(x.d).replace(' dB', ''), { align: 'center', dy: -9, color: COLORS.ink });
    });
    const k = bars.length;
    P.rect(k - 0.33, lo, k + 0.33, b.c, { fill: b.margin >= 0 ? COLORS.green : COLORS.red, alpha: 0.75 });
    P.text(k, b.c, dbm(b.c).replace(' dBm', ''), { align: 'center', dy: -9 });
    P.hline(b.n, { color: COLORS.purple }); P.hline(need, { color: COLORS.orange });
    P.text(-0.4, b.n, 'noise', { color: COLORS.purple, dy: need > b.n ? 9 : -9, bg: COLORS.labelBg });
    P.text(-0.4, need, 'needed', { color: COLORS.orange, dy: need > b.n ? -9 : 9, bg: COLORS.labelBg });
  },

  drawNoise(P) {
    const parts = PARTS.map(([k, label, color]) => ({ label, color: COLORS[color], t: this.budgetNow.noise[k] ?? 0 })), hi = Math.max(...parts.map((x) => x.t)) * 1.22;
    P.begin({ x: [0, hi], y: [parts.length - 0.4, -0.6], xLabel: 'noise temperature at the receiver (K)', yTicks: parts.map((_, k) => k), yFmt: (k) => parts[k].label, padLeft: 66, xFmt: (v) => v.toLocaleString('en-US') });
    parts.forEach((x, k) => { P.rect(0, k - 0.32, x.t, k + 0.32, { fill: x.color, alpha: 0.8 }); P.text(x.t, k, `${x.t >= 10 ? Math.round(x.t).toLocaleString('en-US') : x.t.toFixed(1)} K`, { dx: 6 }); });
  },

  drawTable(box) {
    const key = this.run ? `${this.key}|${this.pass.rise}|${this.shell.mission.lat}|${this.shell.mission.lon}` : 'none';
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    if (!this.run) { box.replaceChildren(el('p', { class: 'hint', text: 'It never rises here in the next three days.' })); return; }
    const sig = SIGNALS[this.sig], top = Math.max(...this.each.map((e) => e.r.seconds));
    const rows = this.each.map(({ x, w, r }) => { const h = this.heard(r), miss = x.id === this.ant ? this.miss : this.wander(x.id); return el('tr', { class: x.id === this.ant && (!x.beam || w === this.aim) ? 'is-on' : '' },
      el('td', { text: `${x.id === 'dish' ? `${this.dish.toFixed(1)} m dish` : x.name}${w ? (w === 'follow' ? `, following within ${miss.toFixed(0)}°` : ', held still') : ''}` }),
      el('td', { class: 'num', text: plusDb(r.best) }), el('td', { class: 'num', text: r.seconds && h.share < 0.999 ? `${h.time} (${Math.round(100 * h.share)} %)` : h.time }),
      ...(sig.rate ? [el('td', { class: 'num', text: h.got })] : []),
      el('td', {}, el('span', { class: 'link-bar', 'aria-hidden': 'true', style: `width:${top ? Math.round((110 * r.seconds) / top) : 0}px` }))); });
    box.replaceChildren(el('div', { class: 'table-wrap pass-list' }, el('table', { class: 'sys-table' },
      el('thead', {}, el('tr', {}, ...['Antenna', 'Best margin', 'Heard for', ...(sig.rate ? ['Received'] : []), 'Compared'].map((h) => el('th', { text: h })))), el('tbody', {}, ...rows))),
    el('p', { class: 'hint', text: 'Always the full model. “Held still” points at the highest part of the pass and waits.' }));
  },

  modelError() {
    if (!this.run) return { label: 'Free space is too hopeful by', value: 'no pass' };
    const d = this.b.s.margin - this.b.f.margin;
    return { label: d < 0 ? 'Free space is too gloomy by' : 'Free space is too hopeful by', value: db(Math.abs(d)), note: this.up ? 'right now' : 'at the top of the pass' };
  },

  readouts() {
    const { mission: m } = this.shell, out = [];
    if (!this.run) return [{ warn: 'No pass in the next three days from this station.' }, ...this.notes()];
    const b = this.budgetNow, r = this.chosen, a = antenna(this.ant), f = m.info.f, sig = SIGNALS[this.sig];
    out.push(
      { label: 'Shown at', value: this.up ? 'this moment' : 'the top of the next pass' },
      { label: 'Elevation, range', value: `${deg(this.where.el, 0)}, ${km(this.where.range)}` },
      { label: 'Signal', value: dbm(b.c) }, { label: 'Noise', value: dbm(b.n) },
      { label: 'C/N', value: plusDb(b.cn), note: `needs ${plusDb(sig.cn)}` },
      { label: 'Margin', value: plusDb(b.margin) },
      { label: 'Heard for', value: r.seconds ? (this.heard(r).time.startsWith('all') ? 'all the time' : `${this.heard(r).time} of ${dur((this.pass.set - this.pass.rise) / 1000)}`) : 'none of the pass' },
    );
    if (sig.rate) out.push({ label: 'Received', value: this.heard(r).got });
    out.push({ label: 'System noise', value: `${Math.round(b.tSys).toLocaleString('en-US')} K` }, { label: 'Antenna gain, towards it', value: `${b.gain.toFixed(1).replace('-', '−')} dBi` });
    if (a.beam) out.push({ label: 'Beamwidth', value: deg(beamwidth(a, f, this.dish), 0) });
    if (this.ant === 'dish' && this.dish < (3 * C * 1000) / f) out.push({ warn: `This dish is only ${((this.dish * f) / (C * 1000)).toFixed(1)} wavelengths across. It would not really work as a dish, and the gain shown is optimistic.` });
    if (f > MANMADE_LIMIT && this.model !== 's') out.push({ warn: 'Man-made noise comes from ITU measurements up to 250 MHz. At this frequency it is the same line carried on, so treat it as a guess.' });
    return [...out, ...this.notes()];
  },

  notes() {
    const { info } = this.shell.mission, out = [];
    if (info.status === 'retired') out.push({ warn: `${info.name} has sent nothing since ${info.since}. This is the link you would have had.` });
    if (this.shell.mission.stale) out.push({ warn: this.shell.mission.stale });
    if (info.status === 'example') out.push({ warn: 'An invented, typical orbit, not a real satellite.' });
    return out;
  },

  status() { return `${this.shell.mission.info.name} · ${MODEL[this.shell.mission.orbit.fullName]} · ${antenna(this.ant).name}`; },
  getState() { return { lk_p: this.eirp, lk_s: this.sig, lk_a: this.ant, lk_d: this.dish, lk_m: this.aim, lk_e: this.miss, lk_l: this.line, lk_n: this.nf, lk_q: this.site }; },
  csv() {
    const r = this.run ?? { t: [], el: [], range: [] };
    return toCsv({ time_utc: r.t.map((t) => new Date(t).toISOString()), elevation_deg: r.el.map((v) => v / DEG), range_km: r.range, margin_full_dB: this.run ? this.full.margin : [], margin_free_space_dB: this.run ? this.simple.margin : [] });
  },
};
