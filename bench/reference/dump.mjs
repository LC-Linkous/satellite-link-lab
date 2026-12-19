// What the lab computes, for check.py to compare with independent code.
import { FLEET, elementText } from '../../core/fleet.js';
import { parseElements } from '../../core/elements-io.js';
import { sgp4At } from '../../core/propagate.js';
import { look, toEarth, toGeodetic, sunDirection } from '../../core/frames.js';
import { findPasses } from '../../core/passes.js';
import { period, axisFromMotion } from '../../core/kepler.js';
import { DEG } from '../../core/const.js';

const t0 = Date.UTC(2026, 11, 19), st = { lat: 40, lon: -75 }, out = [];
for (const s of FLEET.filter((x) => x.tle)) {
  const { satrec } = parseElements(elementText(s));
  for (let k = 0; k < 60; k++) {
    const ms = t0 + k * 4321000, p = sgp4At(satrec, ms), l = look({ lat: st.lat * DEG, lon: st.lon * DEG, h: 0 }, p.r, p.v, ms), g = toGeodetic(toEarth(p.r, ms));
    out.push({ id: s.id, tle: s.tle, ms, r: p.r, v: p.v, az: l.az / DEG, el: l.el / DEG, range: l.range, rate: l.rate, lat: g.lat / DEG, lon: g.lon / DEG, h: g.h, sun: sunDirection(ms) });
  }
}
const passes = FLEET.filter((x) => x.tle && x.id !== 'goes').map((s) => {
  const { satrec } = parseElements(elementText(s)), t1 = t0 + 3 * 86400000;
  const list = findPasses((ms) => sgp4At(satrec, ms), { lat: st.lat * DEG, lon: st.lon * DEG, h: 0 }, t0, t1, { period: period(axisFromMotion(satrec.no / 60)) });
  return { id: s.id, tle: s.tle, t0, t1, list: list.map((p) => ({ rise: p.rise, peak: p.peak, set: p.set, max: p.maxEl / DEG, open: p.openStart || p.openEnd })) };
});
console.log(JSON.stringify({ station: st, rows: out, passes }));
