# satellite-link-lab: design sketch, draft 3

A browser lab about **where a satellite will be, and whether you can hear it when it gets there**.
Orbital mechanics produces the geometry; the geometry fills in the link budget.

> **Status:** the core, version 1 and Doppler fit are built. Real recordings come next, then Kepler and Fleet.

## Changed from draft 1

| | Draft 1 | Now |
| --- | --- | --- |
| RF | One tab, v1.1 | **The main thread.** Pass and Link are v1. |
| Satellites | ISS-like presets | **A fleet**: LEO, weather, GPS, Molniya, GEO, plus pasted real elements. |
| Audience | First mechanics course | Undergrad tone, smarter content. Built to be played with. |
| Transfers, rendezvous | v1 | v1.2. Good, but off the main thread. |
| New | | **Doppler fit**: recover an orbit from a recorded signal. |
| Equations | | KaTeX, vendored as in `rf-propagation-lab`. |

---

## The spine

```
elements → position → look angle → range, range rate → path loss, Doppler → margin
  a e i Ω ω M    r(t)      az, el        ρ, ρ̇              FSPL, −f·ρ̇/c      does it close?
```

Each tab owns one arrow. Changing the orbit changes the radio answer, live.

The second spine is the existing one: **how wrong is the simple model?**

---

## The fleet

One satellite picker, shared by every tab. Frequencies are real; transmit powers and antenna gains
still need a source before they ship.

| Satellite | Downlink | Range in view | Path loss | Max Doppler | What it teaches |
| --- | --- | --- | --- | --- | --- |
| ISS | 437.800 MHz | 416 to 2,343 km | 137.7 to 152.7 dB | 10.1 kHz | Fast, close, gone in about 11 min |
| Meteor-M2 4 | 137.9 MHz | 837 to 3,333 km | 133.7 to 145.7 dB | 3.1 kHz | Sun-synchronous; receivable images |
| GPS-like | 1575.42 MHz | 21,017 to 25,900 km | 182.8 to 184.7 dB | 3.5 kHz | Range barely changes; the signal sits below the noise |
| Molniya-like | 1000 MHz (example) | 19,446 to 42,335 km | 178.2 to 185.0 dB | 9.4 kHz | Hangs over high latitudes |
| GEO (GOES-like) | 1694.1 MHz | 37,503 km | 188.5 dB | a few Hz | Point once; 125 ms one-way delay |

Computed over three days for a station at 40° N, 75° W, down to 0° elevation. GEO is one satellite
on the station's own longitude. ISS and Meteor use real element sets (2019 and June 2026); the
"-like" rows use invented, typical elements.

Plus **your own orbit** (move any slider) and **paste a real satellite** (OMM JSON or TLE). Both are built.

### Retired, but still flying: NOAA-15, 18 and 19

The three APT satellites were switched off in 2025 (NOAA-18 on 6 June, NOAA-19 on 13 August,
NOAA-15 on 19 August). They are still in orbit and still tracked, so they are in the picker, marked
retired, with the frequencies they used: 137.620, 137.9125 and 137.100 MHz. Their passes are real.
The signal is what you would have had. Every later tab must keep saying so.

---

## Simple / Full

| Tab | Simple | Full | Where the gap bites |
| --- | --- | --- | --- |
| Track | Kepler, fixed orbit | + J2 drift (SGP4 for real elements) | Next day's ground track |
| Pass | Kepler | J2, or SGP4 for real elements | Rise time, peak elevation |
| Link | Free-space loss at peak | Loss, noise, pointing and polarization through the pass | The horizon |
| Doppler | Non-rotating Earth | Rotating Earth | Doppler at the horizon |

### What I measured

Same starting mean elements, compared with SGP4 (the standard model for published elements):

| Satellite | Kepler, 1 day | Kepler, 7 days | J2, 1 day | J2, 7 days |
| --- | --- | --- | --- | --- |
| ISS | 482 km | 2,482 km | 12 km | 74 km |
| Meteor-M2 4 | 766 km | 5,260 km | 5 km | 24 km |
| GPS-like | 18 km | 80 km | 14 km | 14 km |
| Molniya-like | 46 km | 213 km | 93 km | 250 km |
| GEO-like | 29 km | 131 km | 17 km | 18 km |

For next-day ISS passes peaking above 10°:

| | Kepler | J2 |
| --- | --- | --- |
| Rise-time error | up to 43 s | up to 3 s |
| Peak elevation | one 42° pass predicted as 25° | within about 1° |
| Doppler error | up to 4.2 kHz | under 0.2 kHz |

Three lessons fall out:

- **One correction does most of the work** in low orbit. J2 is a few lines of code.
- **GPS hardly cares.** The bulge's effect falls off quickly with height.
- **J2 does not help Molniya.** Kepler is closer to SGP4 there. The likely reason is the Moon and
  Sun, which SGP4 includes for long-period orbits and J2 alone does not. Show this, don't hide it.

Limits: one element set per satellite, and SGP4 is itself a model, not the truth. J2 was fed the
mean motion SGP4 recovers, which flatters it slightly.

---

## Tab map

| Group | Tab | Phase | Adds |
| --- | --- | --- | --- |
| Orbit | **Elements 3D** | v1, **built** | The globe, the orbit, six sliders |
| Orbit | **Ground track** | v1, **built** | Earth's rotation, footprint, J2 drift |
| Radio | **Pass** | v1, **built** | Sky plot, range, Doppler |
| Radio | **Link** | v1, **built** | Margin through the pass |
| Radio | **Doppler fit** | v1.1, **built** for made-up data and CSV | Recover the orbit from a recording |
| Orbit | **Kepler** | v1.1 | Equal areas, the three anomalies |
| Radio | **Fleet** | v1.1 | Every satellite's budget, side by side |
| Maneuver | **Transfers** | v1.2 | Δv, and what the new orbit does to the link |
| Maneuver | **Rendezvous** | v1.2 | Slow down to catch up |
| Beyond | **Constellation** | v2 | How many satellites for constant coverage |
| Beyond | **Integrators, three-body** | v2 | Numerics and Lagrange points |

### Elements 3D

The centerpiece. Drag to rotate. The orbit passes behind the globe properly. Each slider highlights
the angle it changes. Your station is on the globe, with a line to the satellite that turns on when
it is above the horizon.

Two frames: **fixed to the stars** (the orbit holds still, Earth turns) and **fixed to Earth** (a GEO
orbit collapses to a dot). Switching between them explains ground tracks without a word.

*Try:* Make a satellite that never sets. Make one that never rises.

### Ground track

Map, footprint circle, the next few orbits. Draw the coastline from a small bundled public-domain
outline; no map tiles.

*Try:* Why does each ISS pass land further west? Find the inclination that just reaches your city.

### Pass

A sky plot (the view looking up), elevation, range and Doppler against time, with one shared cursor.
The next passes are listed with rise time, peak and duration.

- **Hear it:** a tone that slides with Doppler, scaled into the audio range.
- **Export:** CSV of time, azimuth, elevation, range and Doppler-corrected frequency.

*Try:* Which changes faster, Doppler at the horizon or overhead? Same satellite at 145 and 437 MHz:
what scales?

### Link

The RF lab's waterfall, but **the path term moves** as the satellite crosses the sky. Margin is
plotted against time, with the usable window shaded. A 10-minute pass may be a 6-minute link.

Terms beyond the RF lab: antenna pointing error, polarization mismatch, and sky noise that rises
near the horizon.

*Try:* A handheld Yagi or a fixed turnstile: which gives more data per pass, not more peak margin?

### Doppler fit

The smart one. A satellite's Doppler curve carries its orbit, so run the problem backwards:

1. Load a recorded curve, or a seeded synthetic one with noise.
2. Fit the time of closest approach, the closest range, and the true frequency.
3. Compare with the prediction. The residual shows clock error, stale elements or a wrong satellite.

**What building it showed.** One pass finds a *known* satellite to about a kilometre, but cannot find an
unknown orbit at all: turning the whole sky about the station hardly changes the curve. And a pass almost
overhead has two answers, one on each side, which the tab reports.

Synthetic data first, since the right answer is known. Then a CSV from `hackrf-web`, `tinysa-web` or
any SDR. One pass at one station does not pin down all six elements; the tab should show which ones
stay loose.

---

## Technical notes

```
core/kepler.js      anomalies, the solver, elements ↔ position and velocity
core/propagate.js   Kepler, J2, and an SGP4 wrapper, behind one interface
core/frames.js      sidereal time, inertial ↔ Earth-fixed, geodetic, look angles
core/passes.js      rise, peak and set search
core/fleet.js       dated, sourced satellite presets
core/elements-io.js TLE and OMM JSON parsing, untrusted input
core/satlink.js     margin through a pass, with noise in kelvin
core/dopplerfit.js  least squares and its uncertainty
app/globe.js        3D view
vendor/satellite/   satellite.js 7.2.0, MIT
vendor/katex/
```

**Reuse**

- `rf-propagation-lab`: shell, plotter, share links, Simple / Full control, and the test
  setup. `linkbudget.js` and `noise.js` assume a 290 K antenna, so `satlink.js` is new.
- `intro-emf-lab`: `scene3d.js` as the start of the globe. In the end the globe was
  written fresh (`app/globe.js`), with the same orthographic idea.

**Extend**

- The noise model. The RF lab's external noise lines stop at 250 MHz and its sky-temperature table
  at 1296 MHz. GOES at 1694 MHz needs new sourced values.
- A polar sky plot, and one shared clock (play, scrub, 1× to 1000×).

**SGP4 works here.** I loaded satellite.js 7.2.0 as a plain ES module in headless Chromium with no
build step. It accepted a six-digit catalog number and ran 100,000 positions in about 65 ms. Its
entry file also pulls in about 20 WebAssembly helper modules, so vendor only the plain parts with a
small entry file.

**Elements go stale, and formats changed.** New satellites have six-digit catalog numbers and no
TLE at CelesTrak, so OMM JSON is the main format and TLE the legacy one. Always show the age of the
elements. No live fetch in v1: paste keeps the page offline.

**Station privacy.** A share link containing a station is a link containing your location. Round it
to about 1° by default, and offer a Maidenhead grid square.

---

## Checks

- Elements → position → elements, including circular and equatorial orbits.
- Closed forms: period, vis-viva, horizon range, GEO look angles, sun-synchronous inclination (98.19°
  at 700 km), critical inclination (63.43°).
- Energy and angular momentum constant in the Kepler model.
- SGP4 wrapper against Vallado's published test cases.
- Independent reference in Python (`sgp4`, `skyfield`), as the other labs do.
- Doppler against the numerical slope of range.
- The Simple / Full gaps above, frozen as regression values.
- A real pass, predicted and then recorded.

---

## Build order

1. ~~**Core and tests.** Kepler, frames, J2, SGP4 wrapper, fleet.~~ Done.
2. ~~**Shell, clock and Elements 3D.**~~ Done.
3. ~~**Ground track.**~~ Done.
4. ~~**Pass.** The first useful version: predict a real ISS pass here and check it outside.~~ Done.
5. ~~**Link.**~~ Done. That completes v1.
6. ~~**Doppler fit**~~ on made-up data. Next: real recordings, then Kepler and Fleet.

## To settle or source

- An official transmit power for the ISS repeater. 5 W is assumed.
- Man-made noise above 250 MHz, where ITU-R P.372's table stops. The line is carried on, and the tab says so.
- The name.

Settled: the globe is Canvas 2D, like the other labs.

## Sources

- ISS 437.800 MHz: <https://www.amsat.org/?p=5344>
- Meteor-M2 4, 137.9 MHz: <https://space.oscar.wmo.int/satellites/view/meteor_m_n2_4>
- GOES HRIT, 1694.1 MHz: <https://ospo.noaa.gov/operations/goes/hrit/index.html>
- NOAA-15 and NOAA-19 decommissioned: <https://ospo.noaa.gov/operations/poes/status.html>
- Catalog numbers: <https://celestrak.org/satcat/>
- satellite.js: <https://github.com/shashwatak/satellite-js>
