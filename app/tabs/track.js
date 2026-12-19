// Ground track: the orbit laid out on a flat map. The orbit hardly moves; the Earth turns under
// it, so each lap lands farther west. That shift, and how high the inclination lets it climb,
// decide which passes you get.

import { slider, el } from '../ui.js';
import { getNum, getBool, toCsv } from '../state.js';
import { COLORS } from '../plot.js';
import { SKY } from '../globe.js';
import { WorldMap } from '../map.js';
import { km, deg, dur, latText, lonText, clock24, MODEL } from '../format.js';
import { period } from '../../core/kepler.js';
import { look } from '../../core/frames.js';
import { groundPoint, groundTrack, equatorCrossings, lapShift, footprintRing, subsolar, latitudeShare, latitudeLimit, groundRadius } from '../../core/track.js';
import { RE, DEG, DAY, norm, sub } from '../../core/const.js';

const BAND = 5;

export default {
  id: 'track',
  group: 'Orbit',
  prefix: 'tr', // URL keys: tr_*
  title: 'Ground track',
  short: 'Ground track',
  lead: 'The point under the satellite, drawn on the Earth as it turns. Each lap lands in a new place, and that decides when you get a pass.',
  models: { simple: 'Kepler', full: 'Full', note: 'Raise the laps to a day’s worth and compare the two tracks.' },
  cards: [
    { id: 'map', title: 'The track from now on (click to move your station)', span: 2, aspect: 2 },
    { id: 'cross', title: 'Northbound equator crossings, lap by lap', span: 1, aspect: 1.7 },
    { id: 'lats', title: 'Time spent at each latitude', span: 1, aspect: 1.7 },
  ],
  explore: [
    ['Follow the ISS for a day. Each lap lands a little farther west.', { sat: 'iss', tr_n: '15' }],
    ['Meteor-M2 4 keeps appointments: it crosses the equator at the same solar time on every lap.', { sat: 'meteor', tr_n: '14' }],
    ['A GPS orbit draws the same loop every day.', { sat: 'gps', tr_n: '4' }],
    ['Molniya’s track is the oddest of the lot. Look at where it slows down.', { sat: 'molniya', tr_n: '2' }],
    ['Click anywhere on the map to listen from there. Try a pole, or the middle of an ocean.'],
  ],

  init(shell, st) {
    this.shell = shell;
    const m = shell.mission, c = shell.controlsEl, up = () => shell.update();
    this.laps = getNum(st, 'tr_n', 3, 1, 16);
    this.night = getBool(st, 'tr_nt', true);
    this.bound = null;
    this.sat = m.satelliteControl(up);
    c.append(this.sat, m.pasteControl(() => { this.sat.refresh(); up(); }));
    c.append(slider('Laps to draw', this.laps, { min: 1, max: 16, step: 1, onInput: (v) => { this.laps = v; up(); }, hint: 'The ISS makes about 15½ in a day.' }));
    const box = el('input', { type: 'checkbox', checked: this.night });
    box.addEventListener('change', () => { this.night = box.checked; up(); });
    c.append(el('label', { class: 'check' }, box, el('span', { text: 'Show night' })));
    this.station = m.stationControls(up);
    c.append(el('div', { class: 'ctl-group' }, this.station));
  },

  compute() {
    const { mission: m, clock } = this.shell, ms = clock.ms, o = m.orbit, names = this.model === 's' ? ['simple', 'full'] : ['full', 'simple'];
    this.ms = ms;
    [this.now, this.other] = names.map((w) => o.at(ms, w));
    this.T = period(this.now.el.a);
    const span = this.laps * this.T, n = Math.min(2400, Math.round(this.laps * 150));
    [this.track, this.ghost] = names.map((w) => groundTrack((t) => o.at(t, w), ms, span, n));
    // the parts of the track your station can see
    this.heard = this.track.t.map((t) => { const s = o.at(t, names[0]); return look(m.station, s.r, s.v, t).el > 0; });
    [this.cross, this.crossGhost] = names.map((w) => equatorCrossings((t) => o.at(t, w), ms, this.T, this.laps + 1));
    this.gap = norm(sub(this.now.r, this.other.r));
    const end = ms + span * 1000;
    this.endGap = norm(sub(o.at(end, 'full').r, o.at(end, 'simple').r));
    this.share = latitudeShare(this.now.el, BAND);
    this.point = groundPoint(this.now.r, ms);
    this.seen = look(m.station, this.now.r, this.now.v, ms);
  },

  draw(id, P) {
    if (id === 'map') this.drawMap(P.canvas);
    else if (id === 'cross') this.drawCross(P);
    else this.drawLats(P);
  },

  drawMap(canvas) {
    const { mission: m } = this.shell;
    if (this.bound !== canvas) {
      this.bound = canvas;
      canvas.addEventListener('click', (e) => {
        const b = canvas.getBoundingClientRect();
        m.lon = Math.max(-180, Math.min(180, Math.round(((e.clientX - b.left) / b.width) * 360 - 180)));
        m.lat = Math.max(-90, Math.min(90, Math.round(90 - ((e.clientY - b.top) / b.height) * 180)));
        this.station[0].set(m.lat); this.station[1].set(m.lon);
        this.shell.update();
      });
    }
    const M = new WorldMap(canvas), tone = this.model === 's' ? [SKY.simple, SKY.full] : [SKY.full, SKY.simple];
    if (this.night) M.night(subsolar(this.ms));
    M.line(this.ghost.lat, this.ghost.lon, { color: tone[1], width: 1.2, dash: [5, 5], alpha: 0.7 });
    M.line(this.track.lat, this.track.lon, { color: tone[0], width: 2 });
    M.line(this.track.lat.map((v, k) => (this.heard[k] ? v : NaN)), this.track.lon, { color: SKY.station, width: 4 });
    const ring = footprintRing(this.now.r, this.ms);
    M.line(ring.map((p) => p[0]), ring.map((p) => p[1]), { color: tone[0], width: 1.2, alpha: 0.8 });
    const g = groundPoint(this.other.r, this.ms), here = [this.point.lat / DEG, this.point.lon / DEG];
    if (this.gap > 80) M.dot(g.lat / DEG, g.lon / DEG, { color: tone[1], hollow: true, label: this.model === 's' ? MODEL[this.other.used] : 'Kepler' });
    M.dot(m.lat, m.lon, { color: SKY.station, r: 4.5, label: 'You', below: true });
    M.dot(...here, { color: tone[0], r: 6, label: m.info.name.replace(/ \(.*/, '') });
    M.end();
  },

  drawCross(P) {
    const n = this.cross.length;
    P.begin({ x: [-180, 180], y: [Math.max(1, n) + 0.6, 0.4], xLabel: 'longitude', yLabel: 'lap', xTicks: [-180, -90, 0, 90, 180], xFmt: (v) => (v ? lonText(v, 0) : '0°'), yTicks: Array.from({ length: n }, (_, k) => k + 1).filter((k) => n <= 8 || k % 2 === 1) });
    P.vline(this.shell.mission.lon, { color: COLORS.green, dash: [3, 4] });
    for (let k = 1; k < n; k++) { const a = this.cross[k - 1].lon, b = this.cross[k].lon; if (Math.abs(b - a) < 180) P.segment(a, k, b, k + 1, { color: COLORS.grid, width: 1.5 }); }
    P.points(this.crossGhost.map((x) => x.lon), this.crossGhost.map((_, k) => k + 1), { color: COLORS.orange, r: 2.5, alpha: 0.6 });
    P.points(this.cross.map((x) => x.lon), this.cross.map((_, k) => k + 1), { color: COLORS.blue, r: 4.5 });
    this.cross.forEach((x, k) => P.text(x.lon, k + 1, clock24(x.solar), { dx: x.lon > 110 ? -9 : 9, align: x.lon > 110 ? 'right' : 'left', color: COLORS.ink2 }));
  },

  drawLats(P) {
    const hi = Math.max(...this.share), lat = this.shell.mission.lat;
    P.begin({ x: [-90, 90], y: [0, hi * 1.15], xLabel: 'latitude', yLabel: 'share of the time (%)', xTicks: [-90, -60, -30, 0, 30, 60, 90], xFmt: (v) => (v ? latText(v, 0) : '0°') });
    this.share.forEach((v, k) => { if (v) P.rect(-90 + k * BAND + 0.4, 0, -90 + (k + 1) * BAND - 0.4, v, { fill: COLORS.blue, alpha: 0.75 }); });
    P.vline(lat, { color: COLORS.green, dash: [3, 4], label: 'you' });
  },

  modelError() { return { label: 'Kepler is off by', value: this.gap < 10 ? `${this.gap.toFixed(1)} km` : km(this.gap), note: 'distance between the two satellites right now' }; },

  readouts() {
    const { mission: m } = this.shell, [a, b] = this.cross, lim = latitudeLimit(this.now.el.i), out = [];
    out.push(
      { label: 'Over', value: `${latText(this.point.lat / DEG)} ${lonText(this.point.lon / DEG)}` },
      { label: 'From your station', value: this.seen.el > 0 ? `${deg(this.seen.el)} up` : 'below the horizon' },
      { label: 'Period', value: dur(this.T) },
      { label: 'Laps a day', value: (DAY / this.T).toFixed(2) },
    );
    if (a && b) {
      const s = lapShift(a, b);
      out.push({ label: 'Each lap shifts', value: Math.abs(s) < 0.0005 ? 'hardly at all' : `${Math.abs(s / DEG).toFixed(1)}° ${s < 0 || s > 3.13 ? 'west' : 'east'}`, note: `${km(Math.abs(s) * RE)} along the equator` });
    }
    if (a) out.push({ label: 'Solar time, northbound', value: clock24(a.solar), note: 'mean local solar time where it next crosses the equator going north' });
    out.push(
      { label: 'Reaches latitude', value: `${deg(lim)} N and S` },
      { label: 'Can be seen out to', value: km(groundRadius(norm(this.now.r))), note: 'from the point below it, along the ground' },
      { label: 'Kepler, at the end of the track', value: `${km(this.endGap)} off` },
    );
    if (m.info.status === 'retired') out.push({ warn: `${m.info.name} is still up there, but has been silent since ${m.info.since}.` });
    if (m.info.status === 'example') out.push({ warn: 'An invented, typical orbit, not a real satellite.' });
    if (m.stale) out.push({ warn: m.stale });
    if (m.hitsEarth) out.push({ warn: 'This orbit goes through the Earth. Make it larger, or rounder, on the Elements tab.' });
    return out;
  },

  status() { return `${this.shell.mission.info.name} · ${MODEL[this.now.used]} · ${this.laps} laps`; },
  getState() { return { tr_n: this.laps, tr_nt: this.night ? '1' : '0' }; },
  csv() { return toCsv({ time_utc: this.track.t.map((t) => new Date(t).toISOString()), latitude_deg: this.track.lat, longitude_deg: this.track.lon, above_your_horizon: this.heard.map(Number) }); },
  destroy() { this.bound = null; },
};
