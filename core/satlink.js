// The link budget of a satellite pass, for a receiver on the ground.
//
//   C = EIRP − spreading − air − polarization + G(where it points) − feedline
//   N = k T B,  T = what the antenna hears + what the feedline adds + what the receiver adds
//   margin = C − N − the C/N the signal needs
//
// Powers are dBm at the receiver's input, as in rf-propagation-lab. Noise is kept in kelvin here,
// because a satellite antenna looks at the sky, and the sky is much colder than 290 K.

import { pathLoss } from './frames.js';
import { DEG } from './const.js';

const T0 = 290, K_DBM = -198.5991673; // 10 log10(1.380649e-23 × 1000)
const dB = (x) => 10 * Math.log10(x), un = (d) => 10 ** (d / 10);

/**
 * What each signal needs. bw is the noise bandwidth in Hz, cn the C/N in dB that gives a usable
 * result, rate what arrives per second. The cn values are working figures: 10 dB is the usual FM
 * threshold; the digital ones are textbook Eb/N0 for their coding plus 2 dB for real hardware.
 */
export const SIGNALS = {
  fm: { name: 'FM voice, 15 kHz', bw: 15e3, cn: 10, rate: 0, unit: '' },
  apt: { name: 'APT picture, 34 kHz', bw: 34e3, cn: 10, rate: 2, unit: 'picture lines' },
  lrpt: { name: 'LRPT picture, 72 ksym/s', bw: 72e3, cn: 4.5, rate: 72e3, unit: 'bits' },
  hrit: { name: 'HRIT data, 927 ksym/s', bw: 927e3, cn: 1.5, rate: 400e3, unit: 'bits' },
  gps: { name: 'GPS C/A code, 2 MHz', bw: 2.046e6, cn: -28, rate: 50, unit: 'bits' },
  narrow: { name: 'Narrow data, 9.6 kbit/s', bw: 12e3, cn: 10, rate: 9600, unit: 'bits' },
};

/**
 * Receiving antennas. peak(f, dish) is the largest gain in dBi; shape(el) is the gain in a
 * direction, for the ones that stay put; beam: true for the ones you aim. spill is the share of
 * the pattern that looks at the ground even when the antenna points well up.
 */
export const ANTENNAS = [
  { id: 'whip', name: 'Vertical whip', pol: 'linear', spill: 0.5, peak: () => 2.15, shape: (el) => { const c = Math.cos(el); return c < 1e-4 ? -40 : Math.max(-40, 2.15 + 2 * dB(Math.abs(Math.cos((Math.PI / 2) * Math.sin(el)) / c) + 1e-9)); } },
  { id: 'turnstile', name: 'Turnstile or QFH, fixed', pol: 'circular', spill: 0.15, peak: () => dB(3), shape: (el) => dB(3 * Math.sqrt(Math.max(1e-3, Math.sin(el)))) },
  { id: 'yagi', name: 'Handheld Yagi, 10 dBi', pol: 'linear', spill: 0.1, beam: true, peak: () => 10 },
  { id: 'crossed', name: 'Crossed Yagi on a rotator, 13 dBi', pol: 'circular', spill: 0.07, beam: true, peak: () => 13 },
  { id: 'dish', name: 'Dish', pol: 'matched', spill: 0.07, beam: true, peak: (f, dish) => dB(0.55 * ((Math.PI * dish * f) / 299792458) ** 2) },
];
export const antenna = (id) => ANTENNAS.find((a) => a.id === id);

/** Half-power beamwidth, rad, of an aimed antenna: a round Gaussian beam with that directivity. */
export function beamwidth(a, f, dish) { return Math.sqrt((4 * Math.PI) / (1.133 * un(a.peak(f, dish) + (a.id === 'dish' ? 2.6 : 0)))); }

/** Gain towards the satellite. el: its elevation; off: the angle between it and where you aim. */
export function gainTowards(a, { f, dish, el, off }) {
  if (!a.beam) return a.shape(el);
  const g = a.peak(f, dish);
  return Math.max(Math.min(g, -8), g - 12 * (off / beamwidth(a, f, dish)) ** 2); // −8 dBi: rough side lobes
}

/** Waves of one kind on an antenna of another lose half; two linear ones lose half on average. */
export const polarizationLoss = (sat, ant) => (ant === 'matched' || (sat === 'circular' && ant === 'circular') ? 0 : 3);

/** Loss in the air at elevation el, dB. About 0.035 dB straight up at 1 to 3 GHz (ITU-R P.676), less below, and up to about twice that at 10 GHz, which is not modelled. */
export function airLoss(el, f) {
  const e = Math.max(0, el / DEG), mass = 1 / (Math.sin(Math.max(0, el)) + 0.15 * (e + 3.885) ** -1.253);
  return 0.035 * Math.min(1, f / 1e9) ** 2 * mass;
}

/** Man-made noise, ITU-R P.372 Table 1: [c, d] in F = c − d log10(f/MHz) dB. Its data stop at 250 MHz. */
export const SITES = { city: ['City', 76.8, 27.7], residential: ['Residential', 72.5, 27.7], rural: ['Rural', 67.2, 27.7], quiet: ['Quiet rural', 53.6, 28.6] };
export const MANMADE_LIMIT = 250e6;
const fa = (c, d, f) => T0 * un(c - d * Math.log10(f / 1e6));

const tail = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? p : 1 - p; };

/** What the antenna hears, in kelvin, part by part. aimEl: the elevation it points at. */
export function antennaNoise(a, { f, dish, el, aimEl, site }) {
  // the share of the beam that falls below the horizon: this is why low passes are noisier
  const ground = a.beam ? a.spill + (1 - a.spill) * tail(aimEl / (beamwidth(a, f, dish) / 2.355)) : a.spill;
  const through = un(-airLoss(a.beam ? aimEl : el, f)), sky = 1 - ground, [, c, d] = SITES[site];
  return {
    galaxy: sky * through * (2.7 + fa(52, 23, f)), // P.372's galactic line, plus the 2.7 K background
    air: sky * 275 * (1 - through),
    ground: ground * T0,
    people: fa(c, d, f),
  };
}

/**
 * The budget at one moment. p: { f, eirp (dBm), satPol, signal, antenna, dish (m), line (dB),
 * nf (dB), site }. s: { range (km), el, off, aimEl (rad) }.
 * simple: spreading loss only, an antenna always at its best, and 290 K everywhere.
 */
export function budget(p, s, simple = false) {
  const a = antenna(p.antenna), sig = SIGNALS[p.signal], path = pathLoss(s.range, p.f);
  if (simple) {
    const g = a.peak(p.f, p.dish), c = p.eirp - path + g, tSys = T0 * un(p.nf), n = K_DBM + dB(tSys) + dB(sig.bw);
    return { c, n, cn: c - n, margin: c - n - sig.cn, gain: g, path, air: 0, pol: 0, line: 0, tSys, noise: { receiver: tSys } };
  }
  const gain = gainTowards(a, { f: p.f, dish: p.dish, el: s.el, off: s.off }), air = airLoss(s.el, p.f), pol = polarizationLoss(p.satPol, a.pol);
  const c = p.eirp - path - air - pol + gain - p.line;
  const hears = antennaNoise(a, { f: p.f, dish: p.dish, el: s.el, aimEl: s.aimEl, site: p.site }), L = un(p.line), noise = {};
  for (const [k, t] of Object.entries(hears)) noise[k] = t / L; // the feedline weakens these too …
  noise.feedline = T0 * (1 - 1 / L);                           // … and adds its own
  noise.receiver = T0 * (un(p.nf) - 1);
  const tSys = Object.values(noise).reduce((x, y) => x + y, 0), n = K_DBM + dB(tSys) + dB(sig.bw);
  return { c, n, cn: c - n, margin: c - n - sig.cn, gain, path, air, pol, line: p.line, tSys, noise };
}

/** Angle between two directions in the sky, rad. */
export const apart = (a, b) => Math.acos(Math.max(-1, Math.min(1, Math.sin(a.el) * Math.sin(b.el) + Math.cos(a.el) * Math.cos(b.el) * Math.cos(a.az - b.az))));

/**
 * The budget through a sampled pass (core/passes.js). aim: 'follow', missing by `miss` rad, or
 * 'still', pointed at the pass's highest point throughout.
 * Returns the margins, the seconds it closes for, and how much arrives.
 */
export function passBudget(p, run, pass, { aim = 'follow', miss = 0 } = {}, simple = false) {
  const top = { az: pass.peakAz, el: pass.maxEl };
  const margin = run.t.map((_, k) => budget(p, geometry({ az: run.az[k], el: run.el[k], range: run.range[k] }, top, aim, miss), simple).margin);
  let seconds = 0;
  for (let k = 1; k < margin.length; k++) { // the part of each step above zero, taking it as straight
    const a = margin[k - 1], b = margin[k], dt = (run.t[k] - run.t[k - 1]) / 1000;
    seconds += a >= 0 && b >= 0 ? dt : a < 0 && b < 0 ? 0 : (dt * Math.max(a, b)) / Math.abs(a - b);
  }
  return { margin, best: Math.max(...margin), seconds, amount: seconds * SIGNALS[p.signal].rate };
}

/** Where the antenna points, as budget() wants it. */
export function geometry(sat, top, aim, miss) {
  return { range: sat.range, el: Math.max(0, sat.el), off: aim === 'still' ? apart(sat, top) : miss, aimEl: aim === 'still' ? top.el : Math.max(0, sat.el) };
}
