// Passes, against geometry and against a brute-force search that cannot miss one.

import { findPasses, samplePass, sunHeight, compass } from '../../core/passes.js';
import { look, doppler } from '../../core/frames.js';
import { period } from '../../core/kepler.js';
import { createOrbit } from '../../core/propagate.js';
import { RE, DEG, DAY } from '../../core/const.js';
import { FLEET } from '../../core/fleet.js';
import { orbitOf } from './track.js';

const T0 = Date.UTC(2026, 11, 20), T1 = T0 + 2 * DAY * 1000, st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 };

export function passChecks(check, mark) {
  mark('passes: nothing missed');
  for (const id of ['iss', 'noaa15', 'molniya']) for (const minEl of [0, 10 * DEG]) {
    const o = orbitOf(id), at = (t) => o.at(t), el = (t) => { const s = o.at(t); return look(st, s.r, s.v, t).el; };
    const p = findPasses(at, st, T0, T1, { period: period(o.el.a), minEl });
    let n = el(T0) > minEl ? 1 : 0, was = n === 1;
    for (let t = T0; t <= T1; t += 4000) { const is = el(t) > minEl; if (is && !was) n++; was = is; }
    check(`${id} above ${minEl / DEG}°: as many as a search every 4 s`, p.length, n, 0);
    const edge = p.flatMap((x) => [x.openStart ? minEl : el(x.rise), x.openEnd ? minEl : el(x.set)]);
    check('it sits on the line at rise and set (degrees)', Math.max(...edge.map((v) => Math.abs(v - minEl))) / DEG, 0, 1e-3);
    check('in order, peak inside', p.every((x, k) => x.rise <= x.peak && x.peak <= x.set && (k === 0 || p[k - 1].set < x.rise)), true);
  }
  mark('passes: special cases');
  const g = orbitOf('goes'), gp = findPasses((t) => g.at(t), st, T0, T1, { period: period(g.el.a) });
  check('GOES-19: one pass, open at both ends', gp.length === 1 && gp[0].openStart && gp[0].openEnd, true);
  const low = createOrbit({ el: { a: RE + 400, e: 0, i: 5 * DEG, raan: 0, argp: 0, M: 0 }, epochMs: T0 });
  check('a 5° orbit at 400 km never reaches 40° N', findPasses((t) => low.at(t), st, T0, T1, { period: 5550 }).length, 0, 0);
  // straight overhead, Earth's spin aside: a round orbit crosses from horizon to horizon in T·acos(R/r)/π
  const a = RE + 800, polar = createOrbit({ el: { a, e: 0, i: Math.PI / 2, raan: 0, argp: 0, M: 0 }, epochMs: T0 }), pole = { lat: Math.PI / 2, lon: 0, h: RE - 6356.7523142 };
  const pp = findPasses((t) => polar.at(t, 'simple'), pole, T0, T0 + 6e6, { period: period(a) })[0];
  check('seen from the pole, a polar orbit goes straight overhead', pp.maxEl / DEG, 90, { abs: 0.05 });
  check('and the pass lasts T·acos(R/r)/π', (pp.set - pp.rise) / 1000, (period(a) * Math.acos(RE / a)) / Math.PI, 1e-5);

  mark('passes: Doppler and sky');
  const iss = orbitOf('iss'), p = findPasses((t) => iss.at(t), st, T0, T1, { period: period(iss.el.a) }).find((x) => x.maxEl > 50 * DEG);
  const s = samplePass((t) => iss.at(t), st, p), d = s.rate.map((v) => doppler(437.8e6, v));
  check('it arrives high and leaves low', d[0] > 9000 && d[d.length - 1] < -9000, true);
  check('falling all the way', d.every((v, k) => k === 0 || v < d[k - 1]), true);
  const c = d.findIndex((v) => v < 0), near = s.range.indexOf(Math.min(...s.range));
  check('zero shift is at the closest point', Math.abs(c - near) <= 1, true);
  check('compass points', ['N', 'NE', 'E', 'S', 'W', 'N'].every((w, k) => compass([0, 45, 90, 180, 270, 359][k] * DEG) === w), true);
  check('the Sun is up at noon and down at midnight in Greenwich', sunHeight({ lat: 0, lon: 0 }, T0 + DAY * 500) > 1 && sunHeight({ lat: 0, lon: 0 }, T0) < -1, true);
  check('at the December solstice, noon at 40° N is 90 − 40 − 23.4 (degrees)', sunHeight({ lat: 40 * DEG, lon: 0 }, Date.UTC(2026, 11, 21, 11, 58)) / DEG, 26.56, { abs: 0.05 });
  check('high orbits too: every satellite gives sane passes', FLEET.every((f) => { const o = orbitOf(f.id); return findPasses((t) => o.at(t), st, T0, T1, { period: period(o.el.a) }).every((x) => Number.isFinite(x.maxEl + x.riseAz + x.setAz)); }), true);
}
