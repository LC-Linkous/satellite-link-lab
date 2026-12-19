// Pass: one trip of the satellite across your sky, and the list of the ones to come.
//
// The pass on show is always the one happening now, or else the next one after the clock. Picking
// a pass from the list just moves the clock, so there is nothing else to remember or share.

import { slider, el } from '../ui.js';
import { getNum, toCsv, download } from '../state.js';
import { COLORS } from '../plot.js';
import { drawSkyPlot } from '../skyplot.js';
import { sampleRate } from '../audio.js';
import { km, deg, dur, hz, signed, local, MODEL } from '../format.js';
import { look, doppler, pathLoss } from '../../core/frames.js';
import { samplePass, compass } from '../../core/passes.js';
import { passCalendar } from '../../core/calendar.js';
import { DEG } from '../../core/const.js';

const hms = (ms) => new Date(ms).toISOString().slice(11, 19);
const dayOf = (ms) => new Date(ms).toISOString().slice(5, 10);
const localDate = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) // with its date: near midnight UTC it is often another day;
const CLIP = 8; // seconds of sound for a whole pass
const PITCH = 700, SWING = 350;

export default {
  id: 'pass',
  group: 'Radio',
  prefix: 'pa', // URL keys: pa_*
  title: 'A pass over you',
  short: 'Pass',
  lead: 'When to go outside, where to point, and what to tune to. The pass shown is the one happening now, or the next one.',
  models: { simple: 'Kepler', full: 'Full', note: 'Press +1 d or +2 d, then compare when each says the satellite rises.' },
  cards: [
    { id: 'sky', title: 'Looking straight up (east is on the left)', span: 1, aspect: 1.12 },
    { id: 'doppler', title: 'Doppler shift through the pass', span: 1, aspect: 1.12 },
    { id: 'rise', title: 'Elevation and path loss', span: 2, aspect: 3.2 },
    { id: 'list', title: 'Passes over the next three days', span: 2, kind: 'html' },
  ],
  explore: [
    ['Ride along on the highest ISS pass of the next three days, and watch the frequency plunge as it goes over.', { sat: 'iss', pass: 'high' }],
    ['Now a low one, skimming the horizon. Everything about it is gentler.', { sat: 'iss', pass: 'low' }],
    ['Hear a satellite that no longer speaks: NOAA-15 going over, as a tone under Listen.', { sat: 'noaa15', pass: 'high' }],
    ['Trust plain Kepler for two days, then see when it says to go outside.', { sat: 'iss', pa_mdl: 's', dt: '172800' }],
    ['Put some trees round your station and see which passes survive.', { sat: 'iss', pa_mask: '20' }],
    ['Paste fresh elements for a real satellite, then go outside and catch it.'],
  ],

  init(shell, st) {
    this.shell = shell;
    const m = shell.mission, c = shell.controlsEl, up = () => shell.update();
    this.mask = getNum(st, 'pa_mask', 0, 0, 40);
    this.sat = m.satelliteControl(up);
    c.append(this.sat, m.pasteControl(() => { this.sat.refresh(); up(); }));
    c.append(slider('Ignore below', this.mask, { min: 0, max: 40, step: 1, fmt: (v) => `${v}°`, onInput: (v) => { this.mask = v; up(); }, hint: 'Hills, trees and houses hide the lowest part of the sky.' }));
    this.along = slider('Move through this pass', 0, { min: 0, max: 100, step: 0.5, fmt: (v) => `${Math.round(v)} %`, onInput: (v) => {
      const p = this.pass; if (p) shell.clock.seek(p.rise + (p.set - p.rise) * Math.min(0.999, v / 100));
    } });
    c.append(this.along);
    c.append(el('div', { class: 'ctl-group' }, m.stationControls(up)));
    this.sampleKey = null;
  },

  compute() {
    const { mission: m, clock } = this.shell, ms = clock.ms, names = this.model === 's' ? ['simple', 'full'] : ['full', 'simple'];
    this.ms = ms;
    this.names = names;
    this.passes = m.passes(names[0], this.mask * DEG);
    this.pass = this.passes.find((p) => p.set > ms) ?? null;
    const [a, b] = names.map((w) => m.orbit.at(ms, w));
    this.now = a;
    this.seen = look(m.station, a.r, a.v, ms); this.seenOther = look(m.station, b.r, b.v, ms);
    this.up = Boolean(this.pass && ms >= this.pass.rise);
    if (this.pass !== this.sampleKey) { // a new pass, or new settings: both make a new object
      this.sampleKey = this.pass;
      [this.run, this.ghost] = this.pass ? names.map((w) => samplePass((t) => m.orbit.at(t, w), m.station, this.pass)) : [null, null];
      // the same pass as the other model sees it: the one whose peak is nearest
      const twin = this.pass && m.passes(names[1], this.mask * DEG).reduce((best, p) => (!best || Math.abs(p.peak - this.pass.peak) < Math.abs(best.peak - this.pass.peak) ? p : best), null);
      this.twin = twin && (Math.abs(twin.peak - this.pass.peak) < 1.5e6 || (twin.rise < this.pass.set && twin.set > this.pass.rise)) ? twin : null;
    }
    this.along.setDisabled(!this.pass);
    this.along.set(this.up ? (100 * (ms - this.pass.rise)) / (this.pass.set - this.pass.rise) : 0);
  },

  /** Kepler's rise time less the full model's, in s, or null if it misses the pass. */
  late() {
    if (!this.pass || !this.twin || this.pass.openStart || this.twin.openStart) return null;
    const [k, f] = this.model === 's' ? [this.pass, this.twin] : [this.twin, this.pass];
    return (k.rise - f.rise) / 1000;
  },

  draw(id, P) {
    if (id === 'list') return this.drawList(P);
    const tone = this.model === 's' ? [COLORS.red, COLORS.orange] : [COLORS.blue, COLORS.gray];
    const p = this.pass, r = this.run, g = this.ghost;
    if (id === 'sky') {
      const dots = [];
      if (p) {
        if (!p.openStart) dots.push({ az: p.riseAz, el: this.mask * DEG, color: tone[0], r: 3.5, label: `rises ${hms(p.rise).slice(0, 5)}` });
        if (!p.openEnd) dots.push({ az: p.setAz, el: this.mask * DEG, color: tone[0], r: 3.5, label: `sets ${hms(p.set).slice(0, 5)}` });
        if (this.seenOther.el > 0 && this.up) dots.push({ ...this.seenOther, color: tone[1], hollow: true, r: 5 });
        if (this.up) dots.push({ ...this.seen, color: COLORS.red, r: 6 });
      }
      drawSkyPlot(P.canvas, { paths: p ? [{ ...g, color: tone[1], dash: [4, 4], width: 1.4 }, { ...r, color: tone[0] }] : [], dots, mask: this.mask });
      return undefined;
    }
    if (!p) { P.begin({ x: [0, 1], y: [0, 1], xTicks: [], yTicks: [] }); P.text(0.5, 0.5, 'No pass in the next three days', { align: 'center', color: COLORS.ink2 }); return undefined; }
    const long = p.set - p.rise > 2.4 * 3600000, unit = long ? 3600000 : 60000, x = r.t.map((t) => (t - p.rise) / unit), end = x[x.length - 1], here = (this.ms - p.rise) / unit;
    const xLabel = `${long ? 'hours' : 'minutes'} since ${p.openStart ? 'the start of the list' : 'it rose'}`;
    if (id === 'doppler') {
      const f = this.shell.mission.info.f, a = r.rate.map((v) => doppler(f, v)), b = g.rate.map((v) => doppler(f, v));
      const peak = Math.max(5, ...a.map(Math.abs), ...b.map(Math.abs)) * 1.1, kilo = peak > 1500 ? 1000 : 1;
      P.begin({ x: [0, end], y: [-peak / kilo, peak / kilo], xLabel, yLabel: `shift (${kilo > 1 ? 'kHz' : 'Hz'})` });
      P.hline(0, { dash: null });
      P.line(x, b.map((v) => v / kilo), { color: tone[1], width: 1.3, dash: [5, 4] });
      P.line(x, a.map((v) => v / kilo), { color: tone[0], width: 2.4 });
      P.vline((p.peak - p.rise) / unit, { color: COLORS.ink2, label: 'highest' });
      if (this.up) { P.vline(here, { color: COLORS.red, dash: null }); P.points([here], [doppler(f, this.seen.rate) / kilo], { color: COLORS.red, r: 4.5 }); }
    } else {
      const f = this.shell.mission.info.f, L = r.range.map((d) => pathLoss(d, f)), lo = Math.floor(Math.min(...L) - 1), hi = Math.ceil(Math.max(...L) + 1);
      const S = (v) => 90 * (hi - v) / (hi - lo); // loss on the elevation axis, upside down: up is better
      P.begin({ x: [0, end], y: [0, 90], xLabel, yLabel: 'elevation (degrees)', yTicks: [0, 30, 60, 90], padRight: 64 });
      P.line(x, g.el.map((v) => (v > 0 ? v / DEG : NaN)), { color: tone[1], width: 1.3, dash: [5, 4] });
      P.line(x, r.el.map((v) => v / DEG), { color: tone[0], width: 2.4 });
      P.line(x, L.map(S), { color: COLORS.green, width: 1.8 });
      if (this.mask) P.hline(this.mask, { color: COLORS.red });
      if (this.up) { P.vline(here, { color: COLORS.red, dash: null }); P.points([here, here], [this.seen.el / DEG, S(pathLoss(this.seen.range, f))], { color: COLORS.red, r: 4 }); }
      P.legend([{ label: 'elevation', color: tone[0] }, { label: 'path loss (right)', color: COLORS.green }], { corner: 'tr' });
      P.end();
      for (const e of [0, 45, 90]) P.text(end, e, `${(hi - (e / 90) * (hi - lo)).toFixed(0)} dB`, { dx: 8, color: COLORS.green });
    }
    return undefined;
  },

  drawList(box) {
    const key = [this.passes[0]?.rise, this.passes.length, this.passes.indexOf(this.pass), this.mask, this.model, this.shell.mission.info.name].join('|');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    if (!this.passes.length) { box.replaceChildren(el('p', { class: 'hint', text: 'It never rises here in the next three days. Try another station, or lower “Ignore below”.' })); return; }
    const row = (p) => {
      const go = el('button', { type: 'button', class: 'btn btn-small btn-quiet', text: 'Show', 'aria-label': `Show the pass rising ${dayOf(p.rise)} ${hms(p.rise)} UTC` });
      go.addEventListener('click', () => this.shell.clock.seek(p.rise));
      return el('tr', { class: p === this.pass ? 'is-on' : '' }, el('td', {}, go),
        el('td', { text: p.openStart ? 'already up' : `${dayOf(p.rise)} ${hms(p.rise)}` }), el('td', { text: p.openStart ? '' : localDate(p.rise) }),
        el('td', { class: 'num', text: p.openStart && p.openEnd ? 'all the time' : dur((p.set - p.rise) / 1000) }), el('td', { class: 'num', text: deg(p.maxEl, 0) }),
        el('td', { text: p.openStart && p.openEnd ? compass(p.peakAz) : `${compass(p.riseAz)} → ${compass(p.peakAz)} → ${compass(p.setAz)}` }), el('td', { text: p.lit ? 'yes' : '' }));
    };
    const cal = this.pass && !this.pass.openStart && !this.pass.openEnd ? el('button', { type: 'button', class: 'btn btn-small btn-quiet', id: 'to-calendar', text: 'Add the marked pass to your calendar' }) : null;
    cal?.addEventListener('click', () => this.toCalendar());
    box.replaceChildren(el('div', { class: 'table-wrap pass-list' }, el('table', { class: 'sys-table' },
      el('thead', {}, el('tr', {}, ...['Go to', 'Rises (UTC)', 'On your clock', 'Lasts', 'Peak', 'Path', 'Sunlit, dark sky'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...this.passes.map(row)))), ...(cal ? [el('div', { class: 'row' }, cal)] : []),
    el('p', { class: 'hint', text: '“On your clock” is this device’s time zone, whatever station you chose. “Sunlit, dark sky” means it is lit while you are in the dark, at its highest: the ISS is easy to see then, the others are faint.' }));
  },

  /** The pass on show as a calendar file, with a reminder ten minutes before. */
  toCalendar() {
    const { mission: m } = this.shell, p = this.pass, silent = m.info.status === 'retired', rate = (t) => { const s = m.orbit.at(t, this.names[0]); return look(m.station, s.r, s.v, t).rate; };
    const notes = [silent && `It has sent nothing since ${m.info.since}.`, m.info.status === 'example' && 'An invented orbit, not a real satellite.', m.stale].filter(Boolean);
    download(`${m.info.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'satellite'}-pass.ics`, passCalendar({ name: m.info.name, pass: p, f: silent ? null : m.info.f, rates: [p.rise, p.peak, p.set].map(rate), lat: m.lat, lon: m.lon, notes, now: Date.now() }), 'text/calendar');
  },

  modelError() {
    const s = this.late();
    return { label: 'Kepler’s rise time', value: s === null ? (this.pass && !this.twin ? 'misses this pass' : 'no rise to compare') : `${Math.abs(s) < 60 ? `${Math.abs(s).toFixed(0)} s` : dur(Math.abs(s))} ${s < 0 ? 'early' : 'late'}` };
  },

  readouts() {
    const { mission: m } = this.shell, f = m.info.f, p = this.pass, out = [];
    if (p && !this.up) out.push({ label: 'Rises in', value: dur((p.rise - this.ms) / 1000) });
    if (this.up && !p.openEnd) out.push({ label: 'Sets in', value: dur((p.set - this.ms) / 1000) });
    if (p) {
      if (!p.openStart) out.push({ label: 'Rise, UTC', value: `${hms(p.rise)} in the ${compass(p.riseAz)}` });
      out.push({ label: 'Highest', value: `${deg(p.maxEl)} in the ${compass(p.peakAz)}` });
      if (!p.openEnd) out.push({ label: 'Set, UTC', value: `${hms(p.set)} in the ${compass(p.setAz)}` });
      if (!p.openStart && !p.openEnd && local(p.rise)) out.push({ label: 'On your clock', value: `${local(p.rise)} to ${local(p.set, p.set - p.rise > 2.4 * 3600000)}`, note: 'this device’s time zone, whatever station you chose' });
    } else out.push({ warn: 'No pass in the next three days from this station.' });
    if (this.up) {
      const d = doppler(f, this.seen.rate);
      out.push(
        { label: 'Point to', value: `${deg(this.seen.az, 0)}, ${deg(this.seen.el, 0)} up` },
        { label: 'Range', value: km(this.seen.range) },
        { label: 'Doppler now', value: signed(hz(d), d) },
        { label: 'Tune to', value: `${((f + d) / 1e6).toFixed(4)} MHz` },
        { label: 'Path loss', value: `${pathLoss(this.seen.range, f).toFixed(1)} dB` },
      );
    }
    if (this.run) {
      const d = this.run.rate.map((v) => doppler(f, v)), L = this.run.range.map((v) => pathLoss(v, f));
      out.push({ label: 'Doppler, start to end', value: `${signed(hz(d[0]), d[0])} to ${signed(hz(d[d.length - 1]), d[d.length - 1])}` }, { label: 'Path loss varies by', value: `${(Math.max(...L) - Math.min(...L)).toFixed(1)} dB` });
    }
    if (m.info.status === 'retired') out.push({ warn: `The pass is real, but ${m.info.name} has sent nothing since ${m.info.since}.` });
    if (m.info.status === 'example') out.push({ warn: 'An invented, typical orbit, not a real satellite.' });
    if (m.stale) out.push({ warn: m.stale });
    return out;
  },

  get listen() { return this.run ? [{ label: 'The pass, in 8 seconds', make: () => this.clip() }] : []; },
  get listenNote() { return 'A steady tone, shifted the way the signal would be. The slide is scaled to fit your hearing, and it is louder when the satellite is closer.'; },

  /** The carrier as a tone: pitch follows the Doppler, loudness follows 1/range. */
  clip() {
    const fs = sampleRate(), n = Math.round(CLIP * fs), out = new Float32Array(n), r = this.run, N = r.t.length - 1, near = Math.min(...r.range), top = Math.max(0.05, ...r.rate.map(Math.abs));
    let ph = 0;
    for (let k = 0; k < n; k++) {
      const x = (k / n) * N, j = Math.min(N - 1, Math.floor(x)), u = x - j, mix = (a) => a[j] + u * (a[j + 1] - a[j]);
      ph += (2 * Math.PI * (PITCH - (SWING * mix(r.rate)) / top)) / fs;
      out[k] = 0.3 * (near / mix(r.range)) * Math.min(1, k / 2000, (n - k) / 2000) * Math.sin(ph);
    }
    return out;
  },

  status() { return `${this.shell.mission.info.name} · ${MODEL[this.now.used]} · ${this.passes.length} pass${this.passes.length === 1 ? '' : 'es'} in three days`; },
  getState() { return { pa_mask: this.mask }; },

  /** The pass on show, finely sampled: enough to drive a rotator or correct a recording. */
  csv() {
    const r = this.run ?? { t: [], az: [], el: [], range: [], rate: [] }, f = this.shell.mission.info.f;
    return toCsv({ time_utc: r.t.map((t) => new Date(t).toISOString()), azimuth_deg: r.az.map((v) => v / DEG), elevation_deg: r.el.map((v) => v / DEG), range_km: r.range, range_rate_km_s: r.rate,
      doppler_Hz: r.rate.map((v) => doppler(f, v)), receive_MHz: r.rate.map((v) => ((f + doppler(f, v)) / 1e6).toFixed(6)), path_loss_dB: r.range.map((v) => pathLoss(v, f)) });
  },
};
