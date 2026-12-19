// Values and branches that mutation testing (npm run mutate) found nothing else was holding still.
// As everywhere in the bench, each expected value is worked out here or comes from a named source.

import * as L from '../../core/satlink.js';
import * as D from '../../core/dopplerfit.js';
import { j2Rates, createOrbit } from '../../core/propagate.js';
import { latitudeShare } from '../../core/track.js';
import { findPasses, sunHeight } from '../../core/passes.js';
import { look } from '../../core/frames.js';
import { period } from '../../core/kepler.js';
import { parseElements } from '../../core/elements-io.js';
import { parseRecording } from '../../core/recording.js';
import { FLEET, byId, elementText } from '../../core/fleet.js';
import { RE, DEG, DAY } from '../../core/const.js';
import { orbitOf } from './track.js';

const T0 = Date.UTC(2026, 11, 20), st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 }, un = (d) => 10 ** (d / 10);

export function pinChecks(check, mark) {
  mark('pins: J2 and eccentricity');
  const a = 26556, i = 1, r0 = j2Rates({ a, e: 0, i }), r7 = j2Rates({ a, e: 0.7, i });
  check('node and perigee drift grow as (1 − e²)⁻²', r7.raan / r0.raan, 0.51 ** -2, 1e-12);
  check('the extra mean motion as (1 − e²)^−3/2', r7.M / r0.M, 0.51 ** -1.5, 1e-12);
  // SGP4's own secular rates, rad/min, worked out by satellite.js with the WGS 72 constants
  for (const id of ['molniya', 'noaa15']) { const s = parseElements(elementText(byId(id))).satrec, o = orbitOf(id), r = j2Rates(o.el); check(`${id}: node drift agrees with SGP4`, r.raan * 60, s.nodedot, 0.01); if (id === 'noaa15') check('so does perigee’s', r.argp * 60, s.argpdot, 0.01); }

  mark('pins: latitude and eccentricity');
  const mol = { e: 0.72, i: 63.4 * DEG, argp: 270 * DEG }, north = (el) => latitudeShare(el).slice(18).reduce((x, y) => x + y, 0);
  // perigee at the far south: the northern half runs from E = acos(e) round to 2π − acos(e)
  const E = Math.acos(0.72), south = (E - 0.72 * Math.sin(E)) / Math.PI;
  check('Molniya’s time over the north (%)', north(mol), 100 * (1 - south), { abs: 0.2 });
  check('and with perigee moved to the north, the other way round', north({ ...mol, argp: 90 * DEG }), 100 * south, { abs: 0.2 });

  mark('pins: grazing passes, directions and daylight');
  const o = orbitOf('iss'), at = (t) => o.at(t), opt = { period: period(o.el.a) }, all = findPasses(at, st, T0, T0 + 3 * DAY * 1000, opt);
  // raise the horizon to a hair under each peak: the pass left is a few seconds long, far less than a step
  for (const p of all.filter((x) => x.maxEl > 4 * DEG && x.maxEl < 30 * DEG).slice(0, 4)) {
    const g = findPasses(at, st, p.rise - 6e5, p.set + 6e5, { ...opt, minEl: p.maxEl - 1e-5 });
    check(`a ${((g[0]?.set - g[0]?.rise) / 1000).toFixed(0)} s peep over the line is found`, g.length === 1 && g[0].set - g[0].rise < 20000, true);
  }
  for (const p of all.slice(0, 3)) for (const [k, t] of [['riseAz', p.rise], ['setAz', p.set], ['peakAz', p.peak]]) { const s = o.at(t); check(`${k} is where it was`, p[k], look(st, s.r, s.v, t).az, 1e-9); }
  const lit = [0, 20, 40, 60].flatMap((lat) => { const s = { lat: lat * DEG, lon: 0, h: 0 }; return findPasses(at, s, T0, T0 + 5 * DAY * 1000, opt).map((p) => ({ ...p, sun: sunHeight(s, p.peak) / DEG })); });
  check('some passes are lit in a dark sky, and some dark-sky ones are not', lit.some((p) => p.lit) && lit.some((p) => !p.lit && p.sun < -6), true);
  check('none is called visible in daylight or twilight', lit.some((p) => p.lit && p.sun > -6), false);
  check('and daytime passes were there to be wrong about', lit.some((p) => p.sun > 0), true);

  mark('pins: link constants');
  const whip = L.antenna('whip'), dish = L.antenna('dish'), n = (f, site, el = Math.PI / 2, ant = whip) => L.antennaNoise(ant, { f, dish: 1, el, aimEl: el, site });
  // ITU-R P.372: F = c − d log10 f, at 100 MHz
  for (const [s, F] of [['city', 76.8 - 55.4], ['residential', 72.5 - 55.4], ['rural', 67.2 - 55.4], ['quiet', 53.6 - 57.2]]) { check(`man-made noise, ${s}, 100 MHz (K)`, n(1e8, s).people, 290 * un(F), 1e-9); check(`${s}, 10 MHz`, n(1e7, s).people, 290 * un(F + (s === 'quiet' ? 28.6 : 27.7)), 1e-9); }
  check('galaxy at 100 MHz, F = 52 − 23·2 = 6 dB, half the sky (K)', n(1e8, 'quiet').galaxy, 0.5 * (290 * un(6) + 2.725), 0.001);
  check('at 10 GHz only the 2.7 K background is left', n(1e10, 'quiet').galaxy, 0.5 * 2.7, 0.02);
  check('zenith air loss at 2 GHz (dB)', L.airLoss(Math.PI / 2, 2e9), 0.035, 0.001);
  check('and what it radiates, 275 K × 0.8% × half the sky', n(2e9, 'quiet').air, 0.5 * 275 * (1 - un(-0.035)), 0.002);
  check('a 1 m dish at 1694.1 MHz, 55% efficient (dBi)', dish.peak(1694.1e6, 1), 10 * Math.log10(0.55 * (Math.PI * 1694.1e6 / 299792458) ** 2), 1e-12);
  check('its beam: 70 λ/D degrees, the rule of thumb, within a quarter', (L.beamwidth(dish, 1694.1e6, 1) / DEG) / (70 * 0.17696), 1, { abs: 0.25 });
  check('its beam goes with the full aperture, not the 55%', L.beamwidth(dish, 1e9, 1), Math.sqrt((4 * Math.PI / 1.133)) / (Math.PI * 1e9 / 299792458), 0.002);
  check('far off the beam, −8 dBi is left', L.gainTowards(dish, { f: 1694.1e6, dish: 1, el: 1, off: 1 }), -8, 0);
  check('the rotator antenna is circular, like the weather satellites', L.polarizationLoss(byId('noaa15').pol, L.antenna('crossed').pol), 0, 0);
  check('and loses 3 dB on the ISS', L.polarizationLoss(byId('iss').pol, L.antenna('crossed').pol), 3, 0);
  // a margin that falls evenly from +2 to −1 dB over 30 s is above zero for 20 of them
  const p = { f: 4e8, eirp: 0, satPol: 'linear', signal: 'lrpt', antenna: 'yagi', dish: 1, line: 0, nf: 2, site: 'quiet' }, m0 = L.budget(p, { range: 1000, el: 1, off: 0, aimEl: 1 }).margin;
  const two = { t: [0, 30000], az: [0, 0], el: [1, 1], range: [1000, 1000 * 10 ** 0.15] }, half = L.passBudget({ ...p, eirp: 2 - m0 }, two, { peakAz: 0, maxEl: 1 });
  check('seconds heard, when it fades out part way', half.seconds, 20, 1e-6);
  check('LRPT delivers 72 kbit in each', half.amount, 20 * 72000, 1e-6);

  mark('pins: which way is late, and which way is swung');
  const t1 = all[1].rise + 2e5, old = o.at(t1 - 10000), F0 = 437.8e6;
  check('10 s late is where it should have been 10 s ago', D.received(at, st, F0, t1, 10), F0 * (1 - look(st, old.r, old.v, t1).rate / 299792.458), 1e-13);
  const el = o.el, moved = createOrbit({ el: { ...el, raan: el.raan + 0.01 }, epochMs: T0 }), still = createOrbit({ el, epochMs: T0 }), m1 = moved.at(t1, 'simple');
  check('swung by +0.01 is the node moved east by 0.01', D.received((t) => still.at(t, 'simple'), st, F0, t1, 0, 0.01), F0 * (1 - look(st, m1.r, m1.v, t1).rate / 299792.458), 1e-13);

  mark('pins: Doppler fit limits');
  const gps = orbitOf('gps'), gat = (t) => gps.at(t), gp = findPasses(gat, st, T0, T0 + DAY * 1000, { period: period(gps.el.a) })[0], gd = D.synthesize(gat, st, 1575.42e6, gp, { noise: 300, every: 60 });
  check('a slow, noisy recording is marked as saying nothing', D.fitOrbit(gd, { at: gat, station: st, f: 1575.42e6 }).weak, true);
  check('hours long is not a fly-by', D.fitFlyby(gd, 1575.42e6) === null, true);
  const hi = all.find((x) => x.maxEl > 60 * DEG), F = 437.8e6, near = [], bar = [], fly = [], flyBar = [];
  const line = (seed) => { const d = D.synthesize(at, st, F, hi, { noise: 30, every: 5, seed }), z = d.t.map((t) => 7.2 * ((t - hi.rise) / 1000 - 300)), c = D.synthesize(at, st, F, hi, { every: 5 }); return { t: d.t, f: d.f.map((v, k) => v - c.f[k] + F * (1 - (7.2 * z[k]) / Math.hypot(600, z[k]) / 299792.458)) }; };
  for (let seed = 1; seed <= 50; seed++) {
    const r = D.fitOrbit(D.synthesize(at, st, F, hi, { late: 5, noise: 30, every: 5, seed }), { at, station: st, f: F }), y = D.fitFlyby(line(seed), F);
    near.push(r.near.range); bar.push(r.near.sig); fly.push(y.near.range); flyBar.push(y.near.sig);
  }
  const sd = (v) => { const m = v.reduce((x, y) => x + y, 0) / v.length; return Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / (v.length - 1)); }, mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  // 50 draws pin a spread to about 10%
  check('closest range scatters as much as its ± says', sd(near) / mean(bar), 1, { abs: 0.2 });
  check('so does the fly-by’s', sd(fly) / mean(flyBar), 1, { abs: 0.3 });
  const kn = D.knowledge(D.synthesize(at, st, F, hi).t, { state: at(hi.peak), tc: hi.peak, station: st, f: F, sigma: 30 });
  // 1 s late is 7.7 km behind, so the two ways of asking about timing must agree
  const late = D.fitOrbit(D.synthesize(at, st, F, hi, { noise: 30 }), { at, station: st, f: F, free: 2 }).sig.late * Math.hypot(...at(hi.peak).v);
  check('“ahead, if the rest is known” agrees with the ± on lateness (km)', kn[0].alone, late, 0.25);
  check('speeds are in m/s: 1 m/s for 300 s is 0.3 km, so a km of doubt is a few m/s', kn[3].alone > 0.1 && kn[3].alone < 50, true);

  mark('pins: reading files');
  const rows = Array.from({ length: 20 }, (_, k) => [T0 + k * 3000, F + k]);
  check('kHz', parseRecording(`time,freq_khz\n${rows.map(([t, f]) => `${t / 1000},${f / 1000}`).join('\n')}`, F).f[3], F + 3, 1e-12);
  check('Unix milliseconds', parseRecording(`time,freq_hz\n${rows.map((r) => r.join(',')).join('\n')}`, F).t[3], T0 + 9000, 0);
  check('a time with no zone is UTC', parseRecording(`time,freq_hz\n${rows.map(([t, f]) => `${new Date(t).toISOString().slice(0, 19)},${f}`).join('\n')}`, F).t[0], T0, 0);
  const omm = { OBJECT_NAME: 'X', EPOCH: '2026-12-19T00:00:00', MEAN_MOTION: 15, ECCENTRICITY: 0.001, INCLINATION: 50, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 0 };
  check('a null element is missing, not zero', parseElements(JSON.stringify({ ...omm, INCLINATION: null })).error?.includes('INCLINATION is missing') ?? false, true);
  check('an inclination of 200° is refused', parseElements(JSON.stringify({ ...omm, INCLINATION: 200 })).error?.includes('out of range') ?? false, true);
  check('a low orbit is above the ground', FLEET.every((s) => { const q = orbitOf(s.id).el; return q.a * (1 - q.e) > RE; }) && createOrbit({ el: orbitOf('iss').el, epochMs: T0 }).fullName === 'j2', true);
}
