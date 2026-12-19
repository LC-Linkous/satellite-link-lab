// The mission: which satellite, and where you are listening from. Every tab shares one, so a
// satellite picked or designed on one tab is the satellite on all of them.
//
// Three kinds of orbit arrive here and leave as one thing, a core/propagate.js orbit:
//   a preset      URL: sat=iss
//   your own      URL: sat=own, plus the six elements and the epoch they hold at (te)
//   a pasted set  the same as your own once it is in a link: its elements, without SGP4's drag
//                 terms. A link has no room for the whole set, and the page says so.

import { FLEET, byId, elementText } from '../core/fleet.js';
import { parseElements } from '../core/elements-io.js';
import { createOrbit, sgp4At } from '../core/propagate.js';
import { findPasses } from '../core/passes.js';
import { period } from '../core/kepler.js';
import { DEG, RE, DAY, wrap } from '../core/const.js';
import { el, selectGrouped, slider } from './ui.js';
import { getNum, getStr, recall, remember } from './state.js';

/** URL keys, in the units people read: km and degrees. Order: key, element, scale, min, max. */
const KEYS = [['sma', 'a', 1, 6500, 60000], ['ecc', 'e', 1, 0, 0.9], ['inc', 'i', DEG, 0, 180], ['raan', 'raan', DEG, 0, 360], ['argp', 'argp', DEG, 0, 360], ['ma', 'M', DEG, 0, 360]];
export const MISSION_KEYS = ['sat', 'te', 'f', 'pol', 'lat', 'lon', ...KEYS.map((k) => k[0])];

export class Mission {
  constructor(state, clock) {
    this.clock = clock;
    // a link's station comes first, then the one last chosen in this browser. Whole degrees, as the
    // sliders promise, even if a link says more.
    if (state.lat === undefined && state.lon === undefined) {
      const [lat, lon] = (recall('station') ?? '').split(',');
      state = { ...state, lat, lon };
    }
    this.lat = Math.round(getNum(state, 'lat', 40, -90, 90));
    this.lon = Math.round(getNum(state, 'lon', -75, -180, 180));
    const id = getStr(state, 'sat', 'iss', [...FLEET.map((s) => s.id), 'own']);
    if (id !== 'own') return void this.pick(id);
    const orbit = { a: 7000, e: 0, i: 0.9, raan: 0, argp: 0, M: 0 };
    for (const [k, name, unit, lo, hi] of KEYS) orbit[name] = getNum(state, k, orbit[name] / unit, lo, hi) * unit;
    this.pick('own', { el: orbit, epochMs: getNum(state, 'te', clock.start / 1000, -315619200, 2682374400) * 1000, f: getNum(state, 'f', 437.8, 30, 10000) * 1e6, pol: getStr(state, 'pol', 'linear', ['linear', 'circular']) });
  }

  /** Choose a preset, or pass your own { el, epochMs } or a pasted { satrec, name }. */
  pick(id, own = null) {
    const prev = this.info;
    this.id = id;
    this.error = null;
    if (id === 'own') {
      this.info = { id, name: own?.name ?? 'Your orbit', f: own?.f ?? prev?.f ?? 437.8e6, signal: 'your choice', status: 'own', note: '', pol: own?.pol ?? prev?.pol ?? 'linear', mode: prev?.mode, rig: prev?.rig, eirp: prev?.eirp, eirpNote: 'Kept from the satellite before.' };
      this.build(own?.satrec ?? null, own?.el, own?.epochMs);
      return;
    }
    this.info = byId(id);
    this.build(parseElements(elementText(this.info)).satrec);
  }

  /**
   * For published elements, every model starts from the same place: SGP4's mean elements at the
   * clock's start. The simple model then drifts away from there as the clock runs, which is the
   * gap the lab is about. (Starting Kepler from a week-old epoch would hide it under old error.)
   */
  build(satrec, elements = null, epochMs = this.clock.start) {
    this.satrec = satrec;
    if (satrec) {
      const s = sgp4At(satrec, this.clock.start);
      if (s) { elements = s.mean; epochMs = this.clock.start; } else {
        this.error = 'SGP4 cannot reach this date from these elements, so the J2 model is used instead.';
        const e = sgp4At(satrec, this.elementsEpoch());
        elements = e.mean; epochMs = this.elementsEpoch(); satrec = null;
      }
    }
    this.orbit = createOrbit({ el: elements, epochMs, satrec });
    this.found = new Map(); // passes already worked out for this orbit
  }

  elementsEpoch() { return this.satrec ? Math.round((this.satrec.jdsatepoch + (this.satrec.jdsatepochF ?? 0) - 2440587.5) * 86400000) : null; }

  /** A warning if real elements are more than two weeks from the moment shown, or null. */
  get stale() {
    const ep = this.elementsEpoch();
    return ep && this.info.status !== 'example' && Math.abs(this.clock.ms - ep) > 14 * DAY * 1000 ? 'These elements are too old to trust for a real pass. Paste a fresh set.' : null;
  }

  /** The clock was restarted: published elements start afresh, your own orbit keeps its epoch. */
  restart() { if (this.satrec) this.build(this.satrec); }

  /**
   * Change one or more elements. The orbit becomes yours, starting from where the satellite is
   * now, so nothing on screen jumps except the thing you changed.
   */
  edit(change, which = 'full') {
    const now = this.orbit.at(this.clock.ms, which).el;
    this.pick('own', { el: { ...now, ...change }, epochMs: this.clock.ms, name: this.id === 'own' && !this.satrec ? this.info.name : 'Your orbit' });
  }

  /** You moved the station yourself, so it is the one to start from next time. Links do not count. */
  moveTo(lat, lon) {
    this.lat = lat; this.lon = lon;
    remember('station', `${lat},${lon}`);
  }

  get station() { return { lat: this.lat * DEG, lon: this.lon * DEG, h: 0 }; }
  /**
   * Passes over the station for three days from the start of the clock bar's day, for the 'full' or
   * 'simple' model. Worked out once, so a tab can ask on every frame. A pass already under way at
   * the start is followed back to its rise if that was in the last two hours.
   */
  passes(which = 'full', minEl = 0) {
    const t0 = this.clock.start + Math.floor(this.clock.offset / DAY) * DAY * 1000, key = [which, minEl, this.lat, this.lon, t0].join('|');
    if (!this.found.has(key)) {
      if (this.found.size > 8) this.found.clear();
      this.found.set(key, findPasses((t) => this.orbit.at(t, which), this.station, t0 - 7.2e6, t0 + 3 * DAY * 1000, { period: period(this.orbit.el.a), minEl }).filter((p) => p.set > t0));
    }
    return this.found.get(key);
  }

  get hitsEarth() { const { a, e } = this.orbit.el; return a * (1 - e) < RE; }

  getState() {
    const out = { sat: this.id, lat: this.lat, lon: this.lon };
    if (this.id === 'own') {
      for (const [k, name, unit] of KEYS) out[k] = String(+((['raan', 'argp', 'M'].includes(name) ? wrap(this.orbit.el[name]) : this.orbit.el[name]) / unit).toFixed(6));
      out.te = String(this.orbit.epochMs / 1000);
      out.pol = this.info.pol;
      out.f = String(+(this.info.f / 1e6).toFixed(6));
    }
    return out;
  }

  /** The satellite picker, for the top of a tab's panel. onChange runs after a new one is chosen. */
  satelliteControl(onChange) {
    const groups = new Map();
    for (const s of FLEET) { if (!groups.has(s.group)) groups.set(s.group, []); groups.get(s.group).push([s.id, s.name]); }
    const ctl = selectGrouped('Satellite', [...groups, ['Yours', [['own', this.id === 'own' ? this.info.name : 'Your own orbit']]]], this.id, (v) => {
      if (v === 'own') this.edit({}); else this.pick(v);
      ctl.refresh();
      onChange();
    });
    const note = el('p', { class: 'hint' });
    ctl.append(note);
    ctl.refresh = () => {
      ctl.input.value = this.id;
      ctl.input.querySelector('option[value=own]').textContent = this.id === 'own' ? this.info.name : 'Your own orbit';
      note.textContent = this.info.status === 'retired' ? `Retired ${this.info.since}. ${this.info.note} Still in orbit, no longer transmitting.` : this.info.note || 'Move any slider below to reshape it.';
    };
    ctl.refresh();
    return ctl;
  }

  /** Paste box for real elements. */
  pasteControl(onChange) {
    const box = el('textarea', { rows: 4, spellcheck: 'false', 'aria-label': 'Element set', placeholder: 'OMM JSON, or the two lines of a TLE' });
    const msg = el('p', { class: 'hint', role: 'status' });
    const use = el('button', { type: 'button', class: 'btn btn-small', text: 'Use these elements' });
    use.addEventListener('click', () => {
      const p = parseElements(box.value);
      if (p.error) { msg.textContent = p.error; msg.classList.add('is-error'); return; }
      this.pick('own', p);
      msg.classList.remove('is-error');
      msg.textContent = `Loaded ${p.name}. A share link keeps its orbit but not its drag terms.`;
      onChange();
    });
    return el('details', { class: 'ctl paste' }, el('summary', { text: 'Paste a real satellite' }),
      el('p', { class: 'hint' }, 'Copy a JSON element set from ', el('a', { href: 'https://celestrak.org/NORAD/elements/', target: '_blank', rel: 'noopener', text: 'CelesTrak' }), '. Nothing you paste leaves this page.'), box, use, msg);
  }

  /** Where you are listening from. Whole degrees: a share link should not give away an address. */
  stationControls(onChange) {
    const ns = (v, p, n) => `${Math.abs(v).toFixed(0)}° ${v < 0 ? n : p}`;
    const sliders = [
      slider('Station latitude', this.lat, { min: -90, max: 90, step: 1, fmt: (v) => ns(v, 'N', 'S'), onInput: (v) => { this.moveTo(v, this.lon); onChange(); } }),
      slider('Station longitude', this.lon, { min: -180, max: 180, step: 1, fmt: (v) => ns(v, 'E', 'W'), onInput: (v) => { this.moveTo(this.lat, v); onChange(); }, hint: 'Whole degrees, so a share link does not give away your address. This browser remembers it for next time.' }),
    ];
    this.sliders = sliders; // the ones on screen, whichever tab asked
    return navigator.geolocation ? [...sliders, this.locate(onChange)] : sliders;
  }

  /** Ask the browser where you are. Only whole degrees are kept, and nothing is sent anywhere. */
  locate(onChange) {
    const msg = el('p', { class: 'hint', role: 'status' }), b = el('button', { type: 'button', class: 'btn btn-small btn-quiet', text: 'Use my location' });
    const say = (text, bad = false) => { msg.textContent = text; msg.classList.toggle('is-error', bad); b.disabled = false; };
    b.addEventListener('click', () => {
      say('Asking your browser…'); b.disabled = true;
      navigator.geolocation.getCurrentPosition(({ coords: c }) => {
        this.moveTo(Math.round(c.latitude), Math.round(c.longitude));
        this.sliders[0].set(this.lat); this.sliders[1].set(this.lon);
        say('Set, to the nearest degree. Most passes will be within about ten seconds.');
        onChange();
      }, (e) => say(e.code === 1 ? 'Your browser did not allow it. Use the sliders instead.' : 'Your browser could not find out. Use the sliders instead.', true), { maximumAge: 3.6e6, timeout: 20000 });
    });
    return el('div', { class: 'ctl' }, el('div', {}, b), msg);
  }
}
