// Passes: when a satellite rises above a station's horizon, how high it gets, and when it sets.
//
// Stepping along and looking for a change of sign misses the pass that peeks over the horizon
// between two steps. So every peak and dip of elevation is found first, then refined, and only
// then is the curve searched for crossings.

import { look, sunDirection, sunlit, toEarth } from './frames.js';
import { DEG } from './const.js';

/** Maximum of f between a and b (ms), by golden-section search. sign −1 finds the minimum. */
function extremum(f, a, b, sign = 1) {
  const g = (Math.sqrt(5) - 1) / 2;
  let x = b - g * (b - a), y = a + g * (b - a), fx = sign * f(x), fy = sign * f(y);
  while (b - a > 20) {
    if (fx > fy) { b = y; y = x; fy = fx; x = b - g * (b - a); fx = sign * f(x); } else { a = x; x = y; fx = fy; y = a + g * (b - a); fy = sign * f(y); }
  }
  return (a + b) / 2;
}

/** How high the Sun is at a station, rad. Below −6° the sky is dark enough to see a satellite. */
export function sunHeight({ lat, lon }, ms) {
  const s = toEarth(sunDirection(ms), ms);
  return Math.asin(Math.cos(lat) * Math.cos(lon) * s[0] + Math.cos(lat) * Math.sin(lon) * s[1] + Math.sin(lat) * s[2]);
}

/**
 * Every pass that overlaps t0 … t1 (ms). at(ms) → { r, v }, inertial. period in s.
 * Each is { rise, set, peak (ms), maxEl, riseAz, peakAz, setAz (rad), lit }. If the satellite is
 * already up at t0, or still up at t1, openStart or openEnd is true and that time is the limit.
 * lit: at the peak it is in sunlight while the station is in the dark, so it could be seen.
 */
export function findPasses(at, station, t0, t1, { period, minEl = 0 } = {}) {
  const see = (t) => { const s = at(t); return look(station, s.r, s.v, t); };
  const h = (t) => see(t).el - minEl;
  const step = Math.min(120, Math.max(20, period / 90)) * 1000, n = Math.max(2, Math.ceil((t1 - t0) / step));
  const t = Array.from({ length: n + 1 }, (_, k) => t0 + ((t1 - t0) * k) / n), v = t.map(h);
  const pts = [[t[0], v[0]]];
  for (let k = 1; k < n; k++) {
    const sign = v[k] >= v[k - 1] && v[k] > v[k + 1] ? 1 : v[k] <= v[k - 1] && v[k] < v[k + 1] ? -1 : 0;
    // refine only where it could matter: a peak near or above the line, or a dip near it
    if (sign && Math.abs(v[k]) < 0.6 || sign === 1 && v[k] > 0) { const x = extremum(h, t[k - 1], t[k + 1], sign); pts.push([x, h(x)]); } else pts.push([t[k], v[k]]);
  }
  pts.push([t[n], v[n]]);
  const cross = (a, b, up) => { for (let k = 0; k < 40 && b - a > 1; k++) { const m = (a + b) / 2; if (h(m) > 0 === up) b = m; else a = m; } return (a + b) / 2; };
  const out = [];
  let cur = pts[0][1] > 0 ? { rise: pts[0][0], openStart: true, best: pts[0] } : null;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    if (a[1] <= 0 && b[1] > 0) cur = { rise: cross(a[0], b[0], true), openStart: false, best: b };
    if (cur && b[1] > cur.best[1]) cur.best = b;
    if (cur && b[1] <= 0) { out.push({ ...cur, set: cross(a[0], b[0], false), openEnd: false }); cur = null; }
  }
  if (cur) out.push({ ...cur, set: t1, openEnd: true });
  return out.map(({ best, ...p }) => {
    const peak = best[0], s = see(peak);
    return { ...p, peak, maxEl: s.el, riseAz: see(p.rise).az, peakAz: s.az, setAz: see(p.set).az, lit: sunlit(at(peak).r, peak) && sunHeight(station, peak) < -6 * DEG };
  });
}

/** Sample a pass: arrays of t (ms), az, el (rad), range (km) and rate (km/s). */
export function samplePass(at, station, pass, n = 240) {
  const out = { t: [], az: [], el: [], range: [], rate: [] };
  for (let k = 0; k <= n; k++) {
    const t = pass.rise + ((pass.set - pass.rise) * k) / n, s = at(t), l = look(station, s.r, s.v, t);
    out.t.push(t); out.az.push(l.az); out.el.push(l.el); out.range.push(l.range); out.rate.push(l.rate);
  }
  return out;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (az) => POINTS[Math.round(az / (22.5 * DEG)) % 16];
