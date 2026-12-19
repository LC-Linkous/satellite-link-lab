// The app layer under a minimal fake DOM: link sanitizing, the clock, the mission, and the tab
// running its real init → compute → readouts. Drawing is the browser smoke test's job.

import { installFakeDom, fakeShell } from '../fakedom.js';
import { readFileSync } from 'node:fs';
import { parseElements } from '../../core/elements-io.js';
import { parseRecording } from '../../core/recording.js';
import { passCalendar } from '../../core/calendar.js';
import { cleanState, SHARED_KEYS } from '../../app/sanitize.js';
import { FLEET } from '../../core/fleet.js';
import { DAY, norm, sub } from '../../core/const.js';

const T0 = String(Date.UTC(2026, 11, 20) / 1000);

export async function appChecks(check, mark) {
  installFakeDom();
  document.createElement = ((make) => (t) => { const e = make(t); e.prepend = (...k) => e.children.unshift(...k); e.querySelector = (q) => e.all(q.replace(/\[.*/, '')).at(q.includes('own') ? -1 : 0); return e; })(document.createElement);
  const { Clock } = await import('../../app/clock.js');
  const { Mission, MISSION_KEYS } = await import('../../app/mission.js');
  const { TABS } = await import('../../app/tabs/index.js');
  const { INFO } = await import('../../app/about.js');
  const tab = TABS[0];
  const open = (state) => { const st = cleanState(state, TABS.map((t) => t.prefix)), clock = new Clock(st, 1.8e12); return { st, clock, mission: new Mission(st, clock) }; };

  mark('links are untrusted');
  const st = cleanState({ tab: 'elements', evil: '1', __proto__x: '1', sat: 'iss', el_fr: 'e', lat: '9'.repeat(99) }, ['el']);
  check('unknown keys are dropped', 'evil' in st || '__proto__x' in st, false);
  check('known keys stay', st.sat === 'iss' && st.el_fr === 'e', true);
  check('overlong values are dropped', 'lat' in st, false);
  check('old assignment links open as plain links', Object.keys(cleanState({ start: '1', lock: '1', note: 'x', sat: 'goes' }, ['el'])).join() === 'sat', true);
  check('every mission key is let through', MISSION_KEYS.every((k) => SHARED_KEYS.includes(k)), true);
  const wild = open({ sat: 'own', sma: '-5', ecc: '7', inc: 'NaN', raan: '1e999', lat: '500', t0: '99999999999', dt: '-4', rate: '7', te: 'x' });
  check('wild values are clamped', wild.mission.orbit.el.a === 6500 && wild.mission.orbit.el.e === 0.9 && wild.mission.lat === 90 && wild.clock.offset === 0 && wild.clock.rate === 60, true);
  check('a link cannot hold more than whole degrees of where you are', (({ lat, lon }) => `${lat} ${lon}`)(open({ lat: '40.712776', lon: '-74.005974' }).mission) === '41 -74', true);
  const fOf = (f) => open({ sat: 'own', f }).mission.info.f / 1e6;
  check('frequencies stay where the link budget holds (MHz)', `${fOf('1')} ${fOf('50000')}` === '30 10000', true);
  check('and still give a position', wild.mission.orbit.at(wild.clock.ms).r.every(Number.isFinite), true);

  mark('pasted elements and files are untrusted');
  const omm = (x) => JSON.stringify({ OBJECT_NAME: 'X', EPOCH: '2026-12-18T00:00:00', MEAN_MOTION: 1.0027, ECCENTRICITY: 0.0002, INCLINATION: 5, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 0, ...x });
  const said = (x) => parseElements(omm(x)).error ?? 'taken';
  check('good elements are taken, numbers as text too', said({}) === 'taken' && said({ INCLINATION: '5.0' }) === 'taken', true);
  for (const EPOCH of ['9999-12-31T00:00:00', '0001-01-01T00:00:00', '1956-12-31T00:00:00']) check(`an epoch in ${EPOCH.slice(0, 4)} is refused: SGP4 would freeze getting back from it`, /EPOCH is in the year/.test(said({ EPOCH })), true);
  check('31 February is refused', /not a date/.test(said({ EPOCH: '2026-02-31T00:00:00' })), true);
  for (const v of [true, [], [5], {}, null, '', ' ', 'NaN', 1e999]) check(`an inclination of ${JSON.stringify(v)} is refused`, /INCLINATION/.test(said({ INCLINATION: v })), true);
  check('a key called __proto__ changes nothing', (parseElements(omm({}).replace('{', '{"__proto__":{"bad":1},')), ({}).bad === undefined), true);
  const rec = (t0) => parseRecording(`time,freq_hz\n${Array.from({ length: 20 }, (_, k) => `${new Date(t0 + k * 5000).toISOString()},437800000`).join('\n')}`, 437.8e6).error ?? 'taken';
  check('a recording from 2026 is taken', rec(Date.UTC(2026, 11, 20)) === 'taken', true);
  check('one from 1950 or 2070 is refused: the clock does not reach', [1950, 2070].every((y) => /outside 1960/.test(rec(Date.UTC(y, 0, 1)))), true);

  mark('calendar file');
  const when = Date.UTC(2026, 11, 20, 6, 59, 1), ics = (name, more = {}) => passCalendar({ name, f: 437.8e6, rates: [-6, 0, 6], lat: 39, lon: -77, now: when, ...more,
    pass: { rise: when, peak: when + 270000, set: when + 546000, maxEl: 0.22, riseAz: 3, peakAz: 2.3, setAz: 1.1 } });
  const good = ics('ISS'), bare = good.replace(/\r\n /g, '');
  check('starts and ends with the pass, in UTC', good.includes('DTSTART:20261220T065901Z\r\nDTEND:20261220T070807Z\r\n'), true);
  check('says which way to look and what to tune to', bare.includes('SUMMARY:ISS pass\\, 13° up in the SE') && bare.includes('Tune from 437.8088 MHz\\, through 437.8000 at the top\\, to 437.7912') && bare.includes('39° N\\, 77° W'), true);
  check('no line is over 75 bytes, and every one ends CRLF', good.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75) && !/[^\r]\n/.test(good), true);
  const evil = ics('X\r\nEND:VEVENT\r\nATTACH:http://x;a,b\\');
  check('a name cannot add lines of its own', evil.split('\r\n').filter((l) => /^(ATTACH|END:VEVENT)/.test(l)).length, 1, 0);
  check('a silent satellite gives no frequency', ics('NOAA 15', { f: null }).includes('MHz'), false);
  check('the same pass keeps its identity', /UID:.*/.exec(good)[0] === /UID:.*/.exec(ics('ISS', { now: when + 1e6 }))[0], true);

  mark('the page is locked down');
  const file = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'), html = file('index.html');
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
  check('it has a policy that allows no inline code and no outside host', /script-src 'self';/.test(csp) && /connect-src 'none'/.test(csp) && !/unsafe|https?:|\*/.test(csp), true);
  check('the policy comes before anything it should govern', html.indexOf('Content-Security-Policy') < html.search(/<(script|link)/), true);
  check('every script is a file', (html.match(/<script(?![^>]*\bsrc=)/g) ?? []).length, 0, 0);
  const flow = file('.github/workflows/deploy.yml').match(/uses: .*/g);
  check('every GitHub Action is pinned to a commit', flow.length >= 5 && flow.every((l) => /@[0-9a-f]{40} # v\d/.test(l)), true);

  mark('mission: links round-trip');
  for (const sat of FLEET.map((s) => s.id)) {
    const a = open({ t0: T0, dt: '5000', sat });
    a.mission.edit({ i: 1 }); // now it is your own orbit
    const link = Object.fromEntries(Object.entries({ ...a.clock.getState(), ...a.mission.getState() }).map(([k, v]) => [k, String(v)]));
    const b = open(link), t = a.clock.ms + DAY * 1000;
    check(`${sat}, edited and shared: same place a day on (km)`, norm(sub(a.mission.orbit.at(t).r, b.mission.orbit.at(t).r)), 0, 0.05);
  }
  mark('mission: editing');
  const m = open({ t0: T0, dt: '40000' }), before = m.mission.orbit.at(m.clock.ms);
  m.mission.edit({});
  const after = m.mission.orbit.at(m.clock.ms);
  check('taking over the ISS does not make it jump (only SGP4’s ripples, km)', norm(sub(before.r, after.r)) < 30, true);
  check('its frequency comes along', m.mission.info.f, 437.8e6, 0);
  m.mission.pick('goes');
  check('picking a preset again restores it', m.mission.orbit.fullName === 'sgp4' && m.mission.info.id === 'goes', true);
  const far = open({ t0: String(Date.UTC(2050, 0, 1) / 1000), sat: 'iss' });
  check('a date SGP4 cannot reach still gives a position', far.mission.orbit.at(far.clock.ms).r.every(Number.isFinite), true);

  mark('tabs: every satellite, both models');
  const run = (state, model = 'f', t = tab) => {
    const o = open(state), shell = Object.assign(fakeShell(), { clock: o.clock, mission: o.mission });
    if (t.models) t.model = model;
    t.init(shell, o.st); t.compute();
    return { shell, rows: t.readouts(), err: t.modelError?.() };
  };
  for (const t of TABS) for (const s of FLEET) for (const model of t.models ? ['s', 'f'] : ['f']) {
    const { rows, err } = run({ t0: T0, sat: s.id, el_fr: model === 's' ? 'e' : 's' }, model, t);
    const text = [err?.value, t.status(), ...rows.map((r) => `${r.value ?? ''}${r.warn ?? ''}`)].join(' ');
    check(`${t.id}, ${s.id}, ${model}: readouts are clean`, /NaN|undefined|Infinity/.test(text), false);
    check(`${t.id}, ${s.id}: the retired say so`, rows.some((r) => r.warn?.includes(s.since ?? 'no date')), s.status === 'retired');
    if (model === 'f') check(`${t.id}, ${s.id}: CSV is clean`, /NaN|undefined|Infinity/.test(t.csv()), false);
  }
  const row = (rows, k) => rows.find((r) => r.label.startsWith(k))?.value;
  const goes = run({ t0: T0, sat: 'goes', lat: '40', lon: '-75' }).rows;
  check('GOES-19 is always up from 40° N, 75° W', row(goes, 'Passes') === 'always up', true);
  check('its path loss, near 188.5 dB', parseFloat(row(goes, 'Path loss')), 188.5, { abs: 0.2 });
  check('an orbit into the ground is called out', run({ t0: T0, sat: 'own', sma: '9000', ecc: '0.5' }).rows.some((r) => r.warn?.includes('through the Earth')), true);
  const low = run({ t0: T0, sat: 'own', sma: '6796', ecc: '0', inc: '10', te: T0, lat: '60' }).rows;
  check('a 10° orbit never rises at 60° N', row(low, 'Passes') === '0', true);
  run({ t0: T0 });
  const csv = tab.csv().trim().split('\n');
  check('CSV has a header and one row a minute', csv.length, 1442, 0);

  mark('contract');
  const ids = [...FLEET.map((x) => x.id)];
  for (const t of TABS) {
    const keys = [...Object.keys(t.getState()), `${t.prefix}_mdl`, ...SHARED_KEYS, 'pass'];
    check(`${t.id}: every thing to explore uses keys and satellites that exist`, t.explore.length >= 4 && t.explore.every(([text, set]) => text.length > 20 && (!set || (Object.keys(set).every((k) => keys.includes(k)) && (!set.sat || ids.includes(set.sat))))), true);
    check(`${t.id}: has an About entry`, Boolean(INFO[t.id]), true);
    check(`${t.id}: every URL key carries its prefix`, Object.keys(t.getState()).every((k) => k.startsWith(`${t.prefix}_`)), true);
    check(`${t.id}: what it forgets with the satellite is a setting it has`, (t.satKeys ?? []).every((k) => k in t.getState()), true);
    check(`${t.id}: no key clashes with a shared one`, Object.keys(t.getState()).some((k) => SHARED_KEYS.includes(k)), false);
  }
}
