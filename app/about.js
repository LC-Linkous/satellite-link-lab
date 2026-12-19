// The About page: what each tab shows, how its numbers are computed, and the equations.
// An equation is [title, TeX, what it says, [[symbol in TeX, its meaning], ...]].

import { el } from './ui.js';
import { typeset } from './tex.js';
import { SEMESTER, REPO } from './version.js';
import { FLEET, CHECKED } from '../core/fleet.js';

const S = String.raw;

export const INFO = {
  elements: {
    what: 'A satellite, its orbit and the Earth in 3D, with one slider for each of the six numbers that fix an orbit. Your station is on the globe, and a line joins it to the satellite whenever the satellite is above your horizon. The ring on the ground is everywhere that can see it at that moment.',
    how: 'Kepler’s equation is solved by Newton’s method. The full model is SGP4 for satellites with published elements, because those elements are fitted to SGP4 and mean nothing exact without it. For an orbit you design it is J2 drift: the same ellipse, with its plane, perigee and timing turning at the steady rates the Earth’s bulge causes. Both models start from the same elements at the time on the left of the clock bar, so the gap between them is what the simple model has lost since then. Right at the start the gap is not quite zero, because SGP4 also includes ripples within each orbit, usually a few kilometres. Positions are turned into bearing, elevation and range on the WGS 84 ellipsoid. The globe itself is drawn as a sphere, and the Sun’s direction comes from a low-precision almanac formula.',
    eqs: [
      ['Kepler’s equation', S`M = E - e \sin E, \qquad \tan\frac{\nu}{2} = \sqrt{\frac{1+e}{1-e}}\,\tan\frac{E}{2}`,
        'M runs like a clock, which makes it easy to predict but is not where the satellite is. The first equation turns it into E, and the second into the true angle from perigee. There is no formula for E, so it is found by guessing and correcting.',
        [['M', 'mean anomaly: the fraction of the orbit’s time used up, as an angle'], ['E', 'eccentric anomaly, the go-between'], [S`\nu`, 'true anomaly: the real angle from perigee'], ['e', 'eccentricity']]],
      ['Period', S`T = 2\pi\sqrt{\frac{a^3}{\mu}}`,
        'Only the size matters. A long thin orbit and a round one with the same a take exactly the same time.',
        [['a', 'semi-major axis'], [S`\mu`, 'the Earth’s gravity, 398 600.4 km³/s²']]],
      ['Drift of the orbit plane', S`\dot\Omega = -\frac{3}{2}\, n\, J_2 \left(\frac{R_E}{a(1-e^2)}\right)^{2} \cos i`,
        'The bulge at the equator twists the orbit plane round. Lean the orbit just past the poles and the twist matches the Sun’s yearly trip round the sky, which is how weather satellites cross you at the same hour every day.',
        [['n', 'mean motion, 2π/T'], ['J_2', 'size of the bulge’s effect, 0.00108263'], ['R_E', 'the Earth’s equatorial radius'], ['i', 'inclination']]],
      ['Doppler shift', S`\Delta f = -\frac{\dot\rho}{c}\, f`,
        'Only motion towards or away from you counts. Overhead the satellite is at its closest and moving sideways, so the shift passes through zero there, exactly when it is changing fastest.',
        [[S`\dot\rho`, 'range rate: how fast the distance to you grows'], ['f', 'the frequency it transmits'], ['c', 'the speed of light']]],
      ['Free-space path loss', S`L = 20\log_{10}\frac{4\pi\rho f}{c}`,
        'The same term as in the RF Propagation Lab. What is new is that the range now moves, so the loss does too.',
        [[S`\rho`, 'range to the satellite'], ['f', 'frequency']]],
    ],
    look: ['In the view fixed to the stars the ellipse holds still. In the view fixed to the Earth, GOES-19 shrinks to a dot.', 'In a low orbit, one day is enough to put the Kepler satellite hundreds of kilometres off.', 'The inclination is also the highest latitude a satellite passes over.'],
  },
  track: {
    what: 'The orbit laid out on a flat map, from the present moment for as many laps as you ask. The thick green stretches are where the satellite is above your horizon, and the ring is everywhere that can see it now. Below, where each lap crosses the equator going north, labelled with the solar time there, and how long the satellite spends at each latitude.',
    how: 'Each position is turned from the frame of the stars into the turning Earth’s by sidereal time, then into latitude and longitude on the WGS 84 ellipsoid. Crossings are found by stepping along the orbit and bisecting. Solar time is mean solar time: UTC plus four minutes for each degree east. The time at each latitude comes from the ellipse alone, sampled evenly in time.',
    eqs: [
      ['Shift per lap', S`\Delta\lambda = -(\omega_E - \dot\Omega)\,T`,
        'In the time of one lap the Earth turns under the orbit, so the next crossing is farther west. The orbit plane’s own drift changes the answer a little.',
        [[S`\omega_E`, 'the Earth’s spin, 360° in 23 h 56 min'], [S`\dot\Omega`, 'drift of the orbit plane'], ['T', 'time from one crossing to the next']]],
      ['Latitude of the point below', S`\sin\varphi = \sin i\,\sin(\omega + \nu)`,
        'It never passes the inclination. Near the top of its climb the track runs almost level, so the satellite lingers there.',
        [[S`\varphi`, 'latitude (geocentric)'], ['i', 'inclination'], [S`\omega + \nu`, 'angle round the orbit from the equator']]],
      ['Size of the footprint', S`\cos\rho = \frac{R_E}{r}`,
        'The edge is where the satellite sits exactly on the horizon. A geostationary satellite sees about 42% of the Earth; the ISS sees about 3%.',
        [[S`\rho`, 'angle at the Earth’s centre, from below the satellite to the edge'], ['r', 'distance from the Earth’s centre']]],
    ],
    look: ['Meteor-M2 4 crosses the equator at the same solar time on every lap. The ISS does not.', 'A GPS orbit makes two laps in a sidereal day, so its track closes on itself.', 'GOES-19 barely has a track at all.'],
  },
  pass: {
    what: 'One trip across your sky. The sky plot is the view looking straight up, with the horizon round the rim. Beside it is the Doppler shift, and below, the elevation with the path loss drawn upside down, so higher is better. The list has every pass for three days; pressing Show moves the clock to it.',
    how: 'Elevation is sampled along the orbit, each peak and dip is refined by golden-section search, and the rise and set are then found by bisection to about a millisecond. Finding the peaks first is what catches a pass that only just clears the horizon. Doppler comes from the range rate measured in the turning Earth’s frame, so the Earth’s spin is included. The atmosphere bends real signals slightly over the horizon, which adds a few seconds at each end; that is left out.',
    eqs: [
      ['Range from elevation', S`\rho = \sqrt{r^2 - R_E^2\cos^2\varepsilon} - R_E\sin\varepsilon`,
        'Overhead, the range is just the altitude. On the horizon it is several times more, which is why low passes are weak.',
        [[S`\rho`, 'range to the satellite'], ['r', 'its distance from the Earth’s centre'], [S`\varepsilon`, 'elevation above your horizon']]],
      ['What to tune to', S`f_{rx} = f\left(1 - \frac{\dot\rho}{c}\right)`,
        'High while it approaches, low once it has passed. The shift grows with frequency, so 437 MHz needs retuning during a pass and 137 MHz often does not.',
        [[S`f_{rx}`, 'the frequency you receive'], ['f', 'the frequency it sends'], [S`\dot\rho`, 'range rate, negative while it approaches']]],
    ],
    look: ['In a low orbit the Doppler curve is steepest near the highest point of the pass, and steeper still for a high pass.', 'Passes come in groups, an orbit apart, then go quiet for hours.', 'GOES-19 has one pass, and it never ends.'],
  },
  link: {
    what: 'The link budget of the pass, with the distance changing as the satellite moves. The green part of the first plot is when you could use the signal. The waterfall adds up every gain and loss at this moment, or at the top of the next pass if it is not up yet. The bars beside it show where the noise comes from, and the table runs the same pass with every antenna.',
    how: 'Noise is added up in kelvin: the sky and the background behind it, the air, the ground the antenna sees, noise from people, the feedline and the receiver. Galactic and man-made noise follow the lines in ITU-R P.372. Its man-made measurements stop at 250 MHz, and the tab says so when it goes past that; they were also made with short vertical antennas, so a beam pointed at the sky may do better. An aimed antenna is a smooth round beam, and the share of it that dips below the horizon sees a 290 K ground. The fixed antennas are ideal shapes: a half-wave vertical, and a circular one whose gain falls as the square root of the sine of elevation. What each signal needs is a working figure, 10 dB for FM and textbook values plus 2 dB for the digital ones, so trust comparisons more than the last decibel.',
    eqs: [
      ['The link budget', S`M = \mathrm{EIRP} - L_{path} - L_{air} - L_{pol} + G - L_{line} - N - (C/N)_{req}`,
        'All in decibels, so it simply adds. During a pass the path and the antenna’s gain both change, and which one wins depends on the antenna.',
        [['M', 'margin: above zero, you hear it'], [S`\mathrm{EIRP}`, 'power sent towards you, as if it went equally in all directions'], ['G', 'your antenna’s gain towards the satellite'], ['N', 'noise power in the signal’s bandwidth'], [S`(C/N)_{req}`, 'what the signal needs over the noise; negative for GPS, which is spread out on purpose']]],
      ['Noise', S`N = k\,T_{sys}\,B, \qquad T_{sys} = \frac{T_{ant}}{L} + T_0\left(1 - \frac1L\right) + T_0\,(F - 1)`,
        'At 137 MHz the antenna hears thousands of kelvin, so a better receiver hardly helps. At 1.7 GHz it hears tens, and every part of the receiver counts.',
        [['k', 'Boltzmann’s constant'], ['B', 'bandwidth'], [S`T_{ant}`, 'what the antenna hears'], ['L', 'feedline loss, as a ratio'], ['F', 'receiver noise factor'], ['T_0', '290 K']]],
      ['Pointing loss', S`L_{point} = 12\left(\frac{\theta}{\theta_{3dB}}\right)^{2}\ \mathrm{dB}`,
        'More gain means a narrower beam. Miss by half the beamwidth and you lose 3 dB; miss by a whole one and you lose 12.',
        [[S`\theta`, 'how far off you are pointing'], [S`\theta_{3dB}`, 'beamwidth between the half-power points']]],
    ],
    look: ['A vertical whip has nothing overhead, so the signal fades in the middle of a high pass.', 'A big antenna held still can deliver less than a small one that sees the whole sky.', 'GPS closes its link from well below the noise.'],
  },
  doppler: {
    what: 'The Pass tab backwards. From a list of times and frequencies, the lab works out when the satellite was closest, how close, and the true frequency of its transmitter. The recording is made up, with errors you choose or that are hidden from you, or it is a file of your own. Orange readings are too far out of line to be real and are left out of the fit.',
    how: 'Both fits are least squares (Levenberg-Marquardt) started from a coarse search, and readings more than five spreads out are set aside until the set settles. The known orbit is moved in two ways only: later or earlier along its path, and swung round the Earth’s axis. A receiver clock that is wrong looks the same as a satellite that is late. The fly-by is a straight line at a constant speed. The ± are one standard deviation, from the scatter of the readings. They were checked on 924 made-up recordings of passes over six places from 34° S to 65° N: the truth was inside the ± 70% of the time, as it should be. Near the top of an orbit, or straight overhead, a late satellite and a swung orbit sound alike. The lab then gives 95% ranges instead, which held the truth in 95% of the same recordings. The bars nudge the satellite’s position and velocity at its closest point one at a time, then all together. Not included: a transmitter whose frequency drifts during the pass, and the small bending of signals in the air.',
    eqs: [
      ['A straight fly-by', S`f_{rx}(t) = f\left(1 - \frac{v}{c}\,\frac{v\,(t - t_0)}{\sqrt{d^2 + v^2 (t - t_0)^2}}\right)`,
        'The height of the S gives the speed, and its steepness gives the distance. Close and fast means a sharp drop; far away means a lazy one.',
        [['t_0', 'time of the closest point'], ['d', 'distance there'], ['v', 'speed'], ['f', 'what the transmitter really sends']]],
      ['Slope at the closest point', S`\left.\frac{df_{rx}}{dt}\right|_{t_0} = -\frac{f}{c}\,\frac{v^2}{d}`,
        'One number, read straight off the curve, gives the distance if you know the speed.',
        [['v', 'speed, about 7 km/s for a low orbit'], ['d', 'closest distance']]],
      ['What least squares does', S`\min_{\mathbf p}\ \sum_k \bigl[f_k - f_{rx}(t_k;\,\mathbf p)\bigr]^2`,
        'Change the unknowns until the curve runs through the readings as well as it can. How sharply the sum rises on either side of the best answer is what the ± measures.',
        [[S`\mathbf p`, 'the unknowns: frequency, lateness, swing'], ['f_k', 'a reading, taken at time t_k']]],
    ],
    look: ['With the rest of the orbit known, one pass finds the satellite to within a kilometre or so. With nothing known it is hopeless: turn the whole sky about you and the curve hardly changes.', 'If something is wrong that the fit may not change, the leftovers show a pattern instead of noise.', 'The right satellite leaves only noise. The wrong ones leave hundreds or thousands of hertz.'],
  },
};

const GENERAL = [
  { id: 'keys', title: 'Shortcuts', items: [
    'Space plays and pauses the clock. The left and right arrows move it a minute, or an hour with Shift. On the globe, the arrows turn it, and + and − zoom.',
    'Drop a recording anywhere on the page to open it in the Doppler fit tab.',
    'On the Pass tab, the marked pass can be added to your calendar, with a reminder ten minutes before it rises.',
    'This browser remembers your theme and your station, to the nearest degree. Nothing is sent anywhere.',
  ] },
  { id: 'limits', title: 'What is left out', items: [
    'J2 drift ignores drag, the Moon and the Sun. Low orbits lose height to drag, and high, long orbits like Molniya’s are pulled about by the Moon and Sun; there J2 alone can do worse than plain Kepler.',
    'SGP4 is itself a model. With fresh elements it is usually good to a few kilometres, and it gets worse by the day. The readouts show how old the elements are.',
    'Transmitter powers are the best figures found, and the ISS one is an assumption. Fading, rain, interference, and the satellite’s own tumbling and antenna pattern are left out.',
    'Light takes up to a seventh of a second to arrive from the highest satellites here, and clocks in orbit run at a slightly different rate. Together they move the Doppler shift by less than one part in a billion, under half a hertz at 437 MHz, so both are left out.',
    'The loss in the air is right for about 1 to 3 GHz. Above that it is a little too small, and rain, which is left out, starts to matter. An orbit of your own can use 30 MHz to 10 GHz.',
    'The Earth’s shadow is a plain cylinder, the atmosphere does not bend the signal, and UTC stands in for UT1.',
  ] },
];

function equation(title, tex, why, vars) {
  const dl = el('dl', { class: 'eq-vars' });
  for (const [sym, text] of vars) dl.append(el('dt', {}, typeset(sym)), el('dd', { text }));
  return el('div', { class: 'eq' }, el('div', { class: 'eq-title', text: title }), typeset(tex, true, 'eq-tex'), el('p', { class: 'eq-why', text: why }), dl);
}

export function renderAbout(tabs, go) {
  const page = el('article', { class: 'about-page' });
  const ext = (href, text) => el('a', { href, class: 'link', target: '_blank', rel: 'noopener', text });
  page.append(
    el('h1', { text: 'Satellite Link Lab' }),
    el('p', { text: 'Where will a satellite be, and can you hear it when it gets there? Orbital mechanics gives the geometry, and the geometry fills in the link budget. Everything runs in the page, and every view can be shared as a link.' }),
    el('p', { text: `Build: ${SEMESTER}. Exported files carry this tag in their names.` }),
  );
  for (const t of tabs) {
    const info = INFO[t.id];
    const open = el('a', { href: `?tab=${t.id}`, class: 'link', text: 'Open tab →' });
    open.addEventListener('click', (e) => { e.preventDefault(); go(t.id); });
    page.append(
      el('h2', { id: `about-${t.id}` }, el('span', {}, el('span', { class: 'about-group', text: t.group }), el('span', { text: t.title })), open),
      el('h3', { text: 'What it shows' }), el('p', { text: info.what }),
      el('h3', { text: 'How the numbers are computed' }), el('p', { text: info.how }),
      el('h3', { text: 'Equations' }), ...info.eqs.map((q) => equation(...q)),
      el('h3', { text: 'Look for' }), el('ul', {}, ...info.look.map((l) => el('li', { text: l }))),
    );
  }
  const links = (s) => {
    const all = [...s.source.map((u, k) => ext(u, k ? 'signal' : 'elements')), ...(s.eirpSource ? [ext(s.eirpSource, 'power')] : [])];
    return all.length ? all.flatMap((a, k) => (k ? [', ', a] : [a])) : ['none'];
  };
  const rows = FLEET.map((s) => el('tr', {}, el('td', { text: s.name }), el('td', { class: 'num', text: `${+(s.f / 1e6).toFixed(4)} MHz` }), el('td', { text: s.status === 'retired' ? `silent since ${s.since}` : s.status === 'example' ? 'invented orbit' : s.signal }), el('td', {}, ...links(s))));
  page.append(
    el('h2', { id: 'about-fleet', text: 'The satellites' }),
    el('p', { text: `Orbital data: Space-Track.org, by way of SatNOGS DB, checked ${CHECKED}. Element sets go stale within days, so paste a fresh one before planning a real pass.` }),
    el('div', { class: 'table-wrap' }, el('table', { class: 'sys-table' }, el('thead', {}, el('tr', {}, ...['Satellite', 'Downlink', 'Status', 'Sources'].map((h) => el('th', { text: h })))), el('tbody', {}, ...rows))),
  );
  for (const sec of GENERAL) page.append(el('h2', { id: `about-${sec.id}`, text: sec.title }), el('ul', {}, ...sec.items.map((l) => el('li', { text: l }))));
  page.append(
    el('h2', { id: 'about-source', text: 'Source, licence and reporting' }),
    el('p', {}, 'Plain ES modules with no build step, GPL-2.0, at ', ext(REPO, REPO.replace('https://', '')), '. SGP4 is ', ext('https://github.com/shashwatak/satellite-js', 'satellite.js'), ' (MIT), equations are typeset by KaTeX (MIT), and coastlines are from Natural Earth (public domain). All are shipped with the page, so nothing is fetched from elsewhere.'),
    el('p', { text: 'Something wrong or unclear? The Report button opens an issue form with a link to the exact view you were looking at.' }),
  );
  return page;
}
