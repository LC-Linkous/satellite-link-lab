// Frames: the sky that stays put, the Earth that turns, and the patch of it you stand on.
//
// The inertial frame is SGP4's (TEME: z along the pole, x towards the equinox). Turning it by
// sidereal time gives the Earth-fixed frame. Polar motion is left out (metres), and UTC stands in
// for UT1, which can differ by up to 0.9 s: about 0.4 km at the equator.

import { RE, FLAT, OMEGA_E, C, DEG, TAU, DAY, wrap, dot, norm, sub } from './const.js';

const E2 = FLAT * (2 - FLAT);
export const julian = (ms) => ms / (DAY * 1000) + 2440587.5;

/** Greenwich mean sidereal time, rad (IAU 1982). */
export function gmst(ms) {
  const T = (julian(ms) - 2451545) / 36525;
  const s = 67310.54841 + (876600 * 3600 + 8640184.812866) * T + 0.093104 * T * T - 6.2e-6 * T ** 3;
  return wrap((s % DAY) / DAY * TAU);
}

/** Rotate about the pole: inertial → Earth-fixed for th = gmst, and back for −gmst. */
export const rotZ = ([x, y, z], th) => { const c = Math.cos(th), s = Math.sin(th); return [c * x + s * y, -s * x + c * y, z]; };
export const toEarth = (r, ms) => rotZ(r, gmst(ms));

/** Velocity seen from the turning Earth, in Earth-fixed axes. */
export function velocityToEarth(r, v, ms) {
  const th = gmst(ms), p = rotZ(r, th), q = rotZ(v, th);
  return [q[0] + OMEGA_E * p[1], q[1] - OMEGA_E * p[0], q[2]];
}

/** Latitude and longitude (rad) and height (km) → Earth-fixed position, on the WGS 84 ellipsoid. */
export function fromGeodetic(lat, lon, h = 0) {
  const s = Math.sin(lat), c = Math.cos(lat), N = RE / Math.sqrt(1 - E2 * s * s);
  return [(N + h) * c * Math.cos(lon), (N + h) * c * Math.sin(lon), (N * (1 - E2) + h) * s];
}

/** Earth-fixed position → latitude, longitude, height. */
export function toGeodetic([x, y, z]) {
  const p = Math.hypot(x, y), lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p * (1 - E2)), N = RE;
  for (let k = 0; k < 12; k++) {
    const s = Math.sin(lat);
    N = RE / Math.sqrt(1 - E2 * s * s);
    lat = Math.atan2(z + E2 * N * s, p);
  }
  const s = Math.sin(lat), c = Math.cos(lat);
  const h = Math.abs(c) > 1e-3 ? p / c - N : Math.abs(z) / Math.abs(s) - N * (1 - E2);
  return { lat, lon, h };
}

/**
 * What a station sees. station: { lat, lon, h } in rad and km; r and v are inertial.
 * Returns azimuth from north through east, elevation, range (km) and range rate (km/s, positive
 * when the satellite is going away).
 */
export function look(station, r, v, ms) {
  const { lat, lon, h = 0 } = station;
  const d = sub(toEarth(r, ms), fromGeodetic(lat, lon, h)), range = norm(d);
  const sa = Math.sin(lat), ca = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
  const east = -so * d[0] + co * d[1];
  const north = -sa * co * d[0] - sa * so * d[1] + ca * d[2];
  const up = ca * co * d[0] + ca * so * d[1] + sa * d[2];
  return { az: wrap(Math.atan2(east, north)), el: Math.asin(up / range), range, rate: dot(velocityToEarth(r, v, ms), d) / range };
}

/** Doppler shift, Hz, of a carrier f (Hz) from a range rate in km/s. */
export const doppler = (f, rate) => (-f * rate) / C;

/** Free-space path loss in dB: range in km, f in Hz. Same result as the RF lab's fspl(). */
export const pathLoss = (range, f) => 20 * Math.log10((4 * Math.PI * range * f) / C);

/** Angle at the Earth's centre from the point below a satellite to the edge of its view, rad. */
export const footprint = (r) => Math.acos(Math.min(1, RE / r));

/** Direction to the Sun, inertial unit vector. Low-precision almanac formula, good to about 0.01°. */
export function sunDirection(ms) {
  const n = julian(ms) - 2451545;
  const L = (280.46 + 0.9856474 * n) * DEG, g = (357.528 + 0.9856003 * n) * DEG;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, eps = (23.439 - 4e-7 * n) * DEG;
  return [Math.cos(lam), Math.cos(eps) * Math.sin(lam), Math.sin(eps) * Math.sin(lam)];
}

/** Is a satellite in sunlight? The Earth's shadow is taken as a cylinder. */
export function sunlit(r, ms) {
  const s = sunDirection(ms), along = dot(r, s);
  return along > 0 || Math.sqrt(Math.max(0, dot(r, r) - along * along)) > RE;
}
