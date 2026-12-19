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
// the station you chose is there next time, but a link's own station wins and is not remembered
{
  const at = async (q) => { await open(q); const p = new URL(page.url()).searchParams; return `${p.get('lat')},${p.get('lon')}`; };
  const mine = `${new URL(page.url()).searchParams.get('lat')},${new URL(page.url()).searchParams.get('lon')}`;
  if ((await at(`t0=${T0}`)) !== mine) fail('the station was forgotten');
  if ((await at(`t0=${T0}&lat=10&lon=20`)) !== '10,20') fail('a link did not bring its station');
  if ((await at(`t0=${T0}`)) !== mine) fail('a link changed the remembered station');
  await page.evaluate(() => localStorage.clear());
}
console.log('ok   map, station');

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
// a tab is found as it was left, unless the satellite has changed and brings its own signal and antenna
await page.selectOption('#controls select >> nth=2', 'crossed'); await page.selectOption('#controls select >> nth=3', 'quiet'); await settle();
const param = (k) => new URL(page.url()).searchParams.get(k), tabTo = async (id) => { await page.click(`#tabs [data-id=${id}]`); await settle(); };
await tabTo('pass'); await tabTo('about'); await tabTo('link');
if (param('lk_a') !== 'crossed' || param('lk_q') !== 'quiet') fail('link: settings were lost on the way back');
await tabTo('pass'); await page.selectOption('#controls select', 'goes'); await settle();
if (!(await page.textContent('#controls')).includes(FLEET.find((s) => s.id === 'goes').note)) fail('pass: the note is about another satellite');
await tabTo('link');
if (param('lk_a') !== 'dish' || param('lk_q') !== 'quiet') fail('link: a new satellite should bring its antenna and leave the surroundings');
await page.click('#reset-btn'); await settle();
if (param('lk_q') !== 'residential') fail('link: Reset did not reset');
console.log('ok   link, tabs keep their settings');

// Next pass, from any tab: each press rises later; a satellite that never sets says so
await open(`tab=track&t0=${T0}`);
{
  const rises = [];
  for (let k = 0; k < 3; k++) { await page.click('[aria-label^="Go to the next time"]'); await settle(); rises.push(await page.evaluate(() => { const { mission: m, clock: c } = window.lab; return m.passes().some((p) => Math.abs(p.rise - c.ms) < 200) ? c.ms : 0; })); }
  if (!(rises[0] && rises[1] > rises[0] && rises[2] > rises[1])) fail(`next pass went to ${rises}`);
  await open(`tab=elements&t0=${T0}&sat=goes`); await page.click('[aria-label^="Go to the next time"]');
  if (!(await page.textContent('#flash')).includes('never sets')) fail('next pass: GOES gave no reason');
}
console.log('ok   next pass');

// on a phone the plots come first, and the controls open over the bottom half
{
  const p = await browser.newPage({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true, timezoneId: 'Asia/Kolkata' });
  p.on('pageerror', (e) => fail(`phone: ${e.message}`));
  for (const tab of TABS) {
    await p.goto(`${base}?tab=${tab.id}&t0=${T0}`, { waitUntil: 'networkidle' });
    const top = await p.evaluate(() => document.querySelector('.plot-box').getBoundingClientRect().top);
    if (top > 320) fail(`phone, ${tab.id}: the first plot is ${top}px down`);
    if (await p.isVisible('#controls')) fail(`phone, ${tab.id}: the controls should start closed`);
    await p.tap('#controls-btn'); await p.waitForTimeout(80);
    const box = await p.locator('#controls').boundingBox();
    if (!box || box.y < 250 || !(await p.isVisible('#controls select'))) fail(`phone, ${tab.id}: the controls cover the plot, or did not open`);
    if (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) > 0) fail(`phone, ${tab.id}: scrolls sideways`);
    await p.keyboard.press('Escape'); if (await p.isVisible('#controls')) fail(`phone, ${tab.id}: Escape did not close the controls`);
  }
  if (!(await p.textContent('.clock-here')).includes('05:30')) fail(`phone: local time is ${await p.textContent('.clock-here')}`);
  await p.close();
}
console.log('ok   phone, local time');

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

// keyboard: space and arrows drive the clock, except where a control needs them
await open(`tab=pass&t0=${T0}&dt=7200`);
{
  const off = () => page.evaluate(() => Math.round(window.lab.clock.offset)), playing = () => page.evaluate(() => window.lab.clock.playing), press = async (k) => { await page.keyboard.press(k); await settle(); };
  await press('ArrowRight'); if ((await off()) !== 7260) fail(`→ went to ${await off()}`);
  await press('Shift+ArrowLeft'); if ((await off()) !== 3660) fail(`Shift ← went to ${await off()}`);
  await page.focus('.clock-range'); await press('ArrowRight'); if ((await off()) !== 3720) fail(`→ on the time slider went to ${await off()}`);
  await page.focus('#controls input[type=range]'); await press('ArrowRight'); if ((await off()) !== 3720 || new URL(page.url()).searchParams.get('pa_mask') !== '1') fail('a slider lost its arrow keys');
  await page.click('#tabs [data-id=track]'); await press('Space'); if (!(await playing())) fail('space did not play');
  await press('Space'); if (await playing()) fail('space did not pause');
  await page.click('.paste summary'); await page.focus('.paste textarea'); await press('Space'); if (await playing()) fail('a space in a text box played the clock');
  await page.focus('.clock-play'); await press('Space'); if (!(await playing())) fail('space on Play should press it once'); await press('Space');
}
console.log('ok   keyboard');

// a recording dropped on any tab opens in Doppler fit; a bad one says why
await open(`tab=doppler&t0=${T0}`);
{
  const csv = await page.evaluate(() => window.lab.tab.csv());
  const drop = (text) => page.evaluate((s) => { const d = new DataTransfer(); d.items.add(new File([s], 'mine.csv', { type: 'text/csv' })); for (const k of ['dragover', 'drop']) document.querySelector('#stage').dispatchEvent(new DragEvent(k, { bubbles: true, cancelable: true, dataTransfer: d })); }, text);
  await open('tab=about'); await drop(csv); await page.waitForTimeout(400);
  if (!(await page.textContent('#readouts')).includes('your file')) fail('a dropped recording did not open');
  await page.click('#tabs [data-id=pass]'); await settle(); await page.click('#tabs [data-id=doppler]'); await page.waitForTimeout(300);
  if (!(await page.textContent('#readouts')).includes('your file')) fail('the recording was lost by changing tab');
  await drop('a,b\n1,2\n'); await page.waitForTimeout(200);
  if (!(await page.isVisible('#controls .is-error')) || (await page.getAttribute('body', 'class'))?.includes('is-dropping')) fail('a bad dropped file gave no message');
}
console.log('ok   drop a file');

// "Use my location" keeps whole degrees, and a refusal says so
for (const allow of [true, false]) {
  const c = await browser.newContext({ permissions: allow ? ['geolocation'] : [], geolocation: { latitude: 52.3702, longitude: 4.8952 } }), p = await c.newPage();
  p.on('pageerror', (e) => fail(`location: ${e.message}`));
  await p.goto(`${base}?tab=pass&t0=${T0}`, { waitUntil: 'networkidle' }); await p.click('text=Use my location'); await p.waitForTimeout(300);
  const q = new URL(p.url()).searchParams, where = `${q.get('lat')},${q.get('lon')}`, kept = await p.evaluate(() => localStorage.getItem('satellite-link-lab.station'));
  if (allow ? where !== '52,5' || kept !== '52,5' : where !== '40,-75' || kept || !(await p.isVisible('#controls .is-error'))) fail(`location, ${allow ? 'allowed' : 'refused'}: ${where}, kept ${kept}`);
  await c.close();
}
console.log('ok   location');

// the marked pass as a calendar file; one that never ends has none
await open(`tab=pass&t0=${T0}`);
{
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#to-calendar')]), text = await readFile(await d.path(), 'utf8');
  if (!/^iss-pass\..*\.ics$/.test(d.suggestedFilename()) || !text.includes('DTSTART:20261220T')) fail(`calendar: ${d.suggestedFilename()}`);
  await open(`tab=pass&t0=${T0}&sat=goes`); if (await page.$('#to-calendar')) fail('calendar: GOES never sets');
}
console.log('ok   calendar');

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
