// A pass as a calendar file (iCalendar, RFC 5545), so a phone can remind you to go outside.
//
// The satellite's name may have been pasted in, so every piece of text is escaped: a stray
// newline must not be able to start a line of its own.

import { compass } from './passes.js';
import { doppler } from './frames.js';
import { DEG } from './const.js';

const esc = (s) => String(s).replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
const stamp = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const hms = (ms) => new Date(ms).toISOString().slice(11, 19);

/** Lines may hold 75 bytes; a longer one carries on after a newline and a space. */
function fold(line) {
  const out = [], size = (s) => new TextEncoder().encode(s).length;
  let cur = '';
  for (const c of line) { if (size(cur + c) > 75) { out.push(cur); cur = ' '; } cur += c; }
  return [...out, cur].join('\r\n');
}

/**
 * pass: one from findPasses that rises and sets. f: the downlink in Hz, or null if it is silent.
 * rates: range rate at the start, the top and the end, km/s. lat, lon: degrees. notes: warnings to carry along.
 */
export function passCalendar({ name, pass: p, f, rates, lat, lon, notes = [], now }) {
  const up = Math.round(p.maxEl / DEG), mhz = (rate) => ((f + doppler(f, rate)) / 1e6).toFixed(4);
  const text = [
    `Rises ${hms(p.rise)} UTC in the ${compass(p.riseAz)}`,
    `Highest ${hms(p.peak)} UTC, ${up}° up in the ${compass(p.peakAz)}`,
    `Sets ${hms(p.set)} UTC in the ${compass(p.setAz)}`,
    ...(f ? [`Tune from ${mhz(rates[0])} MHz, through ${mhz(rates[1])} at the top, to ${mhz(rates[2])}`] : []),
    `Seen from ${Math.abs(lat)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon)}° ${lon < 0 ? 'W' : 'E'}`,
    ...notes,
  ].join('\n');
  // the same pass always gets the same UID, so adding it again updates it
  const uid = [name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), Math.round(p.peak / 60000), lat, lon].join('_');
  return `${[
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LC-Linkous//Satellite Link Lab//EN',
    'BEGIN:VEVENT', `UID:${uid}@satellite-link-lab`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(p.rise)}`, `DTEND:${stamp(p.set)}`,
    `SUMMARY:${esc(`${name} pass, ${up}° up in the ${compass(p.peakAz)}`)}`, `DESCRIPTION:${esc(text)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT10M', `DESCRIPTION:${esc(`${name} rises in 10 minutes, in the ${compass(p.riseAz)}`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n')}\r\n`;
}
