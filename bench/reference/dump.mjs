// What the lab computes, for check.py to compare with independent code.
import { FLEET, elementText } from '../../core/fleet.js';
import { parseElements } from '../../core/elements-io.js';
import { sgp4At, j2Rates } from '../../core/propagate.js';
import { look, toEarth, toGeodetic, sunDirection } from '../../core/frames.js';
import { findPasses } from '../../core/passes.js';
import { period, axisFromMotion, elementsToState } from '../../core/kepler.js';
import { DEG } from '../../core/const.js';

const t0 = Date.UTC(2026, 11, 19), out = [];
// both hemispheres, near and at the poles, and both sides of the date line: each has its own way to go wrong
const STATIONS = [[40, -75], [-34, 18], [65, 25], [0, 180], [5, -180], [89, 0], [-90, 0]].map(([lat, lon]) => ({ lat, lon }));
const rad = (st) => ({ lat: st.lat * DEG, lon: st.lon * DEG, h: 0 });
for (const st of STATIONS) for (const s of FLEET.filter((x) => x.tle)) {
  const { satrec } = parseElements(elementText(s));
  for (let k = 0; k < 60; k++) {
    const ms = t0 + k * 4321000, p = sgp4At(satrec, ms), l = look(rad(st), p.r, p.v, ms), g = toGeodetic(toEarth(p.r, ms));
    out.push({ id: s.id, st, tle: s.tle, ms, r: p.r, v: p.v, az: l.az / DEG, el: l.el / DEG, range: l.range, rate: l.rate, lat: g.lat / DEG, lon: g.lon / DEG, h: g.h, sun: sunDirection(ms) });
  }
}
const passes = STATIONS.slice(0, 5).flatMap((st) => FLEET.filter((x) => x.tle && x.id !== 'goes').map((s) => {
  const { satrec } = parseElements(elementText(s)), t1 = t0 + 3 * 86400000;
  const list = findPasses((ms) => sgp4At(satrec, ms), rad(st), t0, t1, { period: period(axisFromMotion(satrec.no / 60)) });
  return { id: s.id, st, tle: s.tle, t0, t1, list: list.map((p) => ({ rise: p.rise, peak: p.peak, set: p.set, max: p.maxEl / DEG, open: p.openStart || p.openEnd })) };
}));
// the steady J2 drift, to set against the motion itself, integrated with the bulge's pull
const drift = [[7200, 0.01, 98.7], [7000, 0.05, 51.6], [26560, 0.72, 63.4], [26560, 0.01, 55], [8000, 0.1, 10]].map(([a, e, deg]) => {
  const el = { a, e, i: deg * DEG, raan: 1, argp: 2, M: 0.5 };
  return { el, rates: j2Rates(el), ...elementsToState(el) };
});
console.log(JSON.stringify({ rows: out, passes, drift }));
