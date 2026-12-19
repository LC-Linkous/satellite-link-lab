// Reading a recorded Doppler curve from a text file: one row per measurement, with a time and a
// frequency. Anything else in the file is ignored. Text from a file is untrusted, so it is capped,
// read as numbers only, and refused with a reason.

export const FILE_MAX = 8e6, KEEP = 800;
const FIRST = Date.UTC(1960, 0, 1), LAST = Date.UTC(2055, 0, 1); // the days the clock bar can show
const fail = (error) => ({ error });

function readTime(s) {
  const t = s.trim();
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(t)) return Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(t) ? t.replace(' ', 'T') : `${t.replace(' ', 'T')}Z`); // no zone means UTC
  const v = Number(t);
  if (!t || !Number.isFinite(v)) return NaN;
  return v > 1e11 ? v : v > 1e8 ? v * 1000 : NaN; // Unix time in ms or s
}

/**
 * CSV, semicolon or tab separated → { t: [ms], f: [Hz], rows, skipped }, or { error }.
 * Columns are found by their headings: one with "time", "utc" or "date", and one with "freq",
 * "receive" or "carrier" (in Hz, kHz or MHz), or else "doppler", "shift" or "offset", which is
 * added to `nominal`. Without headings, the first two columns are used.
 */
export function parseRecording(text, nominal) {
  const s = String(text ?? '');
  if (!s.trim()) return fail('That file is empty.');
  if (s.length > FILE_MAX) return fail('That file is too large. Thin it out to one reading a second or so.');
  const lines = s.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim() && !/^\s*[#%]/.test(l));
  const sep = [',', ';', '\t'].map((c) => [c, lines[0].split(c).length]).sort((a, b) => b[1] - a[1])[0];
  if (sep[1] < 2) return fail('Each row needs a time and a frequency, separated by a comma.');
  const cut = (l) => l.split(sep[0]).map((x) => x.trim().replace(/^"|"$/g, ''));
  const head = cut(lines[0]), titled = !Number.isFinite(readTime(head[0])) || !Number.isFinite(Number(head[1]));
  let ti = 0, fi = 1, shift = false, unit = 0;
  if (titled) {
    const names = head.map((x) => x.toLowerCase()), find = (re) => names.findIndex((x) => re.test(x));
    ti = find(/time|utc|date/); fi = find(/freq|receive|carrier/);
    if (fi < 0) { fi = find(/doppler|shift|offset/); shift = fi >= 0; }
    if (ti < 0) return fail('No time column. Name one “time”.');
    if (fi < 0) return fail('No frequency column. Name one “frequency_Hz” or “doppler_Hz”.');
    unit = /ghz/.test(names[fi]) ? 1e9 : /mhz/.test(names[fi]) ? 1e6 : /khz/.test(names[fi]) ? 1e3 : /hz/.test(names[fi]) ? 1 : 0;
  }
  const rows = [];
  let skipped = 0;
  for (const l of lines.slice(titled ? 1 : 0)) {
    const c = cut(l), t = readTime(c[ti] ?? ''), v = c[fi] ? Number(c[fi]) : NaN;
    if (Number.isFinite(t) && Number.isFinite(v)) rows.push([t, v]); else skipped++;
  }
  if (!rows.length) return fail('No row had both a time and a frequency. Times need a date, like 2026-12-20T08:35:00Z, or Unix seconds.');
  if (rows.length < 8) return fail(`Only ${rows.length} usable rows. The fit needs at least 8.`);
  rows.sort((a, b) => a[0] - b[0]);
  if (!unit) unit = shift || Math.abs(rows[rows.length >> 1][1]) > 1e5 ? 1 : 1e6; // unlabelled: 437.8 must be MHz
  const span = rows[rows.length - 1][0] - rows[0][0];
  if (span < 20000) return fail('The recording is shorter than 20 seconds, too short to show a curve.');
  if (span > 86400000) return fail('The recording is longer than a day. Cut out one pass.');
  if (rows[0][0] < FIRST || rows[rows.length - 1][0] > LAST) return fail('Those times are outside 1960 to 2054. Check the time column.');
  const f = rows.map((r) => (shift ? nominal : 0) + r[1] * unit), mid = f[f.length >> 1];
  if (!(mid > 1e6 && mid < 1e11)) return fail('Those frequencies are outside 1 MHz to 100 GHz. Check the units in the heading.');
  const every = Math.max(1, Math.ceil(rows.length / KEEP)), pick = rows.map((_, k) => k).filter((k) => k % every === 0);
  return { t: pick.map((k) => rows[k][0]), f: pick.map((k) => f[k]), rows: rows.length, skipped };
}
