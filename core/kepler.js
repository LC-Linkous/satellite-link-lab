// The two-body problem: the three anomalies, and the two ways of writing down an orbit.
//
// Elements are { a, e, i, raan, argp, M }: semi-major axis in km, the rest in radians except e.
// Only bound orbits (0 ≤ e < 1). At e = 0 perigee is undefined and at i = 0 the node is, so
// stateToElements() picks the usual conventions there (argp = 0, raan = 0) and says which it used.

import { MU, TAU, wrap, wrapPi, dot, cross, norm } from './const.js';

/** Kepler's equation M = E − e sin E, by Newton's method. Returns E, and the steps it took. */
export function solveKepler(M, e, tol = 1e-13) {
  const m = wrapPi(M);
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  const steps = [E];
  for (let k = 0; k < 60; k++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    steps.push(E);
    if (Math.abs(d) < tol) break;
  }
  return { E, steps };
}

export const trueFromEccentric = (E, e) => 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
export const eccentricFromTrue = (nu, e) => 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
export const meanFromEccentric = (E, e) => E - e * Math.sin(E);
export const trueFromMean = (M, e) => trueFromEccentric(solveKepler(M, e).E, e);

export const meanMotion = (a) => Math.sqrt(MU / a ** 3);       // rad/s
export const period = (a) => TAU / meanMotion(a);              // s
export const axisFromMotion = (n) => Math.cbrt(MU / (n * n));  // km
export const speedAt = (r, a) => Math.sqrt(MU * (2 / r - 1 / a)); // vis-viva, km/s

/** Unit vectors of the orbit plane: p towards perigee, q a quarter turn ahead, w the orbit normal. */
export function planeAxes({ i, raan, argp }) {
  const cO = Math.cos(raan), sO = Math.sin(raan), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(argp), sw = Math.sin(argp);
  return {
    p: [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si],
    q: [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si],
    w: [sO * si, -cO * si, ci],
    node: [cO, sO, 0],
  };
}

/** Elements → position (km) and velocity (km/s), inertial. */
export function elementsToState(el) {
  const { a, e } = el, { E } = solveKepler(el.M, e);
  const { p, q } = planeAxes(el);
  const b = Math.sqrt(1 - e * e), cE = Math.cos(E), sE = Math.sin(E);
  const x = a * (cE - e), y = a * b * sE;
  const k = (meanMotion(a) * a) / (1 - e * cE), vx = -k * sE, vy = k * b * cE;
  return { r: p.map((pk, j) => x * pk + y * q[j]), v: p.map((pk, j) => vx * pk + vy * q[j]) };
}

/** Position and velocity → elements. `circular` and `equatorial` flag the undefined angles. */
export function stateToElements(r, v, eps = 1e-9) {
  const R = norm(r), V2 = dot(v, v), h = cross(r, v), H = norm(h);
  const a = 1 / (2 / R - V2 / MU);
  const rv = dot(r, v);
  const ev = r.map((x, k) => ((V2 - MU / R) * x - rv * v[k]) / MU);
  const e = norm(ev);
  const i = Math.acos(Math.max(-1, Math.min(1, h[2] / H)));
  const n = [-h[1], h[0], 0], N = norm(n);
  const equatorial = N / H < eps, circular = e < eps;
  const raan = equatorial ? 0 : wrap(Math.atan2(n[1], n[0]));
  const what = h.map((x) => x / H);
  const nodeDir = equatorial ? [1, 0, 0] : n.map((x) => x / N);
  const ahead = cross(what, nodeDir); // a quarter turn past the node, in the plane
  const angle = (u) => Math.atan2(dot(u, ahead), dot(u, nodeDir));
  const argp = circular ? 0 : wrap(angle(ev));
  const nu = wrap(angle(r) - argp);
  const M = wrap(meanFromEccentric(eccentricFromTrue(nu, e), e));
  return { a, e, i, raan, argp, M, nu, circular, equatorial };
}
