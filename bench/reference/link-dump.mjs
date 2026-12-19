// Random link budgets and Doppler fits, for link-check.py to work out again on its own.
import { budget, ANTENNAS, SIGNALS, SITES } from '../../core/satlink.js';
import { synthesize, fitOrbit, fitFlyby } from '../../core/dopplerfit.js';
import { findPasses } from '../../core/passes.js';
import { parseElements } from '../../core/elements-io.js';
import { sgp4At, satrecEpochMs } from '../../core/propagate.js';
import { FLEET, elementText } from '../../core/fleet.js';
import { mulberry32 } from '../../core/rng.js';
import { DEG } from '../../core/const.js';

const r = mulberry32(42), u = (a, b) => a + (b - a) * r(), of = (a) => a[Math.floor(r() * a.length)], links = [];
for (let k = 0; k < 400; k++) {
  const p = { f: 10 ** u(7.9, 9.5), eirp: u(20, 60), satPol: of(['linear', 'circular']), signal: of(Object.keys(SIGNALS)), antenna: of(ANTENNAS).id, dish: u(0.5, 4), line: u(0, 6), nf: u(0.3, 8), site: of(Object.keys(SITES)) };
  const el = u(0.02, 1.5), s = { range: u(400, 42000), el, off: u(0, 0.4), aimEl: r() < 0.5 ? el : u(0.02, 1.5) }, b = budget(p, s);
  links.push({ p, s, bw: SIGNALS[p.signal].bw, need: SIGNALS[p.signal].cn, c: b.c, n: b.n, margin: b.margin, t: b.tSys });
}
const t0 = Date.UTC(2026, 11, 19), st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 }, fits = [];
for (const id of ['iss', 'meteor', 'noaa15']) {
  const s = FLEET.find((x) => x.id === id), { satrec } = parseElements(elementText(s)), at = (ms) => sgp4At(satrec, ms);
  for (const pass of findPasses(at, st, t0, t0 + 86400000, { period: 6000 }).filter((p) => p.maxEl > 0.2 && p.maxEl < 1.3).slice(0, 3)) {
    const d = synthesize(at, st, s.f, pass, { late: 6, swing: 0.2 * DEG, ppm: 1.5, noise: 25, every: 6, seed: 9 }), a = fitOrbit(d, { at, station: st, f: s.f }), b = fitFlyby(d, s.f);
    fits.push({ tle: s.tle, epoch: satrecEpochMs(satrec), f: s.f, t: d.t, y: d.f, offset: a.offset, late: a.late, swing: a.swing, sig: a.sig, rms: a.rms, range: b.near.range, speed: b.speed, used: [a.used, b.used] });
  }
}
console.log(JSON.stringify({ links, fits }));
