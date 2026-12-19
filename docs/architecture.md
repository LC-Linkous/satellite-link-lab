# Architecture

The shell, plotter, themes, share links and Simple / Full control come from `rf-propagation-lab` and
work the same way; its `docs/architecture.md` describes the tab contract. This page covers what is different
here. There are no assignment links, and `tryThis` is now `explore`.

```
index.html ─ app/main.js ─ Shell ─┬─ Clock    (app/clock.js)     one time, shared by every tab
                                  ├─ Mission  (app/mission.js)   one satellite and station, shared
                                  └─ tabs     (app/tabs/*.js)    read both, add a view
core/    numbers only, no DOM, runs under node
vendor/  satellite.js (SGP4) and KaTeX
```

## What a tab gets

- `shell.clock.ms`: the moment being shown, UTC in milliseconds.
- `shell.mission.orbit.at(ms, 'full' | 'simple')` → `{ r, v, el, used }`: inertial position (km) and
  velocity (km/s), the ellipse at that moment, and which model answered.
- `shell.mission.station` and `shell.mission.info`: `lat` and `lon` in radians; name, downlink `f` in Hz,
  and `status`.
- `look(station, r, v, ms)` in `core/frames.js` → azimuth, elevation, range, range rate.

- `shell.mission.passes('full' | 'simple', minEl)`: the passes for three days from the clock's day, worked
  out once and kept.
- `shell.mission.stale`: a warning if the elements are too old for the moment shown, or null.
- `shell.clock.seek(ms)`: move everything to a moment.

That is everything Ground track, Pass and Link need. A tab never asks where an orbit came from, so a
preset, an orbit someone designed and a pasted one all work without extra code.

Put `shell.mission.satelliteControl(...)` and `stationControls(...)` in the tab's panel to let people
change them there.

## Things to explore

`explore: [[text, setup], …]` fills the Explore list. Write about something worth seeing, not a question to
answer. `setup` is optional: URL keys and values, as in a share link, applied by the **Show me** button. Leave
out the station and the day, which stay as the visitor has them. `pass: 'high'`, `'middle'` or `'low'` moves the clock to
such a pass.

## What is remembered

- Leaving a tab keeps its `getState()` in `Shell.kept`, and coming back restores it. `satKeys` lists the settings
  that came with the satellite, such as its power. They are dropped if the satellite has changed meanwhile.
- The theme and the station last chosen stay in the browser's local storage. A link's station wins, and opening
  a link does not change the remembered one.
- Below 820 px the controls panel is a sheet (`Shell.openControls`), so nothing in a tab needs to know.

## How it is checked

- `npm test`: closed forms, published examples, invariants. Runs in seconds.
- `npm run verify`: the same numbers from independent Python code.
- `npm run mutate`: breaks one line of `core/` at a time and expects `npm test` to fail. Add an entry when
  you add a formula. Takes about ten minutes, so it is not part of CI.
- `npm run smoke`: every control, in a real browser.

## Text from other people

Share links, pasted elements and recordings are all written by someone else.

- Links go through `app/sanitize.js`, then each value through `getNum`, `getStr` or `getBool`.
- Pastes and files go through `core/elements-io.js` and `core/recording.js`, which cap the size, check every
  range and return `{ error }` with a sentence. Cap anything that decides how long a calculation runs.
- Text reaches the page only as text: `el()` with `text`, never `innerHTML`.
- `index.html` has a content security policy behind all that: scripts from this site only, no inline script or
  style attribute, no requests to anywhere, and no turning strings into markup. If something new is blocked,
  the browser console names the rule.

## While the clock runs

`Shell.tick()` calls `compute()` and redraws, updates the readouts five times a second, and leaves the URL
alone. `compute()` therefore runs every frame: keep anything slow behind a key, as `computeSky()` does in
`tabs/elements.js`.

## Why both models start together

Published elements are days old. If Kepler started from their epoch, the gap would show old error. So
`Mission.build()` asks SGP4 for its mean elements at the clock's start, and every model begins there. The
gap then grows as the clock runs, which is the lesson.

Editing an element does the same from the current moment, so only the thing you changed moves.

## The globe

`app/globe.js` is an orthographic camera on a 2D canvas, with no depth buffer. Nothing drawn goes inside
the Earth, so anything farther away than its centre is painted before the globe and the rest after. Orbits
that do run into the Earth pass `solid: true`, which leaves out the part below ground.

## Adding things

- **A satellite:** one entry in `core/fleet.js`, with its sources. If it has been switched off, give it
  `status: 'retired'` and `since`.
- **A tab:** write `app/tabs/<id>.js`, list it in `app/tabs/index.js`, and add its entry to `INFO` in
  `app/about.js`. Its URL keys start with its own prefix. The bench and smoke test pick it up.
- **A shared URL key:** add it to `SHARED_KEYS` in `app/sanitize.js`, or it is dropped from links.

## Refreshing the element sets

They go stale in days for real passes, though the lab still works. Replace the `tle` lines in
`core/fleet.js` and the `CHECKED` date. An SGP4 check near a fixed date in December 2026 will need its
date moved too (`T0` in `bench/tests/` and `bench/smoke.mjs`).
