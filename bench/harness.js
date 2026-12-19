// The check helper shared by every test file.
//   check(name, got, want, tol)   tol is RELATIVE: |got − want| ≤ tol·|want| (absolute when want is 0)
//   check(name, got, want, { abs }) an absolute tolerance, in the units of want. Use this for
//                                 anything quoted as "to a tenth of a dB" or "±0.25°": a relative
//                                 0.25 on 14.5° is ±3.6°, not ±0.25°.
//   check(name, got, true|false)  exact boolean
//   mark(section)                 starts a section in the output
// Run with --only <section-substring> to run part of the suite, --quiet to print failures only.

export function makeRunner(argv = process.argv.slice(2)) {
  const quiet = argv.includes('--quiet');
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? argv[onlyAt + 1]?.toLowerCase() : null;
  let pass = 0, fail = 0, section = '', skipping = false;
  const failures = [];
  const fmt = (v) => typeof v === 'number' ? (Math.abs(v) < 1e-3 && v !== 0 ? v.toExponential(4) : String(+v.toPrecision(6))) : String(v);

  function mark(name) {
    section = name;
    skipping = only !== null && !name.toLowerCase().includes(only);
    if (!skipping && !quiet) console.log(`\n## ${name}`);
  }

  function check(name, got, want, tol = 1e-6) {
    if (skipping) return;
    const abs = typeof tol === 'object' && tol !== null ? tol.abs : null;
    const slack = abs ?? (want === 0 ? tol : tol * Math.abs(want));
    const ok = typeof want === 'boolean' ? got === want : Number.isFinite(got) && Math.abs(got - want) <= slack;
    const line = `${name}: got ${fmt(got)}, want ${fmt(want)}${typeof want === 'boolean' ? '' : abs !== null ? ` (±${abs})` : ` (tol ${tol})`}`;
    if (ok) { pass++; if (!quiet) console.log(`ok   ${line}`); }
    else { fail++; failures.push(`[${section}] ${line}`); console.log(`FAIL ${line}`); }
  }

  function report() {
    console.log(`\n${pass} passed, ${fail} failed`);
    if (fail) console.log(`\nFailures:\n  ${failures.join('\n  ')}`);
    return fail === 0;
  }

  return { check, mark, report, get skipping() { return skipping; } };
}
