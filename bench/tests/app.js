// The app layer under a minimal fake DOM: link sanitizing, the clock, the mission, and the tab
// running its real init → compute → readouts. Drawing is the browser smoke test's job.

import { installFakeDom, fakeShell } from '../fakedom.js';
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
  check('and still give a position', wild.mission.orbit.at(wild.clock.ms).r.every(Number.isFinite), true);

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
    check(`${t.id}: no key clashes with a shared one`, Object.keys(t.getState()).some((k) => SHARED_KEYS.includes(k)), false);
  }
}
