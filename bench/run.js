// Test runner. Plain node, no dependencies.
//   node bench/run.js               everything
//   node bench/run.js --only frames sections whose name contains "frames"
//   node bench/run.js --quiet       failures and the summary only

import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { makeRunner } from './harness.js';
import { keplerChecks, propagateChecks, sgp4Checks, frameChecks, ioChecks } from './tests/core.js';
import { trackChecks } from './tests/track.js';
import { passChecks } from './tests/passes.js';
import { linkChecks } from './tests/satlink.js';
import { dopplerChecks } from './tests/doppler.js';
import { pinChecks } from './tests/pins.js';
import { appChecks } from './tests/app.js';

const runner = makeRunner(), { check, mark } = runner;
keplerChecks(check, mark);
propagateChecks(check, mark);
sgp4Checks(check, mark);
frameChecks(check, mark);
ioChecks(check, mark);
trackChecks(check, mark);
passChecks(check, mark);
linkChecks(check, mark);
dopplerChecks(check, mark);
pinChecks(check, mark);
await appChecks(check, mark);

mark('source files');
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.m?js$/.test(p)) files.push(p); } };
for (const d of ['app', 'core', 'bench', 'scripts']) walk(join(root, d));
let bad = 0;
for (const f of files) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad++; console.log(`FAIL parse ${f}\n${e.stderr}`); } }
check('modules that do not parse', bad, 0, 0);
const html = files.filter((f) => f.includes('/app/') && /innerHTML|insertAdjacentHTML/.test(readFileSync(f, 'utf8')));
check('files in app/ that write HTML from strings', html.length, 0, 0);

process.exit(runner.report() ? 0 : 1);
