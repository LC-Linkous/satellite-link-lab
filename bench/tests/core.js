// The orbital core. Every expectation is a closed form, a published worked example (Vallado,
// Fundamentals of Astrodynamics and Applications), an identity, or a second route to the answer.

import * as K from '../../core/kepler.js';
import * as P from '../../core/propagate.js';
import * as F from '../../core/frames.js';
import { MU, RE, DEG, DAY, TAU, OMEGA_E, C, norm, sub, dot, cross, wrapPi } from '../../core/const.js';
import { parseElements } from '../../core/elements-io.js';
import { FLEET, elementText } from '../../core/fleet.js';
import { LAND } from '../../core/coast.js';
import { gstime } from '../../vendor/satellite/index.js';

const T0 = Date.UTC(2026, 11, 20);

export function keplerChecks(check, mark) {
  mark('kepler: anomalies');
  check('Vallado ex. 2-1: M = 235.4°, e = 0.4 → E', K.solveKepler(235.4 * DEG, 0.4).E / DEG + 360, 220.512074767522, 1e-12);
  let worst = 0, steps = 0;
  for (let e = 0; e < 0.995; e += 0.0199) for (let M = -3.14; M <= 3.14; M += 0.01) { const r = K.solveKepler(M, e); worst = Math.max(worst, Math.abs(r.E - e * Math.sin(r.E) - M)); steps = Math.max(steps, r.steps.length); }
  check('solver residual over the whole range of M and e', worst, 0, 1e-11);
  check('and it never needs many steps', steps < 20, true);
  check('E → ν → E', K.eccentricFromTrue(K.trueFromEccentric(1.2, 0.6), 0.6), 1.2, 1e-13);

  mark('kepler: states');
  // Vallado ex. 2-5. Angles are quoted to the hundredth or thousandth of a degree.
  const x = K.stateToElements([6524.834, 6862.875, 6448.296], [4.901327, 5.533756, -1.976341]);
  check('Vallado ex. 2-5: a', x.a, 36127.343, { abs: 0.5 });
  check('ex. 2-5: e', x.e, 0.832853, { abs: 2e-6 });
  check('ex. 2-5: i', x.i / DEG, 87.87, { abs: 0.005 });
  check('ex. 2-5: Ω', x.raan / DEG, 227.898, { abs: 0.005 });
  check('ex. 2-5: ω', x.argp / DEG, 53.38, { abs: 0.01 });
  check('ex. 2-5: ν', x.nu / DEG, 92.335, { abs: 0.005 });
  const el = { a: 12000, e: 0.3, i: 1.1, raan: 2.2, argp: 4.4, M: 5.5 }, s = K.elementsToState(el);
  const back = K.stateToElements(s.r, s.v);
  for (const k of Object.keys(el)) check(`elements → state → elements: ${k}`, back[k], el[k], 1e-10);
  check('vis-viva speed', norm(s.v), K.speedAt(norm(s.r), el.a), 1e-12);
  check('angular momentum = √(μ a (1 − e²))', norm(cross(s.r, s.v)), Math.sqrt(MU * el.a * (1 - el.e ** 2)), 1e-12);
  // the singular orbits: the angles are conventions, so compare the states they give back
  for (const [name, o] of [['circular', { ...el, e: 0 }], ['equatorial', { ...el, i: 0 }], ['circular and equatorial', { ...el, e: 0, i: 0 }], ['retrograde equatorial', { ...el, i: Math.PI }]]) {
    const a = K.elementsToState(o), q = K.stateToElements(a.r, a.v), b = K.elementsToState(q);
    check(`${name}: state survives the round trip (km)`, norm(sub(a.r, b.r)), 0, 1e-4);
    check(`${name}: flagged`, q.circular || q.equatorial, true);
  }
  check('geostationary radius gives one sidereal day', K.period(42164.17), TAU / OMEGA_E, 1e-6);
}

export function propagateChecks(check, mark) {
  mark('propagate: Kepler and J2');
  const el = { a: 7000, e: 0.05, i: 0.9, raan: 1, argp: 2, M: 3 }, o = P.createOrbit({ el, epochMs: T0 });
  const a = o.at(T0, 'simple'), b = o.at(T0 + 5e7, 'simple');
  const energy = (s) => dot(s.v, s.v) / 2 - MU / norm(s.r);
  check('Kepler keeps its energy', energy(b), energy(a), 1e-12);
  check('Kepler keeps its angular momentum vector', norm(sub(cross(a.r, a.v), cross(b.r, b.v))), 0, 1e-6);
  check('an orbit without published elements uses J2', o.at(T0).used === 'j2' && o.fullName === 'j2', true);
  const dt = 0.5, f = o.at(T0 + 1000 * dt, 'simple'), g = o.at(T0 - 1000 * dt, 'simple');
  check('velocity is the slope of position', norm(sub(f.r, g.r).map((x, k) => x / (2 * dt) - a.v[k])), 0, 1e-5);
  const sso = (h) => { let lo = Math.PI / 2, hi = Math.PI; const want = TAU / (365.2422 * DAY); for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (P.j2Rates({ a: RE + h, e: 0, i: m }).raan < want) lo = m; else hi = m; } return lo / DEG; };
  check('sun-synchronous inclination at 700 km', sso(700), 98.19, { abs: 0.02 });
  check('perigee stands still at the critical inclination', P.j2Rates({ a: 26560, e: 0.72, i: Math.acos(1 / Math.sqrt(5)) }).argp, 0, 1e-18);
}

export function sgp4Checks(check, mark) {
  mark('SGP4: published verification case');
  const t = parseElements('1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753\n2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667');
  for (const [min, r, v] of [[0, [7022.46529266, -1400.08296755, 0.03995155], [1.893841015, 6.405893759, 4.53480725]], [360, [-7154.03120202, -3783.17682504, -3536.19412294], [4.741887409, -4.151817765, -2.093935425]]]) {
    const s = P.sgp4At(t.satrec, t.epochMs + min * 60000);
    // our clock is in whole milliseconds, worth up to 4 m at orbital speed
    check(`00005 at ${min} min: position error (km)`, norm(sub(s.r, r)), 0, 0.005);
    check(`00005 at ${min} min: velocity error (km/s)`, norm(sub(s.v, v)), 0, 1e-5);
  }
  mark('SGP4: how wrong is the simple model?');
  const iss = parseElements(elementText(FLEET[0])), m = P.sgp4At(iss.satrec, T0).mean;
  const o = P.createOrbit({ el: m, epochMs: T0, satrec: iss.satrec }), noSat = P.createOrbit({ el: m, epochMs: T0 });
  const gap = (x, which, d) => norm(sub(x.at(T0 + d * DAY * 1000, which).r, o.at(T0 + d * DAY * 1000).r));
  check('ISS after a day: Kepler is hundreds of km off', gap(o, 'simple', 1) > 300, true);
  check('ISS after a day: J2 is tens at most', gap(noSat, 'full', 1) < 40, true);
  check('SGP4 is what a published orbit uses', o.at(T0).used === 'sgp4', true);
}

export function frameChecks(check, mark) {
  mark('frames: time and turning');
  check('Vallado ex. 3-5: GMST, 1992-08-20 12:14 UT1', F.gmst(Date.UTC(1992, 7, 20, 12, 14)) / DEG, 152.578787810, 1e-9);
  check('agrees with satellite.js', F.gmst(T0), gstime(F.julian(T0)), 1e-9);
  const st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 };
  for (const [lat, lon, h] of [[40, -75, 0], [-89.9, 10, 500], [0, 180, 35786], [90, 0, 400]]) {
    const g = F.toGeodetic(F.fromGeodetic(lat * DEG, lon * DEG, h));
    check(`geodetic round trip at ${lat}°, ${h} km: latitude`, g.lat / DEG, lat, { abs: 1e-9 });
    check(`height`, g.h, h, { abs: 1e-5 });
  }
  check('polar radius of the ellipsoid', F.fromGeodetic(Math.PI / 2, 0)[2], 6356.7523142, 1e-10);

  mark('frames: what a station sees');
  const up = F.rotZ(F.fromGeodetic(st.lat, st.lon, 400), -F.gmst(T0)), z = F.look(st, up, [0, 0, 0], T0);
  check('straight up is 90°', z.el / DEG, 90, { abs: 1e-5 });
  check('and as far away as it is high', z.range, 400, 1e-9);
  // a satellite parked over the station's own longitude on the equator (spherical-trig closed form)
  const eq = { lat: 0, lon: 0, h: 0 }, r = 42164.17, ang = 50 * DEG;
  const geo = F.rotZ([r * Math.cos(ang), r * Math.sin(ang), 0], -F.gmst(T0)), l = F.look(eq, geo, cross([0, 0, OMEGA_E], geo), T0);
  check('geostationary elevation from the equator', l.el, Math.atan2(Math.cos(ang) - RE / r, Math.sin(ang)), 1e-12);
  check('due east', l.az / DEG, 90, 1e-9);
  check('a geostationary satellite has no range rate', l.rate, 0, 1e-12);
  const iss = parseElements(elementText(FLEET[0])).satrec;
  let worst = 0;
  for (let k = 0; k < 200; k++) {
    const t = T0 + k * 433000, at = (q) => { const s = P.sgp4At(iss, q); return F.look(st, s.r, s.v, q); };
    worst = Math.max(worst, Math.abs(at(t).rate - (at(t + 500).range - at(t - 500).range)));
  }
  check('range rate is the slope of range (km/s)', worst, 0, 2e-4);
  check('horizon range at 400 km, √(r² − R²)', Math.sqrt((RE + 400) ** 2 - RE ** 2), RE * Math.tan(F.footprint(RE + 400)), 1e-12);

  mark('frames: radio and sunlight');
  check('path loss against 32.45 + 20 log km + 20 log MHz', F.pathLoss(1000, 437.8e6), 32.4477832 + 60 + 20 * Math.log10(437.8), 1e-8);
  check('coming towards you raises the pitch', F.doppler(1e8, -C / 1e6), 100, 1e-12);
  const dec = (ms) => Math.asin(F.sunDirection(ms)[2]) / DEG;
  check('Sun at the June solstice', dec(Date.UTC(2026, 5, 21, 8, 24)), 23.436, { abs: 0.01 });
  check('Sun at the March equinox', dec(Date.UTC(2026, 2, 20, 14, 46)), 0, 0.01);
  const sun = F.sunDirection(T0);
  check('noon side is lit', F.sunlit(sun.map((x) => x * 7000), T0), true);
  check('midnight side is not', F.sunlit(sun.map((x) => -x * 7000), T0), false);
  const side = [-sun[1], sun[0], 0], n = norm(side);
  check('over the terminator it is lit', F.sunlit(side.map((x) => (x / n) * 7000), T0), true);
}

export function ioChecks(check, mark) {
  mark('elements-io: the fleet');
  for (const s of FLEET) {
    const p = parseElements(elementText(s));
    check(`${s.id} loads`, !p.error, true);
    check(`${s.id} has a frequency and a status`, s.f > 1e6 && ['on', 'retired', 'example'].includes(s.status), true);
    check(`${s.id}: real satellites name their sources`, s.status === 'example' || s.source.length >= 2, true);
    check(`${s.id}: a retired one says since when`, s.status !== 'retired' || Boolean(s.since), true);
  }
  mark('elements-io: the two formats agree');
  const tle = parseElements(elementText(FLEET[0])), t = tle.satrec;
  const omm = { OBJECT_NAME: 'ISS', OBJECT_ID: '1998-067A', EPOCH: '2026-12-17T12:20:24.534240', MEAN_MOTION: 15.49907948, ECCENTRICITY: 0.0006962, INCLINATION: 51.6314, RA_OF_ASC_NODE: 112.751, ARG_OF_PERICENTER: 138.7436, MEAN_ANOMALY: 221.408, BSTAR: 8.459e-5, MEAN_MOTION_DOT: 4.36e-5, MEAN_MOTION_DDOT: 0, NORAD_CAT_ID: 25544 };
  const j = parseElements(JSON.stringify(omm));
  check('TLE and OMM give the same position a day later (km)', norm(sub(P.sgp4At(t, T0).r, P.sgp4At(j.satrec, T0).r)), 0, 0.02);
  check('a six-digit catalog number is fine', !parseElements(JSON.stringify([{ ...omm, NORAD_CAT_ID: 101400 }])).error, true);
  const strings = Object.fromEntries(Object.entries(omm).map(([k, v]) => [k, String(v)]));
  check('numbers sent as strings are fine', !parseElements(JSON.stringify(strings)).error, true);

  mark('elements-io: bad input is refused with a reason');
  const [l1, l2] = FLEET[0].tle;
  const bad = { empty: '', words: 'hello', 'broken JSON': '{"a":', 'wrong checksum': `${l1.slice(0, 68)}0\n${l2}`, 'short line': `${l1.slice(0, 60)}\n${l2}`, 'two satellites': `${l1}\n${FLEET[1].tle[1]}`,
    'no mean motion': JSON.stringify({ ...omm, MEAN_MOTION: null }), 'silly eccentricity': JSON.stringify({ ...omm, ECCENTRICITY: 1.5 }), 'no epoch': JSON.stringify({ ...omm, EPOCH: 'soon' }),
    'through the Earth': JSON.stringify({ ...omm, ECCENTRICITY: 0.4 }), 'huge paste': 'x'.repeat(30000), 'null list': '[null]', 'proto keys': '{"__proto__":{"MEAN_MOTION":15}}' };
  for (const [k, v] of Object.entries(bad)) { const p = parseElements(v); check(`${k}`, typeof p.error === 'string' && p.error.length > 10 && !p.satrec, true); }
  check('markup in a name stays inert text of sane length', parseElements(JSON.stringify({ ...omm, OBJECT_NAME: `<img src=x>${'a'.repeat(99)}` })).name.length <= 40, true);

  mark('coastline');
  const pts = LAND.flat();
  check('rings are closed and in range', LAND.every((r) => r.length % 2 === 0 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) && pts.every((v) => Math.abs(v) <= 5400), true);
  check('no side jumps across the map (degrees)', Math.max(...LAND.flatMap((r) => r.map((v, k) => (k > 1 && k % 2 === 0 && r[k + 1] > -900 ? Math.abs(v - r[k - 2]) / 10 : 0)))) < 60, true);
  // even-odd test of known places, the way the globe fills its land mask
  const onLand = (lon, lat) => [-360, 0, 360].reduce((odd, turn) => LAND.reduce((o, r) => { for (let k = 2; k < r.length; k += 2) { const x0 = r[k - 2] / 10 + turn, y0 = r[k - 1] / 10, x1 = r[k] / 10 + turn, y1 = r[k + 1] / 10; if ((y0 > lat) !== (y1 > lat) && lon < x0 + ((lat - y0) / (y1 - y0)) * (x1 - x0)) o = !o; } return o; }, odd), false);
  for (const [name, lon, lat, want] of [['Kansas', -98, 38, true], ['Chukotka, past the date line', -175, 66.5, true], ['Siberia, before it', 175, 67, true], ['the South Pole', 10, -89, true], ['the Barents Sea', 40, 73, false], ['the Coral Sea', 155, -16, false], ['mid-Pacific', -140, 0, false]]) check(`${name}: land?`, onLand(lon, lat), want);
  check('wrapPi is centred', wrapPi(3.5 * Math.PI), -Math.PI / 2, 1e-12);
}
