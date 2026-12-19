// Everything that arrives in a URL is untrusted: a share link can be edited by anyone before
// someone else opens it. This module is the one gate. It is pure (no DOM), so the bench tests it
// directly.
//
//   - Only known keys survive: the tab, the shared keys, and those starting with a tab's prefix.
//     Everything else is dropped, including __proto__ and friends.
//   - Values are length-capped before any tab sees them.
//   - Numbers, choices and booleans are then validated by the tab's getNum / getStr / getBool
//     (clamped to the slider's range, or replaced by the default if not one of the options).

export const VALUE_MAX = 64;
/** Keys shared by every tab: the clock (app/clock.js), the satellite and the station (app/mission.js). */
export const SHARED_KEYS = ['t0', 'dt', 'rate', 'sat', 'te', 'f', 'pol', 'lat', 'lon', 'sma', 'ecc', 'inc', 'raan', 'argp', 'ma'];

/** Keep only known keys, with values of sane length. Returns a plain object with no prototype. */
export function cleanState(raw, tabPrefixes) {
  const out = Object.create(null);
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (typeof v !== 'string' || v.length > VALUE_MAX) continue;
    if (!/^[a-z][a-zA-Z0-9_-]{0,23}$/.test(k)) continue;
    if (k === 'tab' || SHARED_KEYS.includes(k) || tabPrefixes.some((p) => k.startsWith(`${p}_`))) out[k] = v;
  }
  return out;
}
