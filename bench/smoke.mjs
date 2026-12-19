// Browser smoke test: serves the repo, works every control on every tab, and fails on any console
// error, bad readout, sideways scroll or share link that does not reproduce its view.
//   npm i --no-save playwright && npx playwright install chromium && node bench/smoke.mjs
//   CHROME_PATH=/path/to/chrome uses an installed Chrome instead.

import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { TABS } from '../app/tabs/index.js';
import { FLEET } from '../core/fleet.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer(async (q, s) => {
  const path = normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^\/+/, '') || 'index.html';
  try { const b = await readFile(join(root, path)); s.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); }
}).listen(0, '127.0.0.1'); // this computer only
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/`, T0 = Date.UTC(2026, 11, 20) / 1000;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
let bad = 0;
const fail = (m) => { bad++; console.log(`FAIL ${m}`); };
page.on('pageerror', (e) => fail(`page error: ${e.message}`));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) fail(`console: ${m.text()}`); });
page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) fail(`outside request: ${r.url()}`); });
const settle = () => page.waitForTimeout(40);
const open = async (q) => { await page.goto(`${base}?${q}`, { waitUntil: 'networkidle' }); await settle(); };
const clean = async (where) => { const t = await page.textContent('#readouts'); if (!t || /NaN|undefined|Infinity/.test(t)) fail(`${where}: readouts: ${t.slice(0, 160)}`); };

for (const tab of TABS) {
  await open(`tab=${tab.id}&t0=${T0}`);
  for (const r of await page.$$('#controls input[type=range]')) for (const end of ['min', 'max']) {
    await r.evaluate((e, k) => { e.value = e[k]; e.dispatchEvent(new Event('input', { bubbles: true })); }, end);
    await settle(); await clean(`${tab.id} slider at ${end}`);
  }
  for (const b of await page.$$('#controls .seg-btn')) { await b.click(); await settle(); await clean(`${tab.id} segment`); }
  for (const c of await page.$$('#controls input[type=checkbox]')) { await c.click(); await settle(); }
  for (const s of FLEET) { await page.selectOption('#controls select', s.id); await settle(); await clean(`${tab.id} ${s.id}`); }
  const nameless = await page.$$eval('button, input, select, textarea', (els) => els.filter((e) => !e.getAttribute('aria-label') && !e.textContent.trim() && !e.closest('label') && !(e.id && document.querySelector(`label[for="${e.id}"]`))).length);
  if (nameless) fail(`${tab.id}: ${nameless} controls without a name`);
  for (const width of [1400, 900, 360]) {
    await page.setViewportSize({ width, height: 900 }); await settle();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) fail(`${tab.id}: scrolls sideways by ${over}px at ${width}px`);
  }
  await page.setViewportSize({ width: 1400, height: 900 });
  console.log(`ok   ${tab.id}`);
}

// share links: an edited orbit, some way into the day, in the other frame
await open(`t0=${T0}&dt=12345&sat=noaa19&el_fr=e&el_mdl=s`);
await page.locator('#controls input[type=range]').nth(2).evaluate((e) => { e.value = 42; e.dispatchEvent(new Event('input', { bubbles: true })); });
await settle();
const u1 = await page.evaluate(() => window.lab.syncUrl()), r1 = await page.textContent('#readouts');
await page.goto(u1, { waitUntil: 'networkidle' }); await settle();
const u2 = await page.evaluate(() => window.lab.syncUrl()), r2 = await page.textContent('#readouts');
if (u1 !== u2) fail(`share link changed:\n  ${u1}\n  ${u2}`);
if (r1 !== r2) fail(`share link shows other numbers:\n  ${r1}\n  ${r2}`);
console.log('ok   share link');

// the clock: plays, pauses, and does not touch the URL while it runs
await open(`t0=${T0}&rate=300`);
const before = page.url();
await page.click('.clock-play'); await page.waitForTimeout(700);
if (page.url() !== before) fail('the URL changed while playing');
await page.click('.clock-play'); await settle();
const offset = () => page.evaluate(() => window.lab.clock.offset), dt = await offset(); // not the URL, which a busy machine may update late
if (!(dt > 60)) fail(`clock moved only ${dt} s`);
await page.click('[aria-label="Forward one day"]'); await settle();
if (Math.abs((await offset()) - dt - 86400) > 1) fail('+1 d did not add a day');
await page.click('[aria-label="Start again from the present moment"]'); await settle(); await clean('now');
console.log('ok   clock');

// pasting real elements, and refusing bad ones
await open(`t0=${T0}`);
await page.click('.paste summary');
await page.fill('.paste textarea', 'not elements'); await page.click('.paste .btn');
if (!(await page.isVisible('.paste .is-error'))) fail('a bad paste gave no message');
await page.fill('.paste textarea', JSON.stringify([{ OBJECT_NAME: '<b>NEW SAT</b>', OBJECT_ID: '2026-200A', EPOCH: '2026-12-19T12:00:00.000000', MEAN_MOTION: 15.1, ECCENTRICITY: 0.001, INCLINATION: 97.5, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30, BSTAR: 0.0001, NORAD_CAT_ID: 101400 }]));
await page.click('.paste .btn'); await settle(); await clean('paste');
if (!(await page.textContent('#status')).includes('<b>NEW SAT</b> · SGP4')) fail(`paste did not load: ${await page.textContent('#status')}`);
if (await page.$('#controls b, #stage b')) fail('a pasted name became markup');
console.log('ok   paste');

// an epoch far off used to freeze the page, and text from a paste must not be able to run
await page.fill('.paste textarea', JSON.stringify({ EPOCH: '9999-12-31T00:00:00', MEAN_MOTION: 1.0027, ECCENTRICITY: 0.0002, INCLINATION: 5, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 0 })); await page.click('.paste .btn');
if (!(await page.textContent('.paste .is-error')).includes('9999')) fail('an epoch in 9999 was not refused');
{
  const p = await browser.newPage(); await p.goto(`${base}?t0=${T0}`, { waitUntil: 'networkidle' }); // its own page: a blocked attempt logs an error
  const got = await p.evaluate(async (other) => {
    try { const s = document.createElement('script'); s.textContent = 'window.ran = 1'; document.body.append(s); } catch { /* blocked */ }
    let markup = true; try { document.createElement('div').innerHTML = '<b>x</b>'; } catch { markup = false; }
    let net = true; try { await fetch(other); } catch { net = false; }
    return { inline: window.ran === 1, markup, net };
  }, base);
  if (got.inline || got.markup || got.net) fail(`the security policy let something through: ${JSON.stringify(got)}`);
  // a fault says so, instead of leaving old numbers up
  await p.evaluate(() => { window.lab.tab.compute = () => { throw new Error('test'); }; window.lab.update(); }); await p.waitForTimeout(80);
  if (!(await p.textContent('#status')).includes('went wrong')) fail('a fault in a tab was silent');
  await p.close();
}
console.log('ok   security policy, faults');

// the globe turns by mouse and keyboard
const az = () => page.evaluate(() => window.lab.tab.view.az);
const a0 = await az(), box = await page.locator('[data-card=globe] canvas').boundingBox();
await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 300, box.y + 220, { steps: 4 }); await page.mouse.up();
const a1 = await az(); if (a1 === a0) fail('dragging did not turn the globe');
await page.keyboard.press('Tab'); await page.focus('[data-card=globe] canvas'); await page.keyboard.press('ArrowLeft');
if ((await az()) === a1) fail('arrow keys did not turn the globe');
console.log('ok   globe');

// clicking the map moves the station
await open(`tab=track&t0=${T0}`);
{
  const b = await page.locator('[data-card=map] canvas').boundingBox();
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.25); await settle();
  const q = new URL(page.url()).searchParams;
  if (Math.abs(+q.get('lat') - 45) > 1 || Math.abs(+q.get('lon')) > 1) fail(`map click gave ${q.get('lat')}, ${q.get('lon')}`);
}
console.log('ok   map');

// the pass list moves the clock to the rise, and the sound plays
await open(`tab=pass&t0=${T0}`);
await page.locator('.pass-list button').nth(2).click(); await settle();
if (!(await page.textContent('#readouts')).includes('Point to')) fail('Show did not put the satellite above the horizon');
if (!(await page.locator('.pass-list tr.is-on').count())) fail('the pass on show is not marked');
await page.click('.btn-listen'); await page.waitForTimeout(200);
if (!(await page.locator('.btn-listen.playing').count())) fail('listen did not start');
{ // a pass after midnight UTC is still the evening before in New York, and the list must say so
  const ny = await browser.newPage({ timezoneId: 'America/New_York', locale: 'en-US' });
  await ny.goto(`${base}?tab=pass&t0=${T0}&sat=molniya`, { waitUntil: 'networkidle' });
  const first = await ny.textContent('.pass-list tbody tr');
  if (!first.includes('12-20 00:53') || !first.includes('19')) fail(`local date missing: ${first}`);
  await ny.close();
}
console.log('ok   pass');
for (const tab of TABS) { // old elements are called out wherever a real pass might be planned
  await open(`tab=${tab.id}&t0=${T0 + 60 * 86400}`);
  if (!(await page.textContent('#readouts')).includes('too old')) fail(`${tab.id}: no warning about old elements`);
}
console.log('ok   old elements');

// Link: the dish and aiming controls show only where they mean something; a satellite brings its signal
await open(`tab=link&t0=${T0}&sat=goes`);
const shown = (label) => page.locator('#controls .ctl', { hasText: label }).first().isVisible();
if (!(await shown('Dish diameter')) || (await page.locator('.pass-list tr.is-on').count()) !== 1) fail('link: GOES should start with a dish');
await page.selectOption('#controls select >> nth=0', 'noaa15'); await settle();
if ((await shown('Dish diameter')) || (await shown('Pointing error'))) fail('link: dish or aiming controls left over');
if ((await page.inputValue('#controls select >> nth=1')) !== 'apt') fail('link: NOAA-15 did not bring its picture signal');
console.log('ok   link');

// Doppler fit: a surprise stays hidden until asked for, and the lab can read its own export
await open(`tab=doppler&t0=${T0}`);
await page.click('text=Surprise me'); await settle();
if (!(await page.textContent('.fit-table')).includes('?') || (await page.isVisible('text=Satellite is late by'))) fail('doppler: the surprise is showing');
await page.click('text=Show the answer'); await settle();
if ((await page.textContent('.fit-table')).includes('?')) fail('doppler: the answer did not show');
await page.waitForTimeout(800);
if (!(await page.textContent('[data-card=who] tr.is-on')).includes('ISS')) fail('doppler: the ISS was not recognised');
{
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#export-csv')]), path = await d.path(), before = await page.textContent('.fit-table tr:nth-child(4) td:nth-child(2)');
  await page.click('text=Use a recording of your own');
  await page.setInputFiles('#controls input[type=file]', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') }); await settle();
  if (!(await page.isVisible('#controls .is-error'))) fail('doppler: a bad file gave no message');
  await page.setInputFiles('#controls input[type=file]', { name: 'mine.csv', mimeType: 'text/csv', buffer: await readFile(path) }); await page.waitForTimeout(400);
  if (!(await page.textContent('#readouts')).includes('your file')) fail('doppler: the file did not load');
  const after = await page.textContent('.fit-table tr:nth-child(4) td:nth-child(2)');
  if (Math.abs(parseFloat(before.replace(',', '')) - parseFloat(after.replace(',', ''))) > 2) fail(`doppler: closest was ${before}, and ${after} from the exported file`);
  await page.click('#controls >> text=Back to a made-up one'); await settle();
  if (!(await page.textContent('#readouts')).includes('made up')) fail('doppler: could not go back');
}
console.log('ok   doppler');

// Explore: every "Show me" sets its tab up, keeps your station, and leaves clean numbers
for (const tab of TABS) {
  const n = tab.explore.filter((x) => x[1]).length;
  for (let k = 0; k < n; k++) {
    await open(`tab=${tab.id}&t0=${T0}&lat=52&lon=5`);
    await page.locator('#explore button').nth(k).click(); await settle(); await clean(`${tab.id} explore ${k}`);
    const q = new URL(page.url()).searchParams, { pass, ...set } = tab.explore.filter((x) => x[1])[k][1];
    if (q.get('lat') !== '52' || q.get('lon') !== '5' || q.get('t0') !== String(T0)) fail(`${tab.id} explore ${k}: moved the station or the day`);
    for (const [key, v] of Object.entries(set)) if (Number(q.get(key)) !== Number(v) && q.get(key) !== v) fail(`${tab.id} explore ${k}: ${key} is ${q.get(key)}, not ${v}`);
    if (pass && tab.id === 'pass' && !(await page.textContent('#readouts')).includes('Point to')) fail(`${tab.id} explore ${k}: no pass under way`);
  }
}
if (await page.$('[id^=assign]')) fail('assignment controls are back');
// and the ones that promise something in numbers keep the promise, at the default station
const margins = () => page.evaluate(() => { const t = window.lab.tab; return { now: t.b.f.margin, best: t.full.best, heard: t.full.seconds, fixed: t.each.find((e) => e.x.id === 'turnstile').r.seconds }; });
const show = async (tab, words) => { await open(`tab=${tab}&t0=${T0}`); await page.locator('#explore li', { hasText: words }).locator('button').click(); await settle(); };
await show('link', 'simple whip'); { const m = await margins(); if (!(m.now < m.best - 5)) fail(`explore: the whip does not struggle overhead (${m.now}, best ${m.best})`); }
await show('link', 'held still'); { const m = await margins(); if (!(m.heard < m.fixed)) fail('explore: the antenna held still is not beaten'); }
await show('link', 'far below the noise'); { const cn = await page.evaluate(() => window.lab.tab.b.f); if (!(cn.cn < -5 && cn.margin > 0)) fail('explore: GPS is not below the noise and closing'); }
await show('doppler', 'The leftovers give it away'); { const r = await page.evaluate(() => window.lab.tab.known.rms / window.lab.tab.noise); if (!(r > 1.6)) fail(`explore: the leftovers are only ${r} times the noise`); }
await show('doppler', 'cannot tell'); if (!/Two answers|cannot tell them apart/.test(await page.textContent('#readouts'))) fail('explore: the overhead pass is not called uncertain');
await show('elements', 'lost the ISS'); { const g = await page.evaluate(() => window.lab.tab.gap); if (!(g > 200)) fail(`explore: Kepler is only ${g} km off`); }
console.log('ok   explore');

// exports and About
for (const [btn, name] of [['#export-csv', /traces\..*\.csv$/], ['#export-png', /plots\..*\.png$/]]) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(btn)]);
  if (!name.test(d.suggestedFilename())) fail(`export named ${d.suggestedFilename()}`);
}
await open('tab=about');
if ((await page.$$('.about-page .katex')).length < 10 || await page.$('.katex-error')) fail('About equations did not render');
console.log('ok   exports, About');

await browser.close(); server.close();
console.log(bad ? `${bad} failed` : 'smoke test passed');
process.exit(bad ? 1 : 0);
