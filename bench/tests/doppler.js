// The Doppler fit: recover what was hidden, with honest error bars, and read other people's files.

import * as D from '../../core/dopplerfit.js';
import { parseRecording } from '../../core/recording.js';
import { findPasses } from '../../core/passes.js';
import { look } from '../../core/frames.js';
import { period } from '../../core/kepler.js';
import { FLEET } from '../../core/fleet.js';
import { DEG, DAY, C } from '../../core/const.js';
import { orbitOf } from './track.js';

const T0 = Date.UTC(2026, 11, 20), st = { lat: 40 * DEG, lon: -75 * DEG, h: 0 }, F = 437.8e6;

export function dopplerChecks(check, mark) {
  const o = orbitOf('iss'), at = (t) => o.at(t), passes = findPasses(at, st, T0, T0 + DAY * 1000, { period: period(o.el.a) }), high = passes.find((p) => p.maxEl > 60 * DEG);
  const truth = { late: 7.5, swing: 0.3 * DEG, ppm: 2 };

  mark('doppler: least squares');
  // a straight line, where the answer and its error bars are in every textbook
  const x = [0, 1, 2, 3, 4], y = [1.1, 2.9, 5.2, 6.8, 9.1], q = D.leastSquares((p) => x.map((v) => p[0] + p[1] * v), y, [0, 0], [1e-3, 1e-3]);
  check('slope of a line', q.p[1], 1.99, 1e-9);
  check('intercept', q.p[0], 1.04, 1e-8);
  check('slope error, s/√Σ(x−x̄)²', q.sigma * Math.sqrt(q.cov[1][1]), Math.sqrt(q.rss / 3 / 10), 1e-6);

  mark('doppler: a clean recording gives back what was hidden');
  for (const p of passes.slice(0, 4)) {
    const a = D.fitOrbit(D.synthesize(at, st, F, p, truth), { at, station: st, f: F }), name = `${(p.maxEl / DEG).toFixed(0)}° pass`;
    check(`${name}: lateness (s)`, a.late, truth.late, { abs: 1e-3 });
    check(`${name}: swing (°)`, a.swing / DEG, 0.3, { abs: 1e-4 });
    check(`${name}: frequency (Hz)`, a.offset, 2e-6 * F, { abs: 0.01 });
  }
  // the closest range, against a plain search on the orbit that was hidden
  const clean = D.synthesize(at, st, F, high, { late: 7.5 }), a = D.fitOrbit(clean, { at, station: st, f: F, free: 2 });
  let near = Infinity;
  for (let t = high.rise; t < high.set; t += 50) { const s = at(t - 7500); near = Math.min(near, look(st, s.r, s.v, t).range); }
  check('closest range (km)', a.near.range, near, { abs: 0.01 });

  mark('doppler: a real straight line');
  const t = Array.from({ length: 200 }, (_, k) => T0 + k * 3000), line = { t, f: t.map((s) => { const z = 7.2 * ((s - T0) / 1000 - 290); return (F + 900) * (1 - (7.2 * z) / Math.hypot(600, z) / C); }) }, b = D.fitFlyby(line, F);
  check('distance', b.near.range, 600, 1e-6); check('speed', b.speed, 7.2, 1e-6); check('time (s)', (b.near.t - T0) / 1000, 290, { abs: 1e-3 }); check('frequency (Hz)', b.offset, 900, { abs: 0.01 });
  check('on a real pass the straight line comes out too close, by under 10%', D.fitFlyby(clean, F).near.range / near, 0.96, { abs: 0.04 });

  mark('doppler: the error bars mean what they say');
  const z = [[], [], []], half = [];
  for (let seed = 1; seed <= 80; seed++) {
    const d = D.synthesize(at, st, F, high, { ...truth, noise: 30, every: 5, bad: 0.05, seed }), r = D.fitOrbit(d, { at, station: st, f: F });
    [(r.offset - 2e-6 * F) / r.sig.offset, (r.late - truth.late) / r.sig.late, (r.swing - truth.swing) / r.sig.swing].forEach((v, i) => z[i].push(v));
    half.push(r.rms);
  }
  // 80 draws: the spread of z should be 1, give or take 0.08; allow three of those
  ['frequency', 'lateness', 'swing'].forEach((n, i) => check(`${n}: errors over ±, rms`, Math.sqrt(z[i].reduce((s, v) => s + v * v, 0) / 80), 1, { abs: 0.25 }));
  check('and the noise is measured right (Hz)', half.reduce((s, v) => s + v, 0) / 80, 30, 0.03);
  const wild = D.synthesize(at, st, F, high, { ...truth, noise: 20, every: 3, bad: 0.2, seed: 4 }), w = D.fitOrbit(wild, { at, station: st, f: F });
  check('one reading in five wild: lateness still found (s)', w.late, truth.late, { abs: 1.5 });

  mark('doppler: ranges, from places where late and swung look alike');
  // 52° N is under the top of the ISS's orbit. One place is not enough to trust an error bar
  let inside = 0, count = 0, vague = 0, rangeOk = true;
  for (const [lat, lon] of [[52, 5], [40, -75], [-34, 18]]) {
    const site = { lat: lat * DEG, lon: lon * DEG, h: 0 }, list = findPasses(at, site, T0, T0 + 3 * DAY * 1000, { period: period(o.el.a) }).filter((p) => p.maxEl > 10 * DEG), top = [...list].sort((p, r) => r.maxEl - p.maxEl)[0];
    for (const [k, p] of [top, ...list.slice(0, 5)].entries()) for (let seed = 1; seed <= 3; seed++) {
      const r = D.fitOrbit(D.synthesize(at, site, F, p, { ...truth, noise: 25, every: 6, seed: seed * 7 + k * 31 + lat }), { at, station: site, f: F });
      count++; if (r.vague) vague++;
      if ((r.span.swing[0] <= truth.swing && truth.swing <= r.span.swing[1]) || (r.twin && Math.abs(r.twin.swing - truth.swing) < 3 * r.sig.swing)) inside++;
      let nearest = Infinity;
      for (let t = p.rise; t < p.set; t += 500) { const s = at(t - truth.late * 1000), q = [s.r, s.v].map(([x, y, z]) => [x * Math.cos(truth.swing) - y * Math.sin(truth.swing), x * Math.sin(truth.swing) + y * Math.cos(truth.swing), z]); nearest = Math.min(nearest, look(site, q[0], q[1], t).range); }
      if (Math.abs(nearest - r.near.range) > 4 * r.near.sig + 1) rangeOk = false;
    }
  }
  check('the truth is inside the 95% range', inside / count, 0.95, { abs: 0.07 });
  check('some of those passes cannot separate late from swung, and say so', vague > 0 && vague < count / 2, true);
  check('the closest distance is right even then', rangeOk, true);

  mark('doppler: knowing what it does not know');
  const m = orbitOf('meteor'), mat = (u) => m.at(u), over = findPasses(mat, st, T0, T0 + DAY * 1000, { period: period(m.el.a) }).find((p) => p.maxEl > 85 * DEG);
  let twins = 0, outside = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = D.fitOrbit(D.synthesize(mat, st, 137.9e6, over, { ...truth, noise: 30, seed }), { at: mat, station: st, f: 137.9e6 });
    if (!r.twin) continue;
    twins++;
    const [lo, hi] = [r.swing, r.twin.swing].sort((p, q2) => p - q2);
    if (truth.swing < lo - r.sig.swing || truth.swing > hi + r.sig.swing) outside++;
  }
  check('almost overhead it often finds two answers', twins >= 4, true);
  check('and the truth is always between them', outside, 0, 0);
  check('not on an ordinary pass', D.fitOrbit(D.synthesize(at, st, F, high, { ...truth, noise: 20 }), { at, station: st, f: F }).twin === null, true);
  const g = orbitOf('goes'), gat = (u) => g.at(u), gp = { rise: T0, set: T0 + DAY * 1000 }, gf = D.fitOrbit(D.synthesize(gat, st, 1694.1e6, gp, { noise: 20, every: 60 }), { at: gat, station: st, f: 1694.1e6 });
  check('a geostationary recording is called useless', gf === null || gf.weak, true);
  check('too few readings: no answer', D.fitOrbit({ t: [1, 2, 3], f: [1, 2, 3] }, { at, station: st, f: F }) === null && D.fitFlyby({ t: [1, 2, 3], f: [1, 2, 3] }, F) === null, true);
  const d = D.synthesize(at, st, F, high, { noise: 20 }), kn = D.knowledge(d.t, { state: at(high.peak), tc: high.peak, station: st, f: F, sigma: 20 });
  check('knowing the rest pins it to a few km', kn.slice(0, 3).every((k) => k.alone < 3), true);
  check('knowing nothing, it does not', kn.slice(0, 3).every((k) => k.together > 100), true);
  check('twice the noise, twice the ±', D.knowledge(d.t, { state: at(high.peak), tc: high.peak, station: st, f: F, sigma: 40 })[0].alone / kn[0].alone, 2, 1e-9);

  mark('doppler: which satellite');
  const list = FLEET.map((s) => ({ id: s.id, name: s.name, at: ((b) => (u) => b.at(u))(orbitOf(s.id)) }));
  for (const id of ['iss', 'noaa15', 'meteor']) {
    const b2 = orbitOf(id), p = findPasses((u) => b2.at(u), st, T0, T0 + DAY * 1000, { period: period(b2.el.a) }).find((v) => v.maxEl > 25 * DEG), f = FLEET.find((s) => s.id === id).f;
    const r = D.whoIsIt(D.synthesize((u) => b2.at(u), st, f, p, { late: -12, ppm: 3, noise: 20 }), st, f, list);
    check(`${id} is picked out, by a factor of three or more`, r[0].id === id && r[1].rms > 3 * r[0].rms, true);
  }

  mark('recording: files');
  const rows = d.t.map((u, k) => [new Date(u).toISOString(), d.f[k]]), same = (r, tol = 0.02) => !r.error && r.t.length === d.t.length && Math.max(...r.f.map((v, k) => Math.abs(v - d.f[k]))) < tol && r.t.every((u, k) => Math.abs(u - d.t[k]) < 1.5);
  const csv = (h, f, s = ',') => [h, ...rows.map(f)].join('\n');
  check('ISO times and Hz', same(parseRecording(csv('time_utc,frequency_Hz', (r) => `${r[0]},${r[1].toFixed(3)}`), F)), true);
  check('MHz, semicolons, extra columns, Windows line ends', same(parseRecording(csv('snr;receive_MHz;Time (UTC)', (r) => `9;${(r[1] / 1e6).toFixed(8)};${r[0].replace('T', ' ').replace('Z', '')}`, ';').replace(/\n/g, '\r\n'), F)), true);
  check('Unix seconds, no headings', same(parseRecording(rows.map((r) => `${Date.parse(r[0]) / 1000},${r[1].toFixed(3)}`).join('\n'), F)), true);
  check('a Doppler column is added to the satellite’s frequency', same(parseRecording(csv('unix_time,doppler_Hz', (r) => `${Date.parse(r[0]) / 1000},${(r[1] - F).toFixed(3)}`), F)), true);
  check('out of order is put in order', same(parseRecording(['time,freq_hz', ...rows.map((r) => `${r[0]},${r[1].toFixed(3)}`).reverse()].join('\n'), F)), true);
  const holes = parseRecording(`time,freq_hz\n${rows.map((r, k) => (k % 10 ? `${r[0]},${r[1]}` : `${r[0]},`)).join('\n')}`, F);
  check('blank readings are skipped and counted', holes.skipped, rows.filter((_, k) => k % 10 === 0).length, 0);
  const long = parseRecording(`time,freq_hz\n${Array.from({ length: 5000 }, (_, k) => `${T0 / 1000 + k * 0.1},${F}`).join('\n')}`, F);
  check('long files are thinned', long.t.length <= 800 && long.rows === 5000, true);
  for (const [n, v] of Object.entries({ empty: '', 'no time': 'a,frequency\n1,2', 'no frequency': 'time,snr\n2026-12-20T00:00:00Z,3', 'one column': 'hello\nworld', 'no dates': `time,freq_hz\n${Array.from({ length: 20 }, (_, k) => `${k},${F}`).join('\n')}`, 'too short': `time,freq_hz\n${rows.slice(0, 5).map((r) => r.join(',')).join('\n')}`, 'ten seconds': `time,freq_hz\n${Array.from({ length: 11 }, (_, k) => `${T0 / 1000 + k},${F}`).join('\n')}`, 'silly units': csv('time,freq_mhz', (r) => r.join(',')) })) check(`refused, with a reason: ${n}`, typeof parseRecording(v, F).error === 'string', true);
}
