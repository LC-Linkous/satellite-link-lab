// Reading published element sets: OMM as JSON (the current format) and TLE (the old one, which
// has no room for the six-digit catalog numbers in use since July 2026).
//
// Pasted text is untrusted. Everything is size-capped, parsed as data, range-checked, and
// refused with a sentence a person can act on.

import { twoline2satrec, json2satrec } from '../vendor/satellite/index.js';
import { satrecEpochMs, sgp4At } from './propagate.js';
import { RE } from './const.js';

export const PASTE_MAX = 20000;
const fail = (error) => ({ error });
// SGP4 steps a high orbit from its epoch to the moment asked for, half a day at a time, so an epoch
// thousands of years off would freeze the page. The years are the ones a TLE can hold.
const EPOCH_YEARS = [1957, 2056];
const cleanName = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 40) || 'Pasted satellite';

const checksum = (line) => { let s = 0; for (const c of line.slice(0, 68)) s += c === '-' ? 1 : c >= '0' && c <= '9' ? +c : 0; return s % 10; };

/** The numbers SGP4 needs from an OMM record, with the range each must lie in. */
const OMM_RANGES = {
  MEAN_MOTION: [0.05, 18], ECCENTRICITY: [0, 0.99], INCLINATION: [0, 180],
  RA_OF_ASC_NODE: [-360, 360], ARG_OF_PERICENTER: [-360, 360], MEAN_ANOMALY: [-360, 360],
};

function finish(name, satrec) {
  if (!satrec || satrec.error) return fail('SGP4 could not use these elements.');
  const epochMs = satrecEpochMs(satrec), s = sgp4At(satrec, epochMs);
  if (!s) return fail('SGP4 could not use these elements.');
  if (s.mean.a * (1 - s.mean.e) < RE) return fail('This orbit passes through the Earth.');
  return { name: cleanName(name), satrec, epochMs };
}

function parseTle(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  const at = lines.findIndex((l, k) => l.startsWith('1 ') && lines[k + 1]?.startsWith('2 '));
  if (at < 0) return fail('No element set found. Paste OMM JSON, or the two lines of a TLE.');
  const [l1, l2] = [lines[at], lines[at + 1]];
  for (const [l, n] of [[l1, 1], [l2, 2]]) {
    if (l.length !== 69) return fail(`TLE line ${n} should be 69 characters long; this one is ${l.length}.`);
    if (checksum(l) !== +l[68]) return fail(`TLE line ${n} fails its checksum, so a character is wrong somewhere.`);
  }
  if (l1.slice(2, 7) !== l2.slice(2, 7)) return fail('The two TLE lines are for different satellites.');
  const name = at > 0 ? lines[at - 1].replace(/^0 /, '') : `Catalog ${l1.slice(2, 7).trim()}`;
  return finish(name, twoline2satrec(l1, l2));
}

/** Space-Track sends numbers as strings. Anything else (true, [], null) is not a number. */
const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);

function parseOmm(text) {
  let d;
  try { d = JSON.parse(text); } catch { return fail('That looks like JSON but does not parse.'); }
  if (Array.isArray(d)) d = d[0]; // a query returns a list; take the first
  if (!d || typeof d !== 'object') return fail('No element set found in that JSON.');
  const rec = {
    OBJECT_NAME: cleanName(d.OBJECT_NAME), OBJECT_ID: String(d.OBJECT_ID ?? '').slice(0, 12) || '2000-001A',
    EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 0, REV_AT_EPOCH: 0,
  };
  for (const [k, [lo, hi]] of Object.entries(OMM_RANGES)) {
    const v = num(d[k]);
    if (!Number.isFinite(v)) return fail(`${k} is missing or is not a number.`);
    if (v < lo || v > hi) return fail(`${k} = ${v} is out of range (${lo} to ${hi}).`);
    rec[k] = v;
  }
  for (const k of ['BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT', 'NORAD_CAT_ID']) rec[k] = Number.isFinite(num(d[k])) ? num(d[k]) : 0;
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)Z?$/.exec(String(d.EPOCH ?? ''));
  const day = m && m[1].slice(0, 19), ms = day ? Date.parse(`${day}Z`) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== day) return fail('EPOCH is missing or is not a date like 2026-12-18T12:00:00.'); // 31 February is not a date
  const year = +day.slice(0, 4), [lo, hi] = EPOCH_YEARS;
  if (year < lo || year > hi) return fail(`EPOCH is in the year ${year}. It should be between ${lo} and ${hi}.`);
  rec.EPOCH = m[1];
  return finish(rec.OBJECT_NAME, json2satrec(rec));
}

/** Text → { name, satrec, epochMs }, or { error } with a sentence saying what is wrong. */
export function parseElements(text) {
  const t = String(text ?? '').trim();
  if (!t) return fail('Paste an element set first.');
  if (t.length > PASTE_MAX) return fail('That is too much text. Paste one satellite at a time.');
  try { return /^[[{]/.test(t) ? parseOmm(t) : parseTle(t); } catch { return fail('SGP4 could not use these elements.'); }
}
