// Elements 3D: the six numbers that fix an orbit, on a globe you can turn.
//
// The picture is drawn in one of two frames. Fixed to the stars, the ellipse holds still and the
// Earth turns under it. Fixed to the Earth, the same motion becomes the path you would track with
// an antenna, and a geostationary orbit shrinks to a dot. Nothing about the satellite changes.

import { slider, segmented, el } from '../ui.js';
import { getNum, getStr, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { Scene, SKY, arc, bindView } from '../globe.js';
import { typeset } from '../tex.js';
import { km, deg, dur, hz, signed, latText, lonText, MODEL } from '../format.js';
import { planeAxes, period, trueFromMean } from '../../core/kepler.js';
import { j2Rates } from '../../core/propagate.js';
import { gmst, rotZ, toEarth, toGeodetic, look, doppler, pathLoss, footprint, sunDirection, sunlit } from '../../core/frames.js';
import { RE, DEG, DAY, TAU, norm, sub, wrap } from '../../core/const.js';

const ELEMENTS = [
  ['a', 'Size: semi-major axis a', 'full'], ['e', 'Shape: eccentricity e', 'full'], ['i', 'Tilt: inclination i', 'i'],
  ['raan', 'Swing: ascending node Ω', 'raan'], ['argp', 'Perigee direction ω', 'argp'], ['M', 'Where along it: mean anomaly M', 'nu'],
];

export default {
  id: 'elements',
  group: 'Orbit',
  prefix: 'el', // URL keys: el_*
  satKeys: ['el_z'], // a new satellite starts at the usual zoom
  title: 'Elements in 3D',
  short: 'Elements 3D',
  lead: 'Six numbers fix an orbit. Move one and see what it does, to the orbit and to the radio link.',
  models: { simple: 'Kepler', full: 'Full', note: 'Full adds the drift Kepler leaves out. Run the clock a day and watch the two satellites part.' },
  cards: [
    { id: 'globe', title: 'The orbit (drag to turn, scroll to zoom)', span: 2, aspect: 1.75 },
    { id: 'sky', title: 'Height above your horizon, this 24 hours', span: 1, aspect: 1.9 },
    { id: 'height', title: 'Altitude through one orbit', span: 1, aspect: 1.9 },
    { id: 'ways', title: 'The same orbit, written two ways', span: 2, kind: 'html' },
  ],
  explore: [
    ['Fixed to the Earth, the ISS winds a tangle round the globe. Press Play, then switch to the stars and watch it turn back into one loop.', { sat: 'iss', el_fr: 'e', rate: '300' }],
    ['See an orbit vanish. Fixed to the Earth, GOES-19 is only a dot.', { sat: 'goes', el_fr: 'e' }],
    ['Let a day go by and see how far plain Kepler has lost the ISS.', { sat: 'iss', el_mdl: 's', dt: '86400' }],
    ['Meet Molniya, which hangs over the north for hours and then dives round the south.', { sat: 'molniya', rate: '1800' }],
    ['Look up an old friend. NOAA-19 went silent in 2025 and is still up there.', { sat: 'noaa19' }],
    ['Tip the orbit over, stretch it, spin it round. Move any slider and the satellite is yours.'],
  ],

  init(shell, st) {
    this.shell = shell;
    const m = shell.mission, c = shell.controlsEl;
    this.frame = getStr(st, 'el_fr', 's', ['s', 'e']);
    this.angles = getBool(st, 'el_an', true);
    this.view = { az: getNum(st, 'el_az', NaN, -1e4, 1e4), el: getNum(st, 'el_el', 0.42, -1.57, 1.57), zoom: getNum(st, 'el_z', 1, 0.4, 8) };
    if (!Number.isFinite(this.view.az)) this.faceStation();
    this.active = null;
    this.bound = null;
    this.skyKey = null;

    const changed = () => { this.skyKey = null; this.sat.refresh(); shell.update(); };
    this.sat = m.satelliteControl(() => { this.active = null; this.view.zoom = 1; changed(); });
    c.append(this.sat, m.pasteControl(() => { this.view.zoom = 1; changed(); }));
    this.frameCtl = segmented('View fixed to', [['s', 'The stars'], ['e', 'The Earth']], this.frame, (v) => {
      // keep looking at the same side of the Earth when the frame changes
      const g = gmst(shell.clock.ms); this.view.az += v === 'e' ? g : -g; this.frame = v; shell.update();
    }, { cols: 2 });
    c.append(this.frameCtl);
    const show = el('input', { type: 'checkbox', checked: this.angles });
    show.addEventListener('change', () => { this.angles = show.checked; shell.update(); });
    c.append(el('label', { class: 'check' }, show, el('span', { text: 'Show the angles' })));

    const spec = {
      a: { min: Math.log10(6500), max: Math.log10(60000), step: 0.0002, fmt: (v) => km(10 ** v), get: (x) => Math.log10(x.a), put: (v) => ({ a: 10 ** v }) },
      e: { min: 0, max: 0.9, step: 0.001, fmt: (v) => (+v).toFixed(4), get: (x) => x.e, put: (v) => ({ e: v }) },
    };
    for (const k of ['i', 'raan', 'argp', 'M']) spec[k] = { min: 0, max: k === 'i' ? 180 : 360, step: 0.1, fmt: (v) => `${(+v).toFixed(1)}°`, get: (x) => x[k] / DEG, put: (v) => ({ [k]: v * DEG }) };
    this.sliders = {};
    for (const [k, label, tone] of ELEMENTS) {
      const s = spec[k];
      const ctl = slider(label, s.get(m.orbit.el), { ...s, onInput: (v) => { this.active = k; m.edit(s.put(v), this.model === 's' ? 'simple' : 'full'); this.skyKey = null; this.sat.refresh(); shell.update(); } });
      ctl.querySelector('label').prepend(el('span', { class: 'ctl-sw', style: `background:${SKY[tone]}`, 'aria-hidden': 'true' }));
      ctl.read = (x) => ctl.set(s.get(x));
      this.sliders[k] = ctl;
      c.append(ctl);
    }
    c.append(el('div', { class: 'ctl-group' }, m.stationControls(() => { this.skyKey = null; shell.update(); })));
  },

  faceStation() { // turn the camera so the station starts near the middle
    const ms = this.shell.clock.ms, lon = this.shell.mission.station.lon + (this.frame === 's' ? gmst(ms) : 0);
    this.view.az = -lon - Math.PI / 2 + 0.5;
  },

  compute() {
    const { mission: m, clock } = this.shell, ms = clock.ms, o = m.orbit;
    this.ms = ms;
    this.full = o.at(ms, 'full'); this.simple = o.at(ms, 'simple');
    this.now = this.model === 's' ? this.simple : this.full;
    this.other = this.model === 's' ? this.full : this.simple;
    this.gap = norm(sub(this.full.r, this.simple.r));
    this.seen = look(m.station, this.now.r, this.now.v, ms);
    this.seenOther = look(m.station, this.other.r, this.other.v, ms);
    this.T = period(this.now.el.a);
    this.nu = trueFromMean(this.now.el.M, this.now.el.e);
    for (const ctl of Object.values(this.sliders)) ctl.read(this.now.el); // the sliders follow the satellite
    this.computeSky();
  },

  /** Elevation through the 24 hours on the clock bar. Only redone when the day or the orbit changes. */
  computeSky() {
    const { mission: m, clock } = this.shell, day = Math.floor(clock.offset / DAY), key = `${day}|${clock.start}|${this.model}`;
    if (key === this.skyKey) return;
    this.skyKey = key;
    const t0 = clock.start + day * DAY * 1000, n = 1440, which = this.model === 's' ? ['simple', 'full'] : ['full', 'simple'];
    this.sky = { t0, hours: [], el: [], other: [] };
    for (let k = 0; k <= n; k++) {
      const t = t0 + (k * DAY * 1000) / n;
      this.sky.hours.push((k * 24) / n);
      which.forEach((w, j) => { const s = m.orbit.at(t, w); this.sky[j ? 'other' : 'el'].push(look(m.station, s.r, s.v, t).el / DEG); });
    }
    const list = m.passes(which[0], 0).filter((p) => p.rise < t0 + DAY * 1000); // the Pass tab's own list
    this.passes = list.length;
    this.always = list.length === 1 && list[0].rise <= t0 && list[0].set >= t0 + DAY * 1000;
  },

  draw(id, target) {
    if (id === 'globe') this.drawGlobe(target.canvas);
    else if (id === 'sky') this.drawSky(target);
    else if (id === 'height') this.drawHeight(target);
    else this.drawWays(target);
  },

  drawGlobe(canvas) {
    if (this.bound !== canvas) { this.bound = canvas; bindView(canvas, this.view, () => this.shell.update()); }
    const { mission: m } = this.shell, ms = this.ms, th = gmst(ms), stars = this.frame === 's';
    const W = (r) => (stars ? r : rotZ(r, th)); // inertial → the frame on screen
    const G = (r) => (stars ? rotZ(r, -th) : r); // Earth-fixed → the frame on screen
    const el = this.now.el, apo = el.a * (1 + el.e), scale = Math.max(RE * 1.38, apo);
    const S = new Scene(canvas, { az: this.view.az, el: this.view.el, span: (2.3 * scale) / this.view.zoom });
    const tone = this.model === 's' ? [SKY.simple, SKY.full] : [SKY.full, SKY.simple];

    const ellipse = (e) => { const { p, q } = planeAxes(e), b = Math.sqrt(1 - e.e ** 2); return Array.from({ length: 181 }, (_, k) => { const E = (k * TAU) / 180, x = e.a * (Math.cos(E) - e.e), y = e.a * b * Math.sin(E); return p.map((v, j) => v * x + q[j] * y); }); };
    if (stars) {
      S.path(Array.from({ length: 121 }, (_, k) => [scale * Math.cos((k * TAU) / 120), scale * Math.sin((k * TAU) / 120), 0]), { color: SKY.equator, width: 1, dash: [3, 5] });
      S.path(ellipse(this.other.el), { solid: true, color: tone[1], width: 1.2, dash: [5, 5], alpha: 0.6 });
      S.path(ellipse(el), { solid: true, color: tone[0], width: 2.2 });
      if (this.angles) this.drawAngles(S, el, scale);
    } else {
      // the path over the turning Earth: at least a day for high orbits, three laps for low ones
      const span = Math.max(3 * this.T, this.T > DAY / 6 ? DAY : 0), n = Math.min(1500, Math.ceil((span / this.T) * 120));
      const track = (which) => Array.from({ length: n + 1 }, (_, k) => { const t = ms + (k / n) * span * 1000; return toEarth(m.orbit.at(t, which).r, t); });
      S.path(track(this.model === 's' ? 'full' : 'simple'), { color: tone[1], width: 1.1, dash: [5, 5], alpha: 0.45 });
      S.path(track(this.model === 's' ? 'simple' : 'full'), { color: tone[0], width: 2 });
    }

    // footprint: everywhere on the ground that can see the satellite
    const u = this.now.r.map((x) => x / norm(this.now.r)), rho = footprint(norm(this.now.r));
    const side = Math.abs(u[2]) < 0.9 ? [-u[1], u[0], 0] : [0, -u[2], u[1]], sl = norm(side), e1 = side.map((x) => x / sl);
    const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
    S.path(Array.from({ length: 91 }, (_, k) => { const t = (k * TAU) / 90; return W(u.map((x, j) => RE * 1.002 * (Math.cos(rho) * x + Math.sin(rho) * (Math.cos(t) * e1[j] + Math.sin(t) * e2[j])))); }), { color: tone[0], width: 1.2, alpha: 0.75 });

    const st = G([Math.cos(m.station.lat) * Math.cos(m.station.lon), Math.cos(m.station.lat) * Math.sin(m.station.lon), Math.sin(m.station.lat)].map((x) => x * RE * 1.004));
    const up = this.seen.el > 0;
    if (up) S.path([st, W(this.now.r)], { color: SKY.link, width: 1.8 });
    S.dot(st, { color: SKY.station, r: 4, label: 'You', dy: 12 });
    if (this.gap * S.cam.s > 5) S.dot(W(this.other.r), { color: tone[1], r: 5, hollow: true, label: this.model === 's' ? MODEL[this.other.used] : 'Kepler' });
    S.dot(W(this.now.r), { color: tone[0], r: 5.5, ring: up, label: `${m.info.name.replace(/ \(.*/, '')}${up ? `, ${deg(this.seen.el, 0)} up` : ''}` });
    const sun = sunDirection(ms);
    S.render({ spin: stars ? th : 0, starSpin: stars ? 0 : -th, sun: W(sun) });
  },

  /** The angles Ω, i, ω and ν, with the one last touched drawn strongest. */
  drawAngles(S, el, scale) {
    const { p, w, node } = planeAxes(el), z = [0, 0, 1];
    const style = (k) => ({ width: this.active === k ? 3.2 : 1.6, alpha: this.active && this.active !== k ? 0.45 : 1 });
    const flat = Math.sin(el.i) < 0.02, round = el.e < 0.0005;
    const rad = Math.max(RE * 1.12, 0.42 * scale);
    const mid = (pts) => pts[Math.floor(pts.length / 2)];
    S.arrow([0, 0, 0], [1, 0, 0], scale * 1.08, { color: SKY.dim, width: 1, dash: [2, 4] });
    S.label([scale * 1.08, 0, 0], 'equinox', SKY.dim);
    if (!flat) {
      const R = el.a * (1 - el.e ** 2) / (1 + el.e * Math.cos(el.argp)); // the node itself lies here
      S.path([[0, 0, 0], node.map((x) => x * R)], { color: SKY.raan, width: 1.2, alpha: 0.8 });
      S.dot(node.map((x) => x * R), { color: SKY.raan, r: 3 });
      const a1 = arc([1, 0, 0], z, el.raan, rad); S.path(a1, { color: SKY.raan, ...style('raan') }).label(mid(a1), `Ω ${deg(el.raan, 0)}`, SKY.raan);
      // the tilt, measured a little way round from the node where the two planes have opened up
      const east = [-node[1], node[0], 0], a2 = arc(east, node, el.i, rad * 1.12);
      S.path([[0, 0, 0], east.map((x) => x * rad * 1.12)], { color: SKY.i, width: 1, alpha: 0.5 }).path(a2, { color: SKY.i, ...style('i') }).label(mid(a2), `i ${deg(el.i, 0)}`, SKY.i);
    }
    if (!round) {
      S.dot(p.map((x) => x * el.a * (1 - el.e)), { color: SKY.argp, r: 3, label: el.e > 0.02 ? 'perigee' : '' });
      if (!flat) { const a3 = arc(node, w, el.argp, rad * 1.24); S.path(a3, { color: SKY.argp, ...style('argp') }).label(mid(a3), `ω ${deg(el.argp, 0)}`, SKY.argp); }
      const a4 = arc(p, w, wrap(this.nu), rad * 1.36); S.path(a4, { color: SKY.nu, ...style('M') }).label(mid(a4), `ν ${deg(wrap(this.nu), 0)}`, SKY.nu);
    }
  },

  drawSky(P) {
    const s = this.sky, h = ((this.ms - s.t0) / 3600000);
    const lab = (v) => new Date(s.t0 + v * 3600000).toISOString().slice(11, 16);
    P.begin({ x: [0, 24], y: [-90, 90], xLabel: 'time (UTC)', yLabel: 'elevation (degrees)', yTicks: [-45, 0, 45, 90], xTicks: [0, 4, 8, 12, 16, 20, 24], xFmt: lab });
    P.rect(0, 0, 24, 90, { fill: COLORS.green, alpha: 0.08 });
    P.line(s.hours, s.other, { color: COLORS.gray, width: 1, dash: [4, 4], alpha: 0.7 });
    P.line(s.hours, s.el.map((v) => (v > 0 ? NaN : v)), { color: COLORS.blue, width: 1.2, alpha: 0.5 });
    P.line(s.hours, s.el.map((v, k) => (v > 0 || s.el[k + 1] > 0 || s.el[k - 1] > 0 ? v : NaN)), { color: COLORS.green, width: 2.4 });
    P.hline(0, { color: COLORS.ink2, dash: null });
    P.vline(h, { color: COLORS.red, dash: null });
    P.points([h], [this.seen.el / DEG], { color: COLORS.red, r: 4 });
    P.text(0.3, 80, 'above your horizon', { color: COLORS.green, bg: COLORS.labelBg });
  },

  drawHeight(P) {
    const { a, e, M } = this.now.el, n = 240, xs = [], ys = [];
    for (let k = 0; k <= n; k++) { const nu = trueFromMean((k * TAU) / n, e); xs.push((k / n) * this.T / 60); ys.push((a * (1 - e * e)) / (1 + e * Math.cos(nu)) - RE); }
    const lo = Math.min(...ys), hi = Math.max(...ys), pad = Math.max(50, 0.12 * (hi - lo));
    const hrs = this.T > 3 * 3600, sc = hrs ? 1 / 60 : 1;
    this.heightCurve = { xs, ys };
    P.begin({ x: [0, xs[n] * sc], y: [Math.min(0, lo - pad), hi + pad], xLabel: `time since perigee (${hrs ? 'hours' : 'minutes'})`, yLabel: 'altitude (km)', yFmt: (v) => v.toLocaleString('en-US'), padLeft: 68 });
    if (lo < 0) P.rect(0, Math.min(0, lo - pad), xs[n] * sc, 0, { fill: COLORS.red, alpha: 0.15 });
    P.line(xs.map((x) => x * sc), ys, { color: COLORS.blue, width: 2 });
    const x = (wrap(M) / TAU) * xs[n] * sc, y = (a * (1 - e * e)) / (1 + e * Math.cos(this.nu)) - RE;
    P.vline(x, { color: COLORS.red, dash: null });
    P.points([x], [y], { color: COLORS.red, r: 4 });
  },

  drawWays(box) {
    if (!box.dataset.built) {
      box.dataset.built = '1';
      this.cells = {};
      const row = (id, tex, name) => { const v = el('td'); this.cells[id] = v; return el('tr', {}, el('td', {}, typeset(tex)), el('td', { text: name }), v); };
      box.append(el('div', { class: 'two-ways' },
        el('div', {}, el('p', { class: 'ways-title', text: 'Six elements' }), el('p', { text: 'Five hold nearly still, and one counts round the orbit. That is why people publish these.' }),
          el('table', {}, el('tbody', {}, row('a', 'a', 'size'), row('e', 'e', 'shape'), row('i', 'i', 'tilt'), row('raan', '\\Omega', 'swing of the plane'), row('argp', '\\omega', 'perigee, from the node'), row('M', 'M', 'mean anomaly')))),
        el('div', {}, el('p', { class: 'ways-title', text: 'Position and velocity' }), el('p', { text: 'All six change every second, yet they say exactly the same thing. This is what the link needs.' }),
          el('table', {}, el('tbody', {}, ...['x', 'y', 'z'].map((k) => row(`r${k}`, k, 'position')), ...['x', 'y', 'z'].map((k) => row(`v${k}`, `\\dot ${k}`, 'velocity')))))));
    }
    const { el: x, r, v } = this.now, put = (k, t) => { this.cells[k].textContent = t; };
    put('a', `${x.a.toFixed(1)} km`); put('e', x.e.toFixed(6));
    for (const k of ['i', 'raan', 'argp', 'M']) put(k, deg(x[k], 2));
    ['x', 'y', 'z'].forEach((k, j) => { put(`r${k}`, `${r[j].toFixed(1)} km`); put(`v${k}`, `${v[j].toFixed(4)} km/s`); });
  },

  modelError() {
    const g = this.gap;
    return { label: 'Kepler is off by', value: g < 10 ? `${g.toFixed(1)} km` : km(g), note: `distance between the Kepler satellite and the ${MODEL[this.full.used]} one, right now` };
  },

  readouts() {
    const { mission: m } = this.shell, x = this.now.el, g = toGeodetic(toEarth(this.now.r, this.ms)), s = this.seen, f = m.info.f, up = s.el > 0, out = [];
    out.push(
      { label: 'Model in use', value: MODEL[this.now.used] },
      { label: 'Altitude now', value: km(g.h) },
      { label: 'Speed', value: `${norm(this.now.v).toFixed(2)} km/s` },
      { label: 'Over', value: `${latText(g.lat / DEG)} ${lonText(g.lon / DEG)}` },
      { label: 'Period', value: dur(this.T) },
      { label: 'Perigee × apogee', value: `${km(x.a * (1 - x.e) - RE).replace(' km', '')} × ${km(x.a * (1 + x.e) - RE)}` },
      { label: 'Plane drifts', value: `${signed((j2Rates(x).raan / DEG * DAY).toFixed(2), j2Rates(x).raan)}°/day`, note: 'how fast the bulge turns the orbit plane; +0.99 keeps pace with the Sun' },
      { label: 'In sunlight', value: sunlit(this.now.r, this.ms) ? 'yes' : 'no, in shadow' },
      { label: 'From your station', value: up ? `${deg(s.el)} up, bearing ${deg(s.az, 0)}` : 'below the horizon' },
      { label: 'Range', value: km(s.range) },
    );
    if (up) {
      const d = doppler(f, s.rate);
      out.push(
        { label: `Path loss at ${+(f / 1e6).toFixed(4)} MHz`, value: `${pathLoss(s.range, f).toFixed(1)} dB`, note: 'free space only: no antennas, atmosphere or pointing error yet' },
        { label: 'Doppler shift', value: signed(hz(d), d) },
      );
    }
    out.push({ label: 'Passes this 24 h', value: this.always ? 'always up' : String(this.passes) });
    if (m.info.status === 'retired') out.push({ warn: `${m.info.name} was retired on ${m.info.since}. It still flies over, but its ${m.info.signal} are gone: the path loss and Doppler are what you would have had.` });
    if (m.info.status === 'example') out.push({ warn: 'An invented, typical orbit, not a real satellite.' });
    if (m.hitsEarth) out.push({ warn: 'This orbit goes through the Earth. Make it larger, or rounder.' });
    else if (x.a * (1 - x.e) - RE < 160) out.push({ warn: 'Perigee is inside the atmosphere. Drag would end this orbit within hours or days, and no model here includes that.' });
    if (m.error) out.push({ warn: m.error });
    const ep = m.elementsEpoch();
    if (ep && m.info.status !== 'example') {
      const age = (this.ms - ep) / (DAY * 1000);
      out.push({ label: 'Elements are', value: `${Math.abs(age).toFixed(1)} days ${age < 0 ? 'ahead' : 'old'}`, note: new Date(ep).toISOString() });
    }
    if (m.stale) out.push({ warn: m.stale });
    return out;
  },

  status() { return `${this.shell.mission.info.name} · ${MODEL[this.now.used]}`; },

  getState() {
    return { el_fr: this.frame, el_an: this.angles ? '1' : '0', el_az: (((this.view.az % TAU) + TAU) % TAU).toFixed(3), el_el: this.view.el.toFixed(3), el_z: this.view.zoom.toFixed(3) };
  },

  /** The state over the 24 hours on the clock bar, one row a minute, in the model selected. */
  csv() {
    const { mission: m } = this.shell, which = this.model === 's' ? 'simple' : 'full', f = m.info.f;
    const col = { time_utc: [], x_km: [], y_km: [], z_km: [], vx_km_s: [], vy_km_s: [], vz_km_s: [], azimuth_deg: [], elevation_deg: [], range_km: [], doppler_Hz: [], path_loss_dB: [] };
    this.sky.hours.forEach((h) => {
      const t = this.sky.t0 + Math.round(h * 3600) * 1000, s = m.orbit.at(t, which), l = look(m.station, s.r, s.v, t);
      [new Date(t).toISOString(), ...s.r, ...s.v, l.az / DEG, l.el / DEG, l.range, doppler(f, l.rate), pathLoss(l.range, f)].forEach((v, k) => Object.values(col)[k].push(v));
    });
    return toCsv(col);
  },

  destroy() { this.bound = null; },
};
