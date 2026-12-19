// The link budget, against closed forms, energy conservation, and two published links.

import * as L from '../../core/satlink.js';
import { pathLoss } from '../../core/frames.js';
import { findPasses, samplePass } from '../../core/passes.js';
import { period } from '../../core/kepler.js';
import { FLEET, byId } from '../../core/fleet.js';
import { DEG, DAY } from '../../core/const.js';
import { orbitOf } from './track.js';

const un = (d) => 10 ** (d / 10);

export function linkChecks(check, mark) {
  mark('satlink: antennas conserve energy');
  // gain averaged over the whole sphere must be 1: ½ ∫ G d(sin el)
  const mean = (g) => { let s = 0; const n = 40000; for (let k = 0; k < n; k++) { const x = -1 + (2 * k + 1) / n; s += un(g(Math.asin(x))) / n; } return s; };
  const whip = L.antenna('whip'), turn = L.antenna('turnstile');
  check('half-wave vertical', mean(whip.shape), 1, 0.002);
  check('turnstile, upper half only', mean((el) => (el > 0 ? turn.shape(el) : -200)), 1, 0.002);
  check('the vertical has its textbook 2.15 dBi at the horizon', whip.shape(0), 2.15, 1e-6);
  check('and nothing overhead', whip.shape(Math.PI / 2) <= -30, true);
  const yagi = L.antenna('yagi'), w = L.beamwidth(yagi, 1e8, 1);
  check('a Gaussian beam holds all its power: G θ² = 4π / 1.133', un(10) * w * w, (4 * Math.PI) / 1.133, 1e-12);
  check('half a beamwidth off costs 3 dB', L.gainTowards(yagi, { f: 1e8, dish: 1, el: 1, off: w / 2 }), 7, 1e-12);
  check('a dish gains 6 dB per octave', L.antenna('dish').peak(2e9, 1) - L.antenna('dish').peak(1e9, 1), 20 * Math.log10(2), 1e-12);

  mark('satlink: published links');
  const p = (o) => ({ f: 1694.1e6, eirp: 56.8, satPol: 'linear', signal: 'hrit', antenna: 'dish', dish: 1, line: 1, nf: 2, site: 'residential', ...o });
  // GPS L1: 26.5 dBW EIRP, 25 200 km, 0.5 dB of losses → −158.43 dBW. FCC exhibit 110032
  check('GPS arrives at −128.4 dBm on an isotropic antenna', 56.5 - 0.5 - pathLoss(25200, 1575.42e6), -128.43, { abs: 0.06 });
  // NOAA: HRIT needs a 1.0 m dish at 10° elevation or more. noaasis.noaa.gov/GOES/HRIT/broadcast.html
  const at10 = { range: 40586, el: 10 * DEG, off: 0, aimEl: 10 * DEG };
  check('GOES HRIT closes with NOAA’s 1.0 m dish at 10°', L.budget(p({}), at10).margin > 0, true);
  check('but not with half of it', L.budget(p({ dish: 0.5 }), at10).margin < 0, true);

  mark('satlink: noise and the cascade');
  const s = { range: 1000, el: 1, off: 0, aimEl: 1 }, q = p({ antenna: 'crossed', f: 137.9e6, satPol: 'circular', signal: 'lrpt', eirp: 37 }), b = L.budget(q, s);
  check('the terms add to the signal', b.c, 37 - b.path - b.air - b.pol + b.gain - b.line, 1e-12);
  check('margin is C − N − what it needs', b.margin, b.c - b.n - L.SIGNALS.lrpt.cn, 1e-12);
  check('the parts add to the system temperature', Object.values(b.noise).reduce((x, y) => x + y, 0), b.tSys, 1e-12);
  check('simple: −174 dBm/Hz + 10 log B + NF', L.budget(q, s, true).n, -173.9752 + 10 * Math.log10(72e3) + 2, 1e-6);
  const worse = L.budget({ ...q, line: 4 }, s), cold = L.budget(p({ line: 0 }), at10), cold3 = L.budget(p({ line: 3 }), at10);
  check('where people make the noise, 3 dB of cable costs little', b.margin - worse.margin < 0.5, true);
  check('under a cold sky it costs more than 3 dB', cold.margin - cold3.margin > 3, true);
  check('P.372 residential noise at 100 MHz is 17.1 dB over 290 K', L.antennaNoise(yagi, { f: 1e8, dish: 1, el: 1, aimEl: 1, site: 'residential' }).people, 290 * un(17.1), 1e-9);
  const g = (el) => L.antennaNoise(yagi, { f: 1.7e9, dish: 1, el, aimEl: el, site: 'quiet' }).ground;
  check('a beam on the horizon is half full of ground', g(0), 290 * 0.55, 1e-4);
  check('and nearly clear of it overhead', g(Math.PI / 2), 29, 0.01);
  check('polarization: 0, 3 and 3 dB', [L.polarizationLoss('circular', 'circular'), L.polarizationLoss('circular', 'linear'), L.polarizationLoss('linear', 'linear')].join() === '0,3,3', true);
  check('the air is thicker at the horizon, but finite', L.airLoss(0, 2e9) / L.airLoss(Math.PI / 2, 2e9), 36, { abs: 4 });
  check('apart: overhead to horizon', L.apart({ az: 1, el: Math.PI / 2 }, { az: 4, el: 0 }) / DEG, 90, 1e-12);

  mark('satlink: through a pass');
  const T0 = Date.UTC(2026, 11, 20), st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 }, o = orbitOf('iss'), at = (t) => o.at(t);
  const pass = findPasses(at, st, T0, T0 + DAY * 1000, { period: period(o.el.a) }).find((x) => x.maxEl > 60 * DEG), run = samplePass(at, st, pass);
  const iss = (antenna) => ({ f: 437.8e6, eirp: 37, satPol: 'linear', signal: 'fm', antenna, dish: 1, line: 1, nf: 2, site: 'residential' });
  const v = L.passBudget(iss('whip'), run, pass), mid = run.el.indexOf(Math.max(...run.el));
  check('the vertical dips at the top of a high pass', v.margin[mid] < v.best - 2, true);
  const follow = L.passBudget(iss('crossed'), run, pass), still = L.passBudget(iss('crossed'), run, pass, { aim: 'still' });
  check('following beats holding still', follow.seconds > still.seconds, true);
  check('held still, they agree at the top', still.margin[mid], follow.margin[mid], { abs: 0.1 });
  check('a held beam hears less of the pass than a fixed turnstile', still.seconds < L.passBudget(iss('turnstile'), run, pass).seconds, true);
  const strong = L.passBudget({ ...iss('crossed'), eirp: 70 }, run, pass), weak = L.passBudget({ ...iss('crossed'), eirp: -30 }, run, pass);
  check('a strong signal is heard from rise to set (s)', strong.seconds, (pass.set - pass.rise) / 1000, 1e-9);
  check('a hopeless one never', weak.seconds, 0, 0);

  mark('satlink: the fleet');
  for (const f of FLEET) check(`${f.id}: power, note, signal and antenna`, f.eirp > 0 && f.eirpNote.length > 10 && Boolean(L.SIGNALS[f.mode]) && Boolean(L.antenna(f.rig)) && ['linear', 'circular'].includes(f.pol), true);
  check('the ISS’s power is marked as assumed', byId('iss').eirpNote.startsWith('Assumed'), true);
}
