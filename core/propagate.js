// Where the satellite is at a later time, three ways, behind one interface:
//
//   kepler  the ellipse stays put and the satellite goes round it
//   j2      the same, with the orbit plane, perigee and timing drifting at the steady rates the
//           Earth's equatorial bulge causes. Drag, the Moon and the Sun are left out.
//   sgp4    the model published element sets are made for (vendor/satellite)
//
// createOrbit() hides which one is in use, so a tab asks for 'simple' or 'full' and a satellite
// with published elements gets SGP4 while one you designed yourself gets J2.

import { J2, RE, DAY, wrap } from './const.js';
import { elementsToState, meanMotion, axisFromMotion } from './kepler.js';
import { sgp4 } from '../vendor/satellite/index.js';

/** Steady drift caused by J2, in rad/s: of the node, of perigee, and extra mean motion. */
export function j2Rates({ a, e, i }) {
  const n = meanMotion(a), p = a * (1 - e * e), k = 1.5 * n * J2 * (RE / p) ** 2, c = Math.cos(i);
  return { raan: -k * c, argp: (k / 2) * (5 * c * c - 1), M: (k / 2) * Math.sqrt(1 - e * e) * (3 * c * c - 1) };
}

/** Elements `t` seconds later. model: 'kepler' | 'j2'. */
export function advance(el, t, model = 'j2') {
  const d = model === 'j2' ? j2Rates(el) : { raan: 0, argp: 0, M: 0 };
  return { ...el, raan: wrap(el.raan + d.raan * t), argp: wrap(el.argp + d.argp * t), M: wrap(el.M + (meanMotion(el.a) + d.M) * t) };
}

/** Milliseconds (UTC) of a satellite.js record's epoch. */
export const satrecEpochMs = (s) => Math.round((s.jdsatepoch + (s.jdsatepochF ?? 0) - 2440587.5) * DAY * 1000);

/** SGP4 at a UTC time in ms: { r, v, mean } in km and km/s, or null where the model gives up. */
export function sgp4At(satrec, ms) {
  const out = sgp4(satrec, (ms - satrecEpochMs(satrec)) / 60000);
  const r = out?.position, v = out?.velocity, m = out?.meanElements;
  if (!r || !v || !Number.isFinite(r.x)) return null;
  return {
    r: [r.x, r.y, r.z], v: [v.x, v.y, v.z],
    mean: { a: axisFromMotion(m.nm / 60), e: m.em, i: m.im, raan: wrap(m.Om), argp: wrap(m.om), M: wrap(m.mm) },
  };
}

/**
 * An orbit, from elements `el` that hold at `epochMs`, with an optional satellite.js record for
 * SGP4. at(ms, which) → { r, v, el, used }: `which` is 'simple' (Kepler) or 'full', `el` is the
 * ellipse to draw at that moment, and `used` names the model.
 */
export function createOrbit({ el, epochMs, satrec = null }) {
  return {
    el, epochMs, satrec,
    fullName: satrec ? 'sgp4' : 'j2',
    at(ms, which = 'full') {
      if (which === 'full' && satrec) {
        const s = sgp4At(satrec, ms);
        if (s) return { r: s.r, v: s.v, el: s.mean, used: 'sgp4' };
      }
      const used = which === 'simple' ? 'kepler' : 'j2';
      const now = advance(el, (ms - epochMs) / 1000, used);
      return { ...elementsToState(now), el: now, used };
    },
  };
}
