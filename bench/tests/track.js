// The ground track, against closed forms and one published appointment.

import { parseElements } from '../../core/elements-io.js';
import { byId, elementText } from '../../core/fleet.js';
import { createOrbit, sgp4At } from '../../core/propagate.js';
import { period } from '../../core/kepler.js';
import { look, sunDirection, rotZ, gmst } from '../../core/frames.js';
import * as T from '../../core/track.js';
import { RE, DEG, DAY, OMEGA_E, dot } from '../../core/const.js';

const T0 = Date.UTC(2026, 11, 20);
export const orbitOf = (id, t = T0) => { const { satrec } = parseElements(elementText(byId(id))); return createOrbit({ el: sgp4At(satrec, t).mean, epochMs: t, satrec }); };

export function trackChecks(check, mark) {
  mark('track: crossings and shift');
  const el = { a: 7000, e: 0.001, i: 0.9, raan: 1, argp: 2, M: 3 }, o = createOrbit({ el, epochMs: T0 }), P = period(el.a);
  const k = T.equatorCrossings((t) => o.at(t, 'simple'), T0, P, 4);
  check('one crossing per period (s)', (k[3].t - k[0].t) / 3000, P, 1e-7);
  check('Kepler’s track shifts by the Earth’s turn', T.lapShift(k[0], k[1]), -OMEGA_E * P, 1e-6);
  check('the crossing is on the equator (km)', o.at(k[1].t, 'simple').r[2], 0, 0.01);
  check('solar noon is where the Sun is, give or take the equation of time (h)', T.solarTime(T0, T.subsolar(T0).lon), 12, { abs: 0.28 });
  // WMO OSCAR lists Meteor-M N2-4 as crossing at 15:00 going north: space.oscar.wmo.int/satellites/view/meteor_m_n2_4
  const m = orbitOf('meteor'), laps = T.equatorCrossings((t) => m.at(t), T0, period(m.el.a), 30);
  check('Meteor-M2 4 crosses near its published 15:00', laps[0].solar, 15, { abs: 0.5 });
  check('and keeps to it for two days (h)', Math.max(...laps.map((x) => Math.abs(x.solar - laps[0].solar))), 0, 0.02);

  mark('track: footprint and latitude');
  const iss = orbitOf('iss');
  let worst = 0;
  for (let j = 0; j < 12; j++) { const t = T0 + j * 431000, s = iss.at(t); for (const [lat, lon] of T.footprintRing(s.r, t, 24)) worst = Math.max(worst, Math.abs(look({ lat: lat * DEG, lon: lon * DEG, h: 0 }, s.r, s.v, t).el / DEG)); }
  check('from the edge of the footprint it sits on the horizon (degrees; the ellipsoid allows 0.6)', worst, 0, 0.6);
  check('geostationary satellites see 42.4% of the Earth', (1 - RE / 42164.17) / 2, 0.4244, 1e-3);
  const share = T.latitudeShare({ e: 0, i: 51.6 * DEG, argp: 0 });
  check('shares add up', share.reduce((a, b) => a + b, 0), 100, 1e-9);
  // round orbit: share between φ1 and φ2 is (asin(sinφ2/sin i) − asin(sinφ1/sin i))/π
  check('share from 0° to 5°', share[18], (100 * Math.asin(Math.sin(5 * DEG) / Math.sin(51.6 * DEG))) / Math.PI, 0.01);
  check('never past the inclination', share.slice(0, 7).every((v) => v === 0) && share[7] > 0, true);
  check('a backward orbit reaches 180° − i', T.latitudeLimit(98.7 * DEG) / DEG, 81.3, 1e-9);
  const trk = T.groundTrack((t) => iss.at(t), T0, DAY, 2000);
  check('the ISS track tops out at its inclination, plus the ellipsoid’s 0.2°', Math.max(...trk.lat), 51.82, { abs: 0.05 });
  const s = T.subsolar(T0), u = [Math.cos(s.lat) * Math.cos(s.lon), Math.cos(s.lat) * Math.sin(s.lon), Math.sin(s.lat)];
  check('the Sun is overhead at the subsolar point', dot(u, rotZ(sunDirection(T0), gmst(T0))), 1, 1e-12);
}
