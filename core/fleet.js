// The fleet. Element sets are the ones Space-Track published, by way of SatNOGS DB, on the date
// in `checked`; they go stale in days, so the page always shows their age. The two marked
// `example` are invented, typical orbits, not real satellites.
//
// eirp is the power it sends towards you, in dBm, with a note on where that comes from. mode is a key
// of SIGNALS and rig of ANTENNAS in core/satlink.js: a sensible starting point for the Link tab.
//
// f is the downlink in Hz. status: 'on' | 'retired' | 'example'.

export const CHECKED = '2026-12-18';
const db = (id) => `https://db.satnogs.org/satellite/${id}`;
const POES = 'https://ospo.noaa.gov/operations/poes/status.html';

export const FLEET = [
  { id: 'iss', group: 'Low orbit', name: 'ISS', f: 437.8e6, signal: 'FM voice repeater', status: 'on',
    eirp: 37, eirpNote: 'Assumed: 5 W into a simple antenna. No official figure found.', pol: 'linear', mode: 'fm', rig: 'yagi',
    note: 'Fast, close, and gone in about ten minutes.',
    tle: ['1 25544U 98067A   26351.51417285  .00004360  00000-0  84590-4 0  9993', '2 25544  51.6314 112.7510 0006962 138.7436 221.4080 15.49907948600171'],
    source: [db(25544), 'https://www.amsat.org/?p=5344'] },
  { id: 'meteor', group: 'Weather, polar', name: 'Meteor-M2 4', f: 137.9e6, signal: 'LRPT images', status: 'on',
    eirp: 37, eirpNote: 'About 5 W, as commonly reported for this series.', pol: 'circular', mode: 'lrpt', rig: 'turnstile', eirpSource: 'https://www.hackster.io/handiko/receiving-russian-s-satellite-weather-image-from-space-d4618d',
    note: 'Sun-synchronous: the bulge turns its orbit once a year, so it keeps pace with the Sun.',
    tle: ['1 59051U 24039A   26351.84525348 -.00000002  00000-0  18708-4 0  9995', '2 59051  98.7293 309.0710 0007234   7.5303 352.5982 14.22446452145372'],
    source: [db(59051), 'https://space.oscar.wmo.int/satellites/view/meteor_m_n2_4'] },
  { id: 'noaa15', group: 'Weather, retired', name: 'NOAA-15', f: 137.62e6, signal: 'APT images', status: 'retired', since: '19 August 2025',
    eirp: 37, eirpNote: 'About 37 dBm (5 W) when it was working.', pol: 'circular', mode: 'apt', rig: 'turnstile', eirpSource: 'https://en.wikipedia.org/wiki/Automatic_picture_transmission',
    note: 'The last satellite to send APT, after 27 years.',
    tle: ['1 25338U 98030A   26352.71204986  .00000062  00000-0  42985-4 0  9996', '2 25338  98.4974   8.2746 0010607 160.6538 199.5048 14.27192449487619'],
    source: [db(25338), POES] },
  { id: 'noaa18', group: 'Weather, retired', name: 'NOAA-18', f: 137.9125e6, signal: 'APT images', status: 'retired', since: '6 June 2025',
    eirp: 37, eirpNote: 'About 37 dBm (5 W) when it was working.', pol: 'circular', mode: 'apt', rig: 'turnstile', eirpSource: 'https://en.wikipedia.org/wiki/Automatic_picture_transmission',
    note: 'The first of the three to go.',
    tle: ['1 28654U 05018A   26352.69979483  .00000006  00000-0  26078-4 0  9995', '2 28654  98.7979  69.5661 0013935 350.6504   9.4407 14.13760502112381'],
    source: [db(28654), POES] },
  { id: 'noaa19', group: 'Weather, retired', name: 'NOAA-19', f: 137.1e6, signal: 'APT images', status: 'retired', since: '13 August 2025',
    eirp: 37, eirpNote: 'About 37 dBm (5 W) when it was working.', pol: 'circular', mode: 'apt', rig: 'turnstile', eirpSource: 'https://en.wikipedia.org/wiki/Automatic_picture_transmission',
    note: 'The last of its series to launch, in 2009.',
    tle: ['1 33591U 09005A   26349.61731006  .00000013  00000-0  30682-4 0  9990', '2 33591  98.9340  60.4424 0013001 234.3034 125.6929 14.13498382920110'],
    source: [db(33591), POES] },
  { id: 'gps', group: 'High orbits', name: 'GPS (example orbit)', f: 1575.42e6, signal: 'L1 navigation', status: 'example',
    eirp: 56.5, eirpNote: '26.5 dBW, from a GPS link budget filed with the FCC.', pol: 'circular', mode: 'gps', rig: 'turnstile', eirpSource: 'https://apps.fcc.gov/els/GetAtt.html?id=110032',
    note: 'Two orbits for each turn of the Earth, so it repeats its track every sidereal day.',
    omm: { MEAN_MOTION: 2.0056, ECCENTRICITY: 0.005, INCLINATION: 55, RA_OF_ASC_NODE: 60, ARG_OF_PERICENTER: 30, MEAN_ANOMALY: 0 }, source: [] },
  { id: 'molniya', group: 'High orbits', name: 'Molniya (example orbit)', f: 1000e6, signal: 'example carrier', status: 'example',
    eirp: 50, eirpNote: 'Invented, like the orbit.', pol: 'circular', mode: 'narrow', rig: 'crossed',
    note: 'Lingers over the north for hours, then whips round the south in minutes.',
    omm: { MEAN_MOTION: 2.006, ECCENTRICITY: 0.72, INCLINATION: 63.4, RA_OF_ASC_NODE: 100, ARG_OF_PERICENTER: 270, MEAN_ANOMALY: 0 }, source: [] },
  { id: 'goes', group: 'High orbits', name: 'GOES-19', f: 1694.1e6, signal: 'HRIT weather data', status: 'on',
    eirp: 56.8, eirpNote: '56.8 dBm, from a published ground-station design.', pol: 'linear', mode: 'hrit', rig: 'dish', eirpSource: 'https://www.researchgate.net/publication/388570494',
    note: 'Goes round as fast as the Earth turns, so it never leaves its spot in the sky.',
    tle: ['1 60133U 24119A   26352.56550411 -.00000221  00000-0  00000+0 0  9990', '2 60133   0.0468 148.1736 0001156 161.5281 265.8886  1.00270378  8818'],
    source: [db(60133), 'https://ospo.noaa.gov/operations/goes/hrit/index.html'] },
];

export const byId = (id) => FLEET.find((s) => s.id === id);

/** The element set as text parseElements() reads, so presets and pasted sets share one path. */
export const elementText = (s) => (s.tle ? s.tle.join('\n') : JSON.stringify({ OBJECT_NAME: s.name, EPOCH: `${CHECKED}T00:00:00`, BSTAR: 0, ...s.omm }));
