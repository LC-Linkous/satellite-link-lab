// Constants. Lengths are km, times are seconds, angles are radians, everywhere in core/.
export const MU = 398600.4418;      // km³/s², WGS 84
export const RE = 6378.137;         // km, equatorial radius, WGS 84
export const FLAT = 1 / 298.257223563;
export const J2 = 1.08262668e-3;
export const OMEGA_E = 7.292115146706979e-5; // rad/s, sidereal rotation
export const C = 299792.458;        // km/s
export const DEG = Math.PI / 180;
export const TAU = 2 * Math.PI;
export const DAY = 86400;
export const wrap = (a) => ((a % TAU) + TAU) % TAU;             // 0 … 2π
export const wrapPi = (a) => wrap(a + Math.PI) - Math.PI;       // −π … π
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
