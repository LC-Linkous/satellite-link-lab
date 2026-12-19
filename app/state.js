import { SEMESTER } from './version.js';
// URL state: every control that changes what you see is in the query string, so a
// pasted link reproduces the view exactly (noise included: it is seeded).
// Encoding: ?tab=analog&am_s=FM&am_k=2&...

export function readState() {
  const out = {};
  for (const [k, v] of new URLSearchParams(location.search)) out[k] = v;
  return out;
}

/** Small things this browser remembers between visits. Never required: storage may be blocked. */
export function recall(key) { try { return localStorage.getItem(`satellite-link-lab.${key}`); } catch { return null; } }
export function remember(key, value) { try { localStorage.setItem(`satellite-link-lab.${key}`, value); } catch { /* private mode */ } }

export function buildUrl(obj) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, typeof v === 'number' ? num(v) : String(v));
  }
  return `${location.origin}${location.pathname}?${params.toString()}`;
}

export function writeState(obj) {
  const url = buildUrl(obj);
  try { history.replaceState(null, '', url); } catch { /* sandboxed previews may refuse */ }
  return url;
}

export function num(v) {
  return Number.isFinite(v) ? String(Number(v.toPrecision(6))) : '';
}

export function getNum(state, key, fallback, min = -Infinity, max = Infinity) {
  const v = parseFloat(state[key]);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function getStr(state, key, fallback, allowed = null) {
  const v = state[key];
  if (v === undefined || v === '') return fallback;
  return allowed && !allowed.includes(v) ? fallback : String(v);
}

export function getBool(state, key, fallback) {
  return state[key] === undefined ? fallback : state[key] === '1';
}

export async function copyToClipboard(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

/** `analog-traces.csv` -> `analog-traces.spring-2027.csv`, so exported numbers trace to a build. */
export function taggedName(filename) {
  return filename.includes(`.${SEMESTER}.`) ? filename : filename.replace(/(\.[a-z0-9]+)$/i, `.${SEMESTER}$1`);
}

export function download(filename, data, mime = 'text/csv') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = taggedName(filename);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** CSV from named columns of equal length. */
export function toCsv(columns) {
  const names = Object.keys(columns), n = Math.max(...names.map((k) => columns[k].length));
  const rows = [names.join(',')];
  // numbers that are not finite (the DSB-SC phase-jump gaps) become empty cells, which spreadsheets read as missing
  for (let i = 0; i < n; i++) rows.push(names.map((k) => { const v = columns[k][i]; return typeof v === 'number' ? (Number.isFinite(v) ? num(v) : '') : (v ?? ''); }).join(','));
  return rows.join('\n') + '\n';
}
