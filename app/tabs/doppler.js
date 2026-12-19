// Doppler fit: the Pass tab backwards. Given the frequency that was heard, work out what went by.
//
// The recording is either made up from the pass on the clock, with errors you choose or that are
// hidden from you, or read from a file. A file stays in the page: it is not in the share link.

import { slider, segmented, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { km, deg, signed } from '../format.js';
import { synthesize, received, fitOrbit, fitFlyby, knowledge, whoIsIt } from '../../core/dopplerfit.js';
import { parseRecording, FILE_MAX } from '../../core/recording.js';
import { parseElements } from '../../core/elements-io.js';
import { createOrbit, sgp4At } from '../../core/propagate.js';
import { FLEET, elementText } from '../../core/fleet.js';
import { mulberry32 } from '../../core/rng.js';
import { DEG, DAY, RE } from '../../core/const.js';

const hms = (ms) => new Date(ms).toISOString().slice(11, 21);
const sec = (v) => signed(`${Math.abs(v).toFixed(1)} s`, v);
const turn = (v) => signed(`${Math.abs(v / DEG).toFixed(2)}°`, v);
const ppm = (v) => signed(`${Math.abs(v).toFixed(2)} ppm`, v);
const between = (a, f) => `${f(a[0])} to ${f(a[1])}`;
const pm = (v, n) => `± ${v < 10 ** -n ? `<${10 ** -n}` : v.toFixed(n)}`;

export default {
  id: 'doppler',
  group: 'Radio',
  prefix: 'df', // URL keys: df_*
  title: 'Who went by?',
  short: 'Doppler fit',
  lead: 'A recording of the frequency alone is enough to say when something passed, how close it came, and how far off schedule it was.',
  models: { simple: 'Fly-by', full: 'Known orbit', note: 'Fly-by knows nothing: just something passing in a straight line. Known orbit asks how far this satellite is from where its elements put it.' },
  cards: [
    { id: 'curve', title: 'What was heard, and the fit', span: 2, aspect: 2.7 },
    { id: 'answer', title: 'The answer', span: 2, kind: 'html' },
    { id: 'left', title: 'What the fit leaves over', span: 1, aspect: 1.55 },
    { id: 'know', title: 'How well one pass pins the orbit', span: 1, aspect: 1.55 },
    { id: 'who', title: 'Which satellite was it?', span: 2, kind: 'html' },
  ],
  explore: [
    ['Press “Surprise me” and see whether you can tell what went wrong before you reveal it.'],
    ['Stop recording before the satellite reaches you. Some answers hold up, and some fall apart.', { sat: 'iss', df_to: '45', pass: 'high' }],
    ['Let the orbit swing but tell the fit nothing about it. The leftovers give it away.', { sat: 'iss', df_sw: '0.5', df_fp: '2', pass: 'middle' }],
    ['Forget the satellite altogether. A straight line still says when it passed, and nearly how close.', { sat: 'iss', df_mdl: 's', pass: 'middle' }],
    ['Catch a pass going almost straight overhead, and see the lab admit what it cannot tell.', { sat: 'meteor', df_ns: '100', pass: 'high' }],
  ],

  init(shell, st) {
    this.shell = shell;
    const m = shell.mission, c = shell.controlsEl, up = () => shell.update();
    this.late = getNum(st, 'df_lt', 8, -60, 60);
    this.swing = getNum(st, 'df_sw', 0.3, -1, 1);
    this.ppm = getNum(st, 'df_pp', 2, -10, 10);
    this.noise = getNum(st, 'df_ns', 20, 0, 300);
    this.every = getNum(st, 'df_ev', 5, 1, 30);
    this.bad = getNum(st, 'df_bd', 3, 0, 20);
    this.from = getNum(st, 'df_fr', 0, 0, 80);
    this.to = getNum(st, 'df_to', 100, 20, 100);
    this.seed = getNum(st, 'df_sd', 1, 1, 999999);
    this.mystery = getBool(st, 'df_my', false);
    this.shown = getBool(st, 'df_rv', false);
    this.free = +getStr(st, 'df_fp', '3', ['2', '3']);
    const wantsFile = getStr(st, 'df_src', 'made', ['made', 'file']) === 'file';
    if (!wantsFile) this.file = null;
    this.lost = wantsFile && !this.file; // a link to someone else's file
    this.key = null; this.whoKey = null; this.whoList = null;

    this.sat = m.satelliteControl(() => { this.sat.refresh(); up(); });
    c.append(this.sat, m.pasteControl(() => { this.sat.refresh(); up(); }));
    c.append(segmented('Let the fit change', [['2', 'Timing only'], ['3', 'Timing and swing']], String(this.free), (v) => { this.free = +v; up(); }, { cols: 2 }));

    const s = (label, key, o) => slider(label, this[key], { ...o, onInput: (v) => { this[key] = v; up(); } });
    const button = (text, fn, cls = '') => { const b = el('button', { type: 'button', class: `btn btn-small ${cls}`, text }); b.addEventListener('click', fn); return b; };
    this.hidden = el('div', {}, el('p', { class: 'ctl-label sub', text: 'What is really wrong:' }),
      s('Satellite is late by', 'late', { min: -60, max: 60, step: 0.5, fmt: sec }),
      s('Orbit has swung by', 'swing', { min: -1, max: 1, step: 0.01, fmt: (v) => turn(v * DEG) }),
      s('Transmitter is off by', 'ppm', { min: -10, max: 10, step: 0.1, fmt: ppm }));
    this.showBtn = button('Show the answer', () => { this.shown = true; up(); });
    this.made = el('div', { class: 'ctl-group' },
      el('div', { class: 'row' }, button('Surprise me', () => { this.seed = 1 + Math.floor(Math.random() * 999998); this.mystery = true; this.shown = false; up(); }), this.showBtn,
        (this.ownBtn = button('Choose it myself', () => { this.mystery = false; this.shown = false; up(); }, 'btn-quiet'))),
      this.hidden,
      s('Noise', 'noise', { min: 0, max: 300, step: 1, fmt: (v) => `${(+v).toFixed(0)} Hz` }),
      s('A reading every', 'every', { min: 1, max: 30, step: 1, fmt: (v) => `${v} s` }),
      s('Wild readings', 'bad', { min: 0, max: 20, step: 1, fmt: (v) => `${v} %` }),
      s('Recording starts at', 'from', { min: 0, max: 80, step: 1, fmt: (v) => `${v} %` }),
      s('Recording ends at', 'to', { min: 20, max: 100, step: 1, fmt: (v) => `${v} %` }),
      button('Record the next pass instead', () => { if (this.pass && !this.pass.openEnd) shell.clock.seek(this.pass.set + 1000); }, 'btn-quiet'));

    this.msg = el('p', { class: 'hint', role: 'status' });
    const pick = el('input', { type: 'file', accept: '.csv,.txt,.tsv,text/csv,text/plain', 'aria-label': 'Recording file' });
    pick.addEventListener('change', () => this.open(pick.files[0]));
    this.drop = button('Back to a made-up one', () => { this.file = null; this.lost = false; up(); }, 'btn-quiet');
    c.append(this.fileBox = el('details', { class: 'ctl paste', open: Boolean(this.file) || this.lost }, el('summary', { text: 'Use a recording of your own' }),
      el('p', { class: 'hint', text: 'A CSV with a time column (UTC) and a frequency column, such as time_utc, frequency_Hz. You can also drop the file anywhere on the page. It stays in this page. Set your station and satellite too.' }), pick, this.msg, this.drop));
    c.append(this.made, el('div', { class: 'ctl-group' }, m.stationControls(up)));
  },

  async open(file) {
    const say = (t, bad) => { this.msg.textContent = t; this.msg.classList.toggle('is-error', bad); if (bad) { this.fileBox.open = true; this.shell.flash(t); } };
    if (!file) return;
    if (file.size > FILE_MAX) { say('That file is too large. Thin it out to one reading a second or so.', true); return; }
    let text;
    try { text = await file.text(); } catch { say('The browser could not read that file. Was it moved or still being written?', true); return; }
    const r = parseRecording(text, this.shell.mission.info.f);
    if (this.shell.tab !== this) return; // they moved on while it loaded
    if (r.error) { say(r.error, true); return; }
    this.file = { ...r, name: file.name.slice(0, 60) };
    this.lost = false;
    this.shell.clock.restartAt(r.t[0]); // the elements must be worked out for the day of the recording
  },

  /** The errors in the made-up recording: your sliders, or a secret drawn from the seed. */
  truth() {
    if (!this.mystery) return { late: this.late, swing: this.swing * DEG, ppm: this.ppm };
    const r = mulberry32(this.seed + 77), pick = (top, step) => Math.round(((2 * r() - 1) * top) / step) * step;
    return { late: pick(45, 0.5), swing: pick(0.8, 0.01) * DEG, ppm: pick(8, 0.1) };
  },

  compute() {
    const { mission: m, clock } = this.shell, f = m.info.f;
    this.pass = m.passes('full', 0).find((p) => p.set > clock.ms) ?? null;
    for (const [e, on] of [[this.made, !this.file], [this.drop, Boolean(this.file) || this.lost], [this.hidden, !this.mystery], [this.showBtn, this.mystery && !this.shown], [this.ownBtn, this.mystery]]) e.hidden = !on;
    if (this.file && !this.msg.textContent) this.msg.textContent = `${this.file.name}: ${this.file.rows.toLocaleString('en-US')} readings${this.file.skipped ? `, ${this.file.skipped} unreadable rows left out` : ''}.`;
    if (!this.file) this.msg.textContent = this.lost ? 'That link was made with a file, which links do not carry. Choose the file, or use a made-up recording.' : this.msg.classList.contains('is-error') ? this.msg.textContent : '';
    const src = this.file ?? this.pass, key = JSON.stringify([this.getState(), m.lat, m.lon, f]);
    if (src === this.src && key === this.key && m.orbit === this.orbit) return;
    Object.assign(this, { src, key, orbit: m.orbit });
    this.data = this.known = this.fly = this.before = this.bars = null;
    if (!src) return;
    const at = (this.at = (t) => m.orbit.at(t)), from = this.from / 100, to = Math.max(from + 0.1, this.to / 100);
    this.data = this.file ?? synthesize(at, m.station, f, this.pass, { ...this.truth(), noise: this.noise, every: this.every, bad: this.bad / 100, from, to, seed: this.seed });
    // a recording made on some other frequency is fitted around its own
    const mid = [...this.data.f].sort((a, b) => a - b)[this.data.f.length >> 1];
    this.f = Math.abs(mid / f - 1) > 1e-4 ? Math.round(mid / 1000) * 1000 : f;
    this.known = fitOrbit(this.data, { at, station: m.station, f: this.f, free: this.free });
    this.fly = fitFlyby(this.data, this.f);
    this.before = this.data.t.map((t) => received(at, m.station, this.f, t));
    if (this.known && !this.known.weak) this.bars = knowledge(this.data.t.filter((_, k) => this.known.kept.has(k)), { state: at(this.known.near.t), tc: this.known.near.t, station: m.station, f: this.f, sigma: Math.max(0.1, this.known.rms) });
  },

  get chosen() { return this.model === 's' ? this.fly : this.known?.weak ? null : this.known; },

  draw(id, P) {
    if (id === 'answer') return this.drawAnswer(P);
    if (id === 'who') return this.drawWho(P);
    const none = (text) => { P.begin({ x: [0, 1], y: [0, 1], xTicks: [], yTicks: [] }); P.text(0.5, 0.5, text, { align: 'center', color: COLORS.ink2 }); };
    if (!this.data) return none('No pass in the next three days');
    if (id === 'know') return this.bars ? this.drawKnow(P) : none('This recording says too little');
    const d = this.data, t0 = d.t[0], end = d.t[d.t.length - 1] - t0, unit = end > 9e6 ? 3600000 : 60000, x = d.t.map((t) => (t - t0) / unit), c = this.chosen, tone = this.model === 's' ? COLORS.red : COLORS.blue;
    const good = x.map((_, k) => k).filter((k) => !c || c.kept.has(k)), wild = x.map((_, k) => k).filter((k) => c && !c.kept.has(k)), xLabel = unit > 60000 ? 'hours into the recording' : 'minutes into the recording';
    if (id === 'curve') {
      const rel = (a) => a.map((v) => v - this.f), y = rel(d.f), all = [...good.map((k) => y[k]), ...rel(this.before)];
      const lo = Math.min(...all), hi = Math.max(...all), pad = Math.max(5, 0.12 * (hi - lo)), k = hi - lo > 3000 ? 1000 : 1, s = (a) => a.map((v) => v / k), inside = (v) => Math.max(lo - 0.9 * pad, Math.min(hi + 0.9 * pad, v));
      P.begin({ x: [0, end / unit], y: [(lo - pad) / k, (hi + pad + (P.canvas.clientWidth < 420 ? 0.65 * (hi - lo) : 0)) / k], xLabel, yLabel: `from ${(this.f / 1e6).toFixed(3)} MHz (${k > 1 ? 'kHz' : 'Hz'})`, padLeft: 64 });
      P.line(x, s(rel(this.before)), { color: COLORS.gray, width: 1.5, dash: [5, 4] });
      P.points(good.map((j) => x[j]), good.map((j) => y[j] / k), { color: COLORS.ink2, r: 2.2, alpha: 0.75 });
      P.points(wild.map((j) => x[j]), wild.map((j) => inside(y[j]) / k), { color: COLORS.orange, r: 2.6 });
      if (c) { P.line(x, s(rel(c.fitted)), { color: tone, width: 2.2 }); const n = (c.near.t - t0) / unit; if (n > 0 && n < end / unit) P.vline(n, { color: tone, label: 'closest' }); }
      P.legend([{ label: 'heard', color: COLORS.ink2, dot: true }, ...(wild.length ? [{ label: 'set aside', color: COLORS.orange, dot: true }] : []), { label: P.canvas.clientWidth < 420 ? 'predicted' : 'as the elements predict', color: COLORS.gray, dash: [5, 4] }, ...(c ? [{ label: 'fit', color: tone }] : [])], { corner: rel(this.before).at(-1) > (lo + hi) / 2 ? 'bl' : 'tr' }); // keep off the curve
      return undefined;
    }
    if (!c) return none(this.model === 's' ? 'Too slow a pass to be a fly-by' : 'This recording says too little');
    const r = d.f.map((v, k) => v - c.fitted[k]), top = Math.max(1, 5.5 * c.rms);
    P.begin({ x: [0, end / unit], y: [-top, top], xLabel, yLabel: 'heard − fit (Hz)' });
    P.hline(0, { dash: null });
    P.points(good.map((j) => x[j]), good.map((j) => r[j]), { color: tone, r: 2.2, alpha: 0.8 });
    return undefined;
  },

  drawKnow(P) {
    const b = this.bars, lo = -2, hi = 5, w = (v) => Math.min(hi, Math.max(lo + 0.05, Math.log10(v)));
    P.begin({ x: [lo, hi], y: [b.length - 0.3, -2.1], xLabel: 'uncertainty (km, or m/s for speed)', xTicks: [-2, 0, 2, 4], xFmt: (v) => (v < 0 ? String(10 ** v) : (10 ** v).toLocaleString('en-US')), yTicks: b.map((_, k) => k), yFmt: (k) => `${b[k].name}${b[k].kind === 'speed' ? ', speed' : ''}`, padLeft: 100 });
    b.forEach((x, k) => {
      P.rect(lo, k - 0.34, w(x.alone), k, { fill: COLORS.blue, alpha: 0.85 });
      P.rect(lo, k, w(x.together), k + 0.34, { fill: COLORS.red, alpha: 0.6 });
    });
    P.legend([{ label: 'if all the rest is known', color: COLORS.blue, width: 6 }, { label: 'if nothing else is', color: COLORS.red, width: 6 }], { corner: 'tl' });
  },

  drawAnswer(box) {
    const open = !this.file && (!this.mystery || this.shown), key = `${this.key}|${open}|${Boolean(this.data)}|${this.src?.rise ?? this.file?.name}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const k = this.known?.weak ? null : this.known, y = this.fly, T = this.truth();
    if (!this.data || (!k && !y)) { box.replaceChildren(el('p', { class: 'hint', text: 'There is not enough in this recording to fit. A pass with a clear slide in frequency is needed.' })); return; }
    const off = (o) => ((this.f + o) / this.shell.mission.info.f - 1) * 1e6, same = this.f === this.shell.mission.info.f;
    const row = (label, a, b, truth) => el('tr', {}, el('td', { text: label }), el('td', { class: 'num', text: a ?? '–' }), el('td', { class: 'num', text: b ?? '–' }), ...(this.file ? [] : [el('td', { class: 'num', text: open ? truth ?? '' : '?' })]));
    const st = this.shell.mission.station, real = open ? this.realNear(T, st) : null;
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'sys-table fit-table' },
      el('thead', {}, el('tr', {}, ...['What', 'Known orbit', 'Fly-by', ...(this.file ? [] : ['Truth'])].map((h) => el('th', { text: h })))),
      el('tbody', {},
        row('Transmitter', k && (same ? `${ppm(off(k.offset))} ${pm((k.sig.offset / this.f) * 1e6, 2)}` : `${((this.f + k.offset) / 1e6).toFixed(5)} MHz`), y && (same ? `${ppm(off(y.offset))} ${pm((y.sig.offset / this.f) * 1e6, 2)}` : `${((this.f + y.offset) / 1e6).toFixed(5)} MHz`), ppm(T.ppm)),
        row('Late by', k && (k.vague ? between(k.span.late, sec) : `${sec(k.late)} ${pm(k.sig.late, 1)}`), null, sec(T.late)),
        row('Swung by', k && (this.free < 3 ? 'not fitted' : k.vague ? between(k.span.swing, turn) : `${turn(k.swing)} ${pm(k.sig.swing / DEG, 2)}`), null, turn(T.swing)),
        row('Closest', k && `${km(k.near.range)} ${pm(k.near.sig, 1)}`, y && `${km(y.near.range)} ${pm(y.near.sig, 1)}`, real && km(real.range)),
        row('At', k && hms(k.near.t), y && hms(y.near.t), real && hms(real.t)),
        row('Speed past you', null, y && `${y.speed.toFixed(2)} km/s`, '')))),
    ...(k?.vague ? [el('p', { class: 'hint', text: 'On this pass a late satellite and a swung orbit sound almost alike, so the lab gives the range each could be in (95%), not one figure. The closest distance is still good.' })] : []),
    ...(k?.twin ? [el('p', { class: 'hint', text: `Or its mirror image: late by ${sec(k.twin.late)}, swung by ${turn(k.twin.swing)}. On a pass this close to overhead, left and right sound the same, and if the recording is noisy anything in between may fit too.` })] : []),
    el('p', { class: 'hint', text: '± is one standard deviation from the scatter of the readings. It cannot see a wrong assumption. The fly-by’s ± leaves out that the path was not really straight.' }));
  },

  /** Where the made-up satellite really came closest. */
  realNear(T, station) {
    const clean = synthesize(this.at, station, this.f, this.pass, { ...T, every: 1 }), fit = fitOrbit(clean, { at: this.at, station, f: this.f, free: 3 });
    return fit && !fit.weak ? fit.near : null;
  },

  drawWho(box) {
    const key = `${this.key}|${this.src?.rise ?? this.file?.name}|${Boolean(this.data)}`;
    if (this.whoKey === key && box.dataset.key === key) return;
    if (this.whoKey !== key) { // a few hundred ms of work: wait until the sliders rest
      this.whoKey = key;
      box.dataset.key = '';
      clearTimeout(this.timer);
      if (!this.data) { box.replaceChildren(); return; }
      if (!box.firstChild) box.replaceChildren(el('p', { class: 'hint', text: 'Comparing…' }));
      this.timer = setTimeout(() => { if (this.shell.tab !== this || this.whoKey !== key) return; this.whoList = this.compare(); this.showWho(box); box.dataset.key = key; }, 250);
    }
  },

  compare() {
    const { mission: m, clock } = this.shell, list = [];
    for (const s of FLEET) {
      const p = parseElements(elementText(s)), e = p.satrec && sgp4At(p.satrec, clock.start);
      if (e) { const o = createOrbit({ el: e.mean, epochMs: clock.start, satrec: p.satrec }); list.push({ id: s.id, name: s.name, at: (t) => o.at(t) }); }
    }
    if (m.id === 'own') list.push({ id: 'own', name: m.info.name, at: this.at });
    return whoIsIt(this.data, m.station, this.f, list);
  },

  showWho(box) {
    const best = this.whoList[0];
    box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'sys-table' },
      el('thead', {}, el('tr', {}, ...['Satellite', 'Left over', 'In your sky?'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...this.whoList.map((w) => el('tr', { class: w === best ? 'is-on' : '' }, el('td', { text: w.name }), el('td', { class: 'num', text: Number.isFinite(w.rms) ? `${w.rms < 10 ? w.rms.toFixed(1) : Math.round(w.rms).toLocaleString('en-US')} Hz` : 'no fit' }), el('td', { text: w.up ? 'yes' : 'no' })))))),
    el('p', { class: 'hint', text: 'Each is fitted for frequency and timing only, on its path over your station. The right one leaves little more than the noise.' }));
  },

  modelError() {
    const k = this.known, y = this.fly;
    return { label: 'Fly-by’s closest range', value: k && !k.weak && y ? `${km(Math.abs(y.near.range - k.near.range))} ${y.near.range < k.near.range ? 'too close' : 'too far'}` : 'nothing to compare' };
  },

  readouts() {
    const { mission: m } = this.shell, out = [], d = this.data, c = this.chosen;
    if (!d) return [{ warn: 'No pass in the next three days from this station.' }, ...this.notes()];
    out.push({ label: 'Recording', value: this.file ? 'your file' : 'made up' }, { label: 'Starts', value: `${new Date(d.t[0]).toISOString().slice(0, 10)} ${hms(d.t[0]).slice(0, 8)}` }, { label: 'Readings', value: String(d.t.length) });
    if (c) {
      out.push({ label: 'Set aside', value: String(d.t.length - c.used) }, { label: 'Left over', value: `${c.rms.toFixed(1)} Hz`, note: 'the scatter the fit does not explain' }, { label: 'Closest', value: km(c.near.range) });
      if (this.model !== 's') out.push({ label: 'Late by', value: c.vague ? 'cannot say' : sec(c.late) }, ...(c.vague ? [] : [{ label: 'Along its track', value: `${km(Math.abs(c.late) * 7.9 * Math.sqrt(RE / m.orbit.el.a))} ${c.late < 0 ? 'ahead' : 'behind'}`, note: 'lateness times the speed of a round orbit of this size' }]));
    } else out.push({ warn: this.model === 's' ? 'A fly-by only makes sense for a pass under 40 minutes, with a clear slide in frequency.' : 'The frequency hardly moves, or moves too slowly, so the fit cannot say when the satellite passed. A low orbit works best.' });
    if (c?.vague) out.push({ warn: 'Late or swung? This pass cannot tell them apart. See the ranges in the answer.' });
    if (c?.twin) out.push({ warn: 'Two answers fit equally well, one with the satellite on each side of you. Treat them as the two ends of a range, not as ± figures.' });
    if (!this.file && this.noise > 0 && c && c.rms > 1.6 * this.noise) out.push({ warn: 'The fit leaves more than the noise. Something it was not allowed to change is wrong.' });
    if (this.f !== m.info.f) out.push({ warn: `This was recorded near ${(this.f / 1e6).toFixed(3)} MHz, not ${m.info.name}’s ${+(m.info.f / 1e6).toFixed(4)} MHz. Is it the right satellite?` });
    if (!this.file) out.push({ warn: 'A made-up recording, not a real one.' });
    return [...out, ...this.notes()];
  },

  notes() {
    const { mission: m } = this.shell, out = [], ep = m.elementsEpoch();
    if (m.info.status === 'retired') out.push({ warn: `${m.info.name} has sent nothing since ${m.info.since}.` });
    if (m.info.status === 'example') out.push({ warn: 'An invented, typical orbit, not a real satellite.' });
    if (!this.file && m.stale) out.push({ warn: m.stale });
    if (this.file && ep && m.info.status !== 'example' && Math.abs(this.file.t[0] - ep) > 14 * DAY * 1000) out.push({ warn: 'These elements are more than two weeks from the recording. Paste a set from that week, or the fit will blame the satellite.' });
    return out;
  },

  status() { return `${this.shell.mission.info.name} · ${this.file ? 'your recording' : 'made-up recording'} · ${this.model === 's' ? 'fly-by' : 'known orbit'}`; },

  getState() {
    return { df_src: this.file || this.lost ? 'file' : 'made', df_fp: this.free, df_lt: this.late, df_sw: this.swing, df_pp: this.ppm, df_ns: this.noise, df_ev: this.every, df_bd: this.bad, df_fr: this.from, df_to: this.to, df_sd: this.seed, df_my: this.mystery ? '1' : '0', df_rv: this.shown ? '1' : '0' };
  },

  /** Frequencies are written out in full: six figures, the usual, would round them to 100 Hz. */
  csv() {
    const d = this.data ?? { t: [], f: [] }, hzs = (a) => (a ? a.map((v) => v.toFixed(2)) : d.t.map(() => ''));
    return toCsv({ time_utc: d.t.map((t) => new Date(t).toISOString()), frequency_Hz: hzs(d.f), predicted_Hz: hzs(this.before), known_orbit_fit_Hz: hzs(this.known?.fitted), flyby_fit_Hz: hzs(this.fly?.fitted) });
  },

  destroy() { clearTimeout(this.timer); this.whoKey = null; },
};
