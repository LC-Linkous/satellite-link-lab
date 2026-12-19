// How the tabs write numbers.
import { DEG } from '../core/const.js';

export const km = (v) => `${Math.round(v).toLocaleString('en-US')} km`;
export const deg = (v, n = 1) => `${(v / DEG).toFixed(n)}°`;
const here = new Intl.DateTimeFormat([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }), hereTime = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' });
/** A moment on this device's clock: "Sat 07:00 PM", or without the day. Null where that is UTC anyway. */
export const local = (ms, day = true) => (new Date(ms).getTimezoneOffset() ? (day ? here : hereTime).format(ms) : null);
/** Seconds → "9.4 min" or "11 h 58 min". */
export function dur(s) {
  if (s < 3600) return `${(s / 60).toFixed(1)} min`;
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
export const hz = (f) => (Math.abs(f) >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(1)} Hz`);
/** Put a sign in front of a number already written out. */
export const signed = (text, v) => (v < 0 ? '−' : '+') + text.replace('-', '');
export const latText = (v, n = 1) => `${Math.abs(v).toFixed(n)}°${v < 0 ? 'S' : 'N'}`;
export const lonText = (v, n = 1) => `${Math.abs(v).toFixed(n)}°${v < 0 ? 'W' : 'E'}`;
export const clock24 = (h) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const MODEL = { kepler: 'Kepler', j2: 'J2 drift', sgp4: 'SGP4' };
