// The path over the ground: where the satellite is overhead, and where it crosses the equator.
// `at(ms)` is any function giving { r } in the inertial frame, such as orbit.at.

import { toEarth, toGeodetic, gmst, rotZ, sunDirection, footprint } from './frames.js';
import { RE, DEG, TAU, wrap, wrapPi, norm } from './const.js';
import { trueFromMean } from './kepler.js';

/** The point below a satellite: { lat, lon } in rad, and its height in km. */
export const groundPoint = (r, ms) => toGeodetic(toEarth(r, ms));

/** Ground points from t0 for `span` seconds: arrays of time (ms), lat and lon (degrees). */
export function groundTrack(at, t0, span, n) {
  const out = { t: [], lat: [], lon: [] };
  for (let k = 0; k <= n; k++) {
    const t = t0 + (k / n) * span * 1000, g = groundPoint(at(t).r, t);
    out.t.push(t); out.lat.push(g.lat / DEG); out.lon.push(g.lon / DEG);
  }
  return out;
}

/** The next `count` northbound equator crossings: [{ t, lon, solar }], solar = mean local time, h. */
export function equatorCrossings(at, t0, T, count) {
  const out = [], step = (T * 1000) / 40, z = (t) => at(t).r[2];
  let a = t0, za = z(a);
  for (let k = 0; k < 40 * (count + 2) && out.length < count; k++) {
    const b = a + step, zb = z(b);
    if (za < 0 && zb >= 0) {
      let lo = a, hi = b;
      for (let j = 0; j < 32; j++) { const m = (lo + hi) / 2; if (z(m) < 0) lo = m; else hi = m; }
      const lon = groundPoint(at(hi).r, hi).lon;
      out.push({ t: hi, lon: lon / DEG, solar: solarTime(hi, lon) });
    }
    a = b; za = zb;
  }
  return out;
}

/** Mean solar time in hours at a longitude (rad): what a sundial would say, averaged over the year. */
export const solarTime = (ms, lon) => ((((ms / 3600000) % 24) + (lon / TAU) * 24) % 24 + 24) % 24;

/** Longitude step from one lap to the next, rad: how far the Earth, less the orbit's own drift, turns. */
export const lapShift = (a, b) => wrapPi((b.lon - a.lon) * DEG);

/** The edge of the region that can see a satellite at r, as [lat, lon] in degrees. */
export function footprintRing(r, ms, n = 120) {
  const g = toEarth(r, ms), R = norm(g), lat0 = Math.asin(g[2] / R), lon0 = Math.atan2(g[1], g[0]), rho = footprint(R);
  return Array.from({ length: n + 1 }, (_, k) => {
    const b = (k / n) * TAU, s = Math.sin(lat0) * Math.cos(rho) + Math.cos(lat0) * Math.sin(rho) * Math.cos(b);
    const lon = lon0 + Math.atan2(Math.sin(b) * Math.sin(rho) * Math.cos(lat0), Math.cos(rho) - Math.sin(lat0) * s);
    return [Math.asin(Math.max(-1, Math.min(1, s))) / DEG, wrapPi(lon) / DEG];
  });
}

/** Where the Sun is overhead: { lat, lon } in rad. */
export function subsolar(ms) {
  const s = rotZ(sunDirection(ms), gmst(ms));
  return { lat: Math.asin(s[2]), lon: Math.atan2(s[1], s[0]) };
}

/** Share of the time (percent) spent in each band of latitude. Bands are `width` degrees. */
export function latitudeShare(el, width = 5, n = 3600) {
  const bins = new Array(Math.round(180 / width)).fill(0);
  for (let k = 0; k < n; k++) {
    const u = el.argp + trueFromMean(((k + 0.5) / n) * TAU, el.e), lat = Math.asin(Math.sin(el.i) * Math.sin(u)) / DEG;
    bins[Math.min(bins.length - 1, Math.floor((lat + 90) / width))] += 100 / n;
  }
  return bins;
}

/** The farthest from the equator an orbit reaches, rad. */
export const latitudeLimit = (i) => Math.min(wrap(i), Math.PI - wrap(i));
export const groundRadius = (r) => RE * footprint(r);
