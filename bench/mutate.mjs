// The check on the checks. Takes a scratch copy, breaks one thing in core/, and runs the bench.
// A change the bench does not notice is a hole in the tests, and is listed by name.
//   node bench/mutate.mjs [file substring]

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const M = {
  'kepler.js': [['E - e * Math.sin(E) - m', 'E - e * Math.sin(E) - 1.0001 * m'], ['1 - e * cE), vx', '1 + e * cE), vx'], ['cO * cw - sO * sw * ci', 'cO * cw + sO * sw * ci'], ['raan = equatorial ? 0', 'raan = equatorial ? 1'], ['circular ? 0 : wrap(angle(ev))', 'wrap(angle(ev)) + 1e-4']],
  'propagate.js': [['const n = meanMotion(a), p = a * (1 - e * e)', 'const n = meanMotion(a), p = a'], ['(k / 2) * (5 * c * c - 1)', '(k / 2) * (4 * c * c - 1)'], ['raan: -k * c', 'raan: k * c'], ['Math.sqrt(1 - e * e) * (3 * c * c - 1)', '(3 * c * c - 1)'], ["model === 'j2' ?", "model !== 'j2' ?"]],
  'frames.js': [['8640184.812866', '8640184.9'], ['q[0] + OMEGA_E * p[1]', 'q[0] - OMEGA_E * p[1]'], ['Math.atan2(east, north)', 'Math.atan2(north, east)'], ['(-f * rate) / C', '(f * rate) / C'], ['N * (1 - E2) + h', 'N + h'], ['1.915 *', '1.815 *'], ['along > 0 ||', 'along < 0 ||'], ['RE / r)', 'RE / r * 0.99)']],
  'track.js': [['za < 0 && zb >= 0', 'za > 0 && zb <= 0'], ['lo + hi) / 2; if (z(m) < 0)', 'lo + hi) / 2; if (z(m) > 0)'], ['Math.sin(el.i) * Math.sin(u)', 'Math.sin(el.i) * Math.cos(u)'], ['(lon / TAU) * 24', '(lon / TAU) * 23'], ['Math.cos(rho) - Math.sin(lat0) * s', 'Math.cos(rho) + Math.sin(lat0) * s'], ['el.argp + trueFromMean', 'trueFromMean']],
  'passes.js': [['sign === 1 && v[k] > 0', 'false'], ['Math.abs(v[k]) < 0.6', 'false'], ['< -6 * DEG', '< 6 * DEG'], ['const peak = best[0]', 'const peak = p.rise'], ['riseAz: see(p.rise).az', 'riseAz: see(p.set).az'], ['22.5 * DEG)) % 16', '22.5 * DEG)) % 17']],
  'satlink.js': [['-198.5991673', '-198.1'], ['1.133 *', '1.0 *'], ['g - 12 *', 'g - 3 *'], ['? 0 : 3', '? 0 : 2'], ['0.035 *', '0.07 *'], ['(beamwidth(a, f, dish) / 2.355)', '(beamwidth(a, f, dish))'], ['T0 * (1 - 1 / L)', 'T0 * (1 - L)'], ['noise[k] = t / L', 'noise[k] = t'], ['fa(52, 23, f)', 'fa(62, 23, f)'], ['2.7 +', '27 +'], ['0.55 *', '0.65 *'], ["aim === 'still' ? apart(sat, top) : miss", "aim === 'still' ? 0 : miss"], ['(dt * Math.max(a, b)) / Math.abs(a - b)', 'dt'], ['275 * (1 - through)', '2750 * (1 - through)'], ['72.5, 27.7', '72.5, 26.7'], ['67.2, 27.7', '67.2, 24.7'], ['53.6, 28.6', '53.6, 24.6'], ['76.8, 27.7', '70.8, 27.7'], ['cn: 4.5, rate: 72e3', 'cn: 4.5, rate: 80e3'], ['dish\' ? 2.6 : 0', 'dish\' ? 0 : 0'], ['Math.min(g, -8)', 'Math.min(g, -20)'], ["{ id: 'crossed', name: 'Crossed Yagi on a rotator, 13 dBi', pol: 'circular'", "{ id: 'crossed', name: 'Crossed Yagi on a rotator, 13 dBi', pol: 'linear'"]],
  'dopplerfit.js': [['const s = at(t - late * 1000);\n  return look', 'const s = at(t + late * 1000);\n  return look'], ['5 * Math.max(floor', '50 * Math.max(floor'], ['y.length - p.length', 'y.length'], ['p[3]), d = Math.exp(p[2])', 'p[3]), d = 1.01 * Math.exp(p[2])'], ['swing + 2 * lo;', 'swing;'], ['half(span.late) : sd(1)) > 60', 'half(span.late) : sd(1)) > 1e9'], ['4 * fit.sigma ** 2', '0.5 * fit.sigma ** 2'], ['half(span.swing) > 0.0175', 'half(span.swing) > 1e9'], ['range * sd(2)', 'sd(2)'], ['unit = i < 3 ? 1 : 1000', 'unit = i < 3 ? 1 : 1'], ['T > 2400', 'T > 2e9'], ['ppm * 1e-6', 'ppm * 1.1e-6'], ['v += d[i] * d[j]', 'v += 2 * d[i] * d[j]'], ['rotZ(s.r, -swing)', 'rotZ(s.r, swing)']],
  'recording.js': [['shift ? nominal : 0', '0'], ['/khz/.test(names[fi]) ? 1e3', '/khz/.test(names[fi]) ? 1'], ['v > 1e11 ? v', 'v > 1e14 ? v'], ['rows.sort((a, b) => a[0] - b[0]);', ''], ["t.replace(' ', 'T')}Z`", "t.replace(' ', 'T')}+05:00`"], ['rows[0][0] < FIRST', 'false'], ['rows[rows.length - 1][0] > LAST', 'false']],
  'elements-io.js': [['checksum(l) !== +l[68]', 'false'], ['v < lo || v > hi', 'false'], ['l1.slice(2, 7) !== l2.slice(2, 7)', 'false'], ["typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN", 'Number(v)'], ['year < lo || year > hi', 'false'], ['new Date(ms).toISOString().slice(0, 19) !== day', 'false']],
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), only = process.argv[2] ?? '';
let killed = 0, gone = 0;
const alive = [];
for (const [file, list] of Object.entries(M)) if (file.includes(only)) {
  const dir = mkdtempSync(join(tmpdir(), 'mutate-'));
  for (const d of ['app', 'core', 'bench', 'vendor', 'scripts', '.github', 'index.html', 'package.json']) cpSync(join(root, d), join(dir, d), { recursive: true });
  const path = join(dir, 'core', file), src = readFileSync(path, 'utf8');
  for (const [a, b] of list) {
    if (!src.includes(a)) { gone++; console.log(`stale    ${file}: ${a}`); continue; }
    writeFileSync(path, src.replace(a, () => b));
    const r = spawnSync(process.execPath, ['bench/run.js', '--quiet'], { cwd: dir, timeout: 180000 });
    if (r.status) killed++; else { alive.push(`${file}: ${a}  →  ${b}`); console.log(`SURVIVED ${alive.at(-1)}`); }
  }
  rmSync(dir, { recursive: true });
}
console.log(`${killed} caught, ${alive.length} survived, ${gone} stale`);
process.exit(alive.length || gone ? 1 : 0);
