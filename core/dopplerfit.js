// A recorded Doppler curve, run backwards: from the frequency heard to the orbit that made it.
//
// Data are { t: [ms], f: [Hz] }. Two ways to explain them:
//
//   fitOrbit   the satellite is the one you think, but off its schedule. Free: the true frequency,
//              how late it is, and (optionally) how far round its orbit plane has swung.
//   fitFlyby   nothing is known. Something went past in a straight line at a steady speed. Free:
//              frequency, time and distance of closest approach, and speed.
//
// Both are least squares by Levenberg-Marquardt, after a coarse search so that a bad start does
// not matter, and both set aside points that are far out of line with the rest.

import { look, rotZ } from './frames.js';
import { stateToElements, elementsToState, meanMotion } from './kepler.js';
import { mulberry32, gaussian } from './rng.js';
import { C, cross, norm } from './const.js';

const median = (a) => { const s = Float64Array.from(a).sort(), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };
const spread = (a) => { const m = median(a); return 1.4826 * median(a.map((x) => Math.abs(x - m))); };

/** Frequency received at t from a satellite `late` seconds behind its orbit, its plane swung by `swing` rad. */
export function received(at, station, f, t, late = 0, swing = 0) {
  return f * (1 - rateAt(at, station, t, late, swing) / C);
}
function rateAt(at, station, t, late, swing) {
  const s = at(t - late * 1000);
  return look(station, swing ? rotZ(s.r, -swing) : s.r, swing ? rotZ(s.v, -swing) : s.v, t).rate;
}

/**
 * A made-up recording of a pass. truth: { late (s), swing (rad), ppm }. noise in Hz, every in s,
 * from and to as shares of the pass, bad: the share of points that are wild. Seeded.
 */
export function synthesize(at, station, f, pass, { late = 0, swing = 0, ppm = 0, noise = 0, every = 5, from = 0, to = 1, bad = 0, seed = 1 } = {}) {
  const rnd = mulberry32(seed), gauss = gaussian(rnd), span = pass.set - pass.rise, a = pass.rise + from * span, b = pass.rise + to * span;
  const step = Math.max(every * 1000, (b - a) / 600), out = { t: [], f: [] }, f0 = f * (1 + ppm * 1e-6);
  for (let t = a; t <= b; t += step) {
    const wild = rnd() < bad, n = gauss(), w = rnd();
    out.t.push(t);
    out.f.push(received(at, station, f0, t, late, swing) + noise * n + (wild ? (w - 0.5) * 20000 : 0));
  }
  return out;
}

/** Solve A x = b for a small symmetric system, by Gaussian elimination with pivoting. */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
    if (!(Math.abs(M[p][k]) > 1e-300)) return null;
    [M[k], M[p]] = [M[p], M[k]];
    for (let i = k + 1; i < n; i++) { const q = M[i][k] / M[k][k]; for (let j = k; j <= n; j++) M[i][j] -= q * M[k][j]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { x[i] = M[i][n]; for (let j = i + 1; j < n; j++) x[i] -= M[i][j] * x[j]; x[i] /= M[i][i]; }
  return x;
}

/** Inverse of JᵀJ with the columns brought to unit length first, so mixed units do no harm. */
export function covariance(J) {
  const n = J.length, s = J.map((c) => Math.sqrt(c.reduce((a, x) => a + x * x, 0)) || 1);
  const A = J.map((a, i) => J.map((b, j) => a.reduce((t, x, k) => t + x * b[k], 0) / (s[i] * s[j])));
  const cols = s.map((_, i) => solve(A, s.map((__, j) => (i === j ? 1 : 0))));
  if (cols.some((c) => !c)) return null;
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => cols[j][i] / (s[i] * s[j])));
}

/** Numerical slope of model(p) along each parameter: one column each. */
const slopes = (model, p, steps) => p.map((_, i) => { const a = [...p], b = [...p]; a[i] += steps[i]; b[i] -= steps[i]; const x = model(a), y = model(b); return x.map((v, k) => (v - y[k]) / (2 * steps[i])); });

/** Levenberg-Marquardt. model(p) → values to match y. Returns { p, sigma, cov (per unit variance) }. */
export function leastSquares(model, y, p0, steps) {
  let p = [...p0], r = model(p).map((v, k) => y[k] - v), rss = r.reduce((a, x) => a + x * x, 0), lam = 1e-3;
  for (let it = 0; it < 60; it++) {
    const J = slopes(model, p, steps), g = J.map((c) => c.reduce((a, x, k) => a + x * r[k], 0)), A = J.map((a) => J.map((b) => a.reduce((t, x, k) => t + x * b[k], 0)));
    let moved = false, small = false;
    for (let tries = 0; tries < 12 && !moved; tries++) {
      const d = solve(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lam) + 1e-300 : v))), g);
      if (!d) { lam *= 10; continue; }
      const q = p.map((v, i) => v + d[i]), rq = model(q).map((v, k) => y[k] - v), sq = rq.reduce((a, x) => a + x * x, 0);
      small = d.every((v, i) => Math.abs(v) < 1e-3 * steps[i]);
      if (sq <= rss) { p = q; r = rq; rss = sq; lam = Math.max(1e-12, lam / 10); moved = true; } else lam *= 10;
    }
    if (!moved || small) break;
  }
  const cov = covariance(slopes(model, p, steps));
  return { p, rss, residual: r, sigma: Math.sqrt(rss / Math.max(1, y.length - p.length)), cov };
}

/**
 * Fit, set aside points more than five spreads out, and fit again until the set settles.
 * `floor` (Hz) keeps rounding from being taken for outliers in a noiseless recording.
 */
function robust(make, data, p0, steps, floor = 0.5) {
  let keep = data.t.map((_, k) => k), p = p0, fit = null;
  for (let round = 0; round < 5; round++) {
    const all = make(data.t)(p), res = data.f.map((v, k) => v - all[k]), m = median(res), limit = 5 * Math.max(floor, spread(res));
    const next = data.t.map((_, k) => k).filter((k) => Math.abs(res[k] - m) <= limit);
    if (fit && next.length === keep.length && next.every((k, j) => k === keep[j])) break;
    if (next.length < p0.length + 2) return null;
    keep = next;
    fit = leastSquares(make(keep.map((k) => data.t[k])), keep.map((k) => data.f[k]), p, steps);
    p = fit.p;
  }
  const all = make(data.t)(p);
  return { ...fit, p, fitted: all, used: keep.length, kept: new Set(keep) };
}

/** How long after `start` the satellite is closest, and how close, by ternary search. */
function closest(range, a, b) {
  let best = a, r = Infinity;
  for (let k = 0; k <= 60; k++) { const t = a + ((b - a) * k) / 60, x = range(t); if (x < r) { r = x; best = t; } }
  let lo = Math.max(a, best - (b - a) / 60), hi = Math.min(b, best + (b - a) / 60);
  while (hi - lo > 1) { const x = lo + (hi - lo) / 3, y = hi - (hi - lo) / 3; if (range(x) < range(y)) hi = y; else lo = x; }
  return { t: (lo + hi) / 2, range: range((lo + hi) / 2) };
}

/** The swing that would put the satellite as far on the other side of the station, or null if that is over 6° away. */
function mirrorSwing(at, station, data, [, late, swing]) {
  const a = data.t[0], b = data.t[data.t.length - 1];
  const side = (S) => {
    const place = (t) => { const s = at(t - late * 1000); return look(station, rotZ(s.r, -S), rotZ(s.v, -S), t); }, t = closest((x) => place(x).range, a, b).t;
    const q = place(t), before = place(t - 2000), turn = Math.sin(q.az - before.az); // passing clockwise or anticlockwise
    return Math.sign(turn) * Math.cos(q.el) * q.range;
  };
  const here = side(swing);
  let lo = null;
  for (let k = 1; k <= 60 && lo === null; k++) for (const s of [1, -1]) if (side(swing + s * k * 0.00175) * here < 0) { lo = s * k * 0.00175; break; }
  return lo === null || Math.abs(2 * lo) > 0.105 ? null : swing + 2 * lo;
}

/**
 * How far the swing can go each way before the fit is measurably worse: the sum of squares up by four
 * variances, the 95% range, with frequency and lateness free to make up for it. Where a swung orbit and a late one look
 * alike, as they do near the top of an orbit, this is far wider than the slopes at the best point say.
 * Returns { swing: [lo, hi], late: [lo, hi] }; a limit of ±10° means the recording sets none.
 */
function profile(at, station, f, data, fit) {
  const k = [...fit.kept], ts = k.map((i) => data.t[i]), y = k.map((i) => data.f[i]), [offset, late, swing] = fit.p, goal = fit.rss + Math.max(1e-6, 4 * fit.sigma ** 2);
  const ends = [-1, 1].map((sign) => {
    let p = [offset, late], lo = 0, hi = Math.max(2e-5, 0.5 * fit.sigma * Math.sqrt(Math.max(0, fit.cov[2][2]))), L = late;
    const cost = (d) => { const r = leastSquares((q) => ts.map((t) => received(at, station, f + q[0], t, q[1], swing + sign * d)), y, p, [1, 0.05]); p = r.p; L = r.p[1]; return r.rss; };
    while (hi < 0.175 && cost(hi) < goal) { lo = hi; hi *= 1.7; }
    if (hi >= 0.175) { cost(0.175); return [swing + sign * 0.175, L]; }
    for (let n = 0; n < 6; n++) { const m = (lo + hi) / 2; if (cost(m) < goal) lo = m; else hi = m; }
    cost(lo);
    return [swing + sign * lo, L];
  });
  const L = [late, ends[0][1], ends[1][1]];
  return { swing: [ends[0][0], ends[1][0]], late: [Math.min(...L), Math.max(...L)] };
}

const LATE_MAX = 180; // s, how far either way the first search looks

/**
 * Fit a known satellite. free: 2 (frequency, lateness) or 3 (and the swing of the plane).
 * Returns { offset (Hz from f), late, swing, sig: { offset, late, swing }, near: { t, range, sig }, … }
 * or null if the recording is too short. weak: the timing came out uncertain by over a minute, so
 * the answer means nothing. span: the 95% range of lateness and
 * swing, see profile(). vague: the two cannot be told apart, though the closest range is still good. twin: a second answer, with the satellite on your other side, that fits as well.
 */
export function fitOrbit(data, { at, station, f, free = 3 }) {
  if (data.t.length < free + 3) return null;
  const make = (ts) => (p) => ts.map((t) => received(at, station, f + p[0], t, p[1], free > 2 ? p[2] : 0));
  // coarse: for each lateness the best frequency is a median, so wild points do not steer it
  const some = data.t.map((_, k) => k).filter((k) => k % Math.max(1, Math.floor(data.t.length / 40)) === 0);
  let best = null;
  for (let late = -LATE_MAX; late <= LATE_MAX; late += 6) {
    const res = some.map((k) => data.f[k] - received(at, station, f, data.t[k], late)), s = spread(res);
    if (!best || s < best.s) best = { s, p: [median(res), late] };
  }
  const steps = [1, 0.05, 2e-4];
  const run = (p) => { const x = robust(make, data, p, steps.slice(0, free)); return x && x.cov && x.p.every(Number.isFinite) ? x : null; };
  let fit = run(free > 2 ? [...best.p, 0] : best.p), twin = null;
  if (!fit) return null;
  if (free > 2) {
    // A satellite passing the same distance to the left or to the right of overhead sounds almost
    // the same. So find the mirror-image swing, fit from there too, and keep both if the
    // recording cannot tell them apart.
    const other = mirrorSwing(at, station, data, fit.p), x = other === null ? null : run([fit.p[0], fit.p[1], other]);
    if (x && Math.abs(x.p[2] - fit.p[2]) > 2 * steps[2]) {
      const cost = (q) => q.rss + (data.t.length - q.used) * 25 * Math.min(fit.sigma, x.sigma) ** 2; // a point set aside counts as five spreads
      const [good, bad] = cost(x) < cost(fit) ? [x, fit] : [fit, x];
      if (cost(bad) - cost(good) < 9 * good.sigma ** 2) twin = { late: bad.p[1], swing: bad.p[2] };
      fit = good;
    }
  }
  const [offset, late, swing = 0] = fit.p, sd = (i) => (i < free ? fit.sigma * Math.sqrt(Math.max(0, fit.cov[i][i])) : 0);
  const a = data.t[0] - 3e5, b = data.t[data.t.length - 1] + 3e5;
  const nearest = (L, S) => closest((t) => { const s = at(t - L * 1000); return look(station, rotZ(s.r, -S), rotZ(s.v, -S), t).range; }, a, b);
  const near = nearest(late, swing);
  // carry the uncertainty over to the closest range by its slopes
  const d = [0, (nearest(late + 0.5, swing).range - nearest(late - 0.5, swing).range), free > 2 ? (nearest(late, swing + 1e-3).range - nearest(late, swing - 1e-3).range) / 2e-3 : 0];
  let v = 0;
  for (let i = 1; i < free; i++) for (let j = 1; j < free; j++) v += d[i] * d[j] * fit.cov[i][j];
  const span = free > 2 ? profile(at, station, f, data, fit) : null, half = (a) => (a[1] - a[0]) / 2;
  // vague: late and swung cannot be told apart here, whatever the slopes at the best point claim
  const vague = Boolean(span) && half(span.swing) > 0.0175;
  return { offset, late, swing, twin, span, vague, sig: { offset: sd(0), late: sd(1), swing: sd(2) }, near: { ...near, sig: fit.sigma * Math.sqrt(Math.max(0, v)) }, weak: (span ? half(span.late) : sd(1)) > 60 || Math.abs(late) > 1.5 * LATE_MAX, rms: fit.sigma, fitted: fit.fitted, used: fit.used, kept: fit.kept };
}

/** Fit a straight fly-by at constant speed. Returns { offset, near: { t, range, sig }, speed, … } or null. */
export function fitFlyby(data, f) {
  const n = data.t.length;
  const t0 = data.t[0], T = (data.t[n - 1] - t0) / 1000;
  if (n < 8 || T > 2400) return null; // over 40 minutes nothing in orbit looks like a straight line
  const make = (ts) => (p) => { const v = Math.exp(p[3]), d = Math.exp(p[2]); return ts.map((t) => { const x = v * ((t - t0) / 1000 - p[1]); return (f + p[0]) * (1 - (v * x) / Math.hypot(d, x) / C); }); };
  // coarse search over time, distance and speed, with the frequency found by a median as before
  const some = data.t.map((_, k) => k).filter((k) => k % Math.max(1, Math.floor(n / 50)) === 0), ts = some.map((k) => data.t[k]);
  let best = null;
  for (let i = -4; i <= 24; i++) for (const d of [200, 400, 800, 1600, 3200]) for (const v of [3, 5, 7, 9]) {
    const p = [0, (i / 20) * T, Math.log(d), Math.log(v)], m = make(ts)(p), res = some.map((k, j) => data.f[k] - m[j]), s = spread(res);
    if (!best || s < best.s) { p[0] = median(res); best = { s, p }; }
  }
  const fit = robust(make, data, best.p, [1, 0.05, 1e-3, 1e-3]);
  if (!fit || !fit.cov || !fit.p.every(Number.isFinite)) return null;
  const range = Math.exp(fit.p[2]), sd = (i) => fit.sigma * Math.sqrt(Math.max(0, fit.cov[i][i]));
  return { offset: fit.p[0], speed: Math.exp(fit.p[3]), near: { t: t0 + fit.p[1] * 1000, range, sig: range * sd(2) }, sig: { offset: sd(0), time: sd(1), speed: Math.exp(fit.p[3]) * sd(3) }, rms: fit.sigma, fitted: fit.fitted, used: fit.used, kept: fit.kept };
}

/**
 * What one pass can and cannot say about an orbit. The satellite's position and velocity at time
 * tc are nudged along the track, up, and sideways, and the recording's answer to each nudge gives
 * the uncertainty: `alone` if everything else were known but the frequency, `together` if nothing
 * were. Positions in km, velocities in m/s. Two-body motion is enough for slopes over one pass.
 */
export function knowledge(times, { state, tc, station, f, sigma }) {
  const { r, v } = state, up = r.map((x) => x / norm(r)), h = cross(r, v), side = h.map((x) => x / norm(h)), ahead = cross(side, up);
  const axes = [ahead, up, side], dp = 0.5, dv = 5e-4;
  const curve = (i, sign) => {
    const q = axes[i % 3].map((x) => x * sign * (i < 3 ? dp : dv)), s = i < 3 ? [r.map((x, k) => x + q[k]), v] : [r, v.map((x, k) => x + q[k])];
    const el = stateToElements(...s), n = meanMotion(el.a);
    return times.map((t) => { const z = elementsToState({ ...el, M: el.M + (n * (t - tc)) / 1000 }); return f * (1 - look(station, z.r, z.v, t).rate / C); });
  };
  const cols = [times.map(() => 1)];
  for (let i = 0; i < 6; i++) { const a = curve(i, 1), b = curve(i, -1), d = 2 * (i < 3 ? dp : dv); cols.push(a.map((x, k) => (x - b[k]) / d)); }
  const all = covariance(cols);
  return ['ahead', 'up', 'sideways', 'ahead', 'up', 'sideways'].map((name, i) => {
    const one = covariance([cols[0], cols[i + 1]]), unit = i < 3 ? 1 : 1000;
    return { name, kind: i < 3 ? 'position' : 'speed', alone: one ? unit * sigma * Math.sqrt(one[1][1]) : Infinity, together: all && all[i + 1][i + 1] > 0 ? unit * sigma * Math.sqrt(all[i + 1][i + 1]) : Infinity };
  });
}

/** Which of several satellites fits best? list: [{ id, name, at }]. Sorted by what is left over, in Hz. */
export function whoIsIt(all, station, f, list) {
  const every = Math.ceil(all.t.length / 60), data = { t: all.t.filter((_, k) => k % every === 0), f: all.f.filter((_, k) => k % every === 0) };
  return list.map((s) => {
    const fit = fitOrbit(data, { at: s.at, station, f, free: 2 }), mid = data.t[data.t.length >> 1], q = s.at(mid);
    return { id: s.id, name: s.name, rms: fit ? spread(data.f.map((x, k) => x - fit.fitted[k])) : Infinity, late: fit ? fit.late : 0, up: look(station, q.r, q.v, mid).el > 0 };
  }).sort((a, b) => a.rms - b.rms);
}
