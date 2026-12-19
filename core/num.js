// Small numeric helpers the whole lab shares. Nothing here touches the DOM, so every module
// that uses it runs under node in the bench.

/** n points spaced logarithmically from a to b, inclusive. */
export function logspace(a, b, n) {
  const la = Math.log10(a), lb = Math.log10(b);
  return Float64Array.from({ length: n }, (_, i) => 10 ** (la + ((lb - la) * i) / (n - 1)));
}

/** n points spaced evenly from a to b, inclusive. */
export const linspace = (a, b, n) => Float64Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

/** Mean, minimum, maximum, peak-to-peak and RMS about the mean. */
export function stats(a, from = 0, to = a.length) {
  let s = 0, mn = Infinity, mx = -Infinity;
  for (let i = from; i < to; i++) { s += a[i]; if (a[i] < mn) mn = a[i]; if (a[i] > mx) mx = a[i]; }
  const mean = s / (to - from);
  let q = 0;
  for (let i = from; i < to; i++) q += (a[i] - mean) ** 2;
  return { mean, min: mn, max: mx, pp: mx - mn, rms: Math.sqrt(q / (to - from)) };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Decibels and ratios, in both directions. */
export const dB = (ratio) => 10 * Math.log10(ratio);
export const undB = (db) => 10 ** (db / 10);
/** Powers in dBm added the way powers actually add: in linear watts. */
export const addPowersDbm = (...dbm) => 10 * Math.log10(dbm.reduce((a, v) => a + 10 ** (v / 10), 0));
