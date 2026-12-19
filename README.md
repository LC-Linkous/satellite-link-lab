# Satellite Link Lab

Where will a satellite be, and can you hear it when it gets there?

Satellite Link Lab is an interactive browser lab that connects orbital mechanics to radio. Pick a satellite
or design an orbit, choose where you are on Earth, and follow the problem from start to finish: the shape of
the orbit, its path over the ground, when it passes over you, how its frequency shifts, and whether your
antenna can pick it up.

![The lab's 3D view: the ISS passing over North America, with its orbit, the angles that describe it, and live readouts](docs/screenshot.webp)

It is for students, radio amateurs, teachers and anyone curious about satellites. There is no hardware to
connect and nothing to install. It runs entirely in the page, no accounts needed.

## What you can explore

| Tab | Question it answers |
| --- | --- |
| **Elements 3D** | What do the six numbers that describe an orbit do? Change them on a globe you can turn. |
| **Ground track** | Where does the satellite go over the Earth, and why does each lap land somewhere new? |
| **Pass** | When does it rise, where do I point, and what do I tune to? |
| **Link** | Will I hear it? Compare five antennas, and see where the noise comes from. |
| **Doppler fit** | Given only a recorded frequency, what went by, when, and how close? |

Every tab shares one clock, one satellite and one station, so a change on one carries to the others.

**Satellites.** Presets cover low orbit, polar weather satellites, GPS, Molniya and geostationary orbits,
including the retired NOAA-15, 18 and 19, which are silent but still flying. You can also design your own
orbit, or paste the elements of any real satellite as OMM JSON or a TLE.

**Catching a real pass.** Use your own location, rounded to the nearest degree, press **Next pass**, and add it
to your calendar with where to point and what to tune to. Your station is remembered in your browser and sent
nowhere.

**Simple and full models.** Most tabs compare a textbook model with a fuller one, such as a plain Kepler orbit
against SGP4, and always show the gap. Seeing when the simple answer is good enough is much of the point.

**Places to start.** Every tab has an **Explore** list of things worth seeing, most with a **Show me** button
that sets them up for your own station.

**Sharing.** Any view can be shared as a link that restores its settings and time. Plots export as PNG and data
as CSV.

## Run it locally

You need Python 3 for the local server, or any other static file server. There is no build step.

```
git clone https://github.com/LC-Linkous/satellite-link-lab
cd satellite-link-lab
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://localhost:8000>. Opening `index.html` directly from disk will not work, because browsers
block JavaScript modules there.

## How far to trust it

The orbit and pass calculations are checked against published examples and independent Python libraries.

In a test of 466 passes over five places, rise and set times agreed with Skyfield to within a quarter of a second. In practice, the
limit is the age of the orbital elements: they go stale within days, so paste a fresh set before planning a
real pass. The page shows how old they are. 

The link budget is an estimate. Satellite powers come from the best sources found, the ISS figure is an
assumption, and man-made noise above 250 MHz is extrapolated. Trust comparisons between antennas more than the
last decibel.

This is a tool for learning and hobby use, not for operating spacecraft or safety-critical work, so it's only going
to be so accurate or have so many patches for functionality. 

The **About** page in the lab lists every equation, source and simplification.

## For developers

The lab is plain JavaScript modules, with everything it needs included in the repository.

```
index.html   the page
app/         interface: tabs, plots, globe, clock, share links
core/        the calculations, with no interface code
vendor/      SGP4 and equation typesetting
bench/       tests
docs/        design plan and architecture
```

```
npm test          # the numbers (Node.js only)
npm run smoke     # every tab in a real browser (needs Playwright)
npm run verify    # compare with independent Python (see bench/reference/requirements.txt)
npm run mutate    # break the code on purpose, to check that the tests notice
```

To add a tab or a satellite, start with [`docs/architecture.md`](docs/architecture.md). Ideas for what comes
next are in [`docs/plan.md`](docs/plan.md).

**Publishing.** In the repository, set **Settings → Pages → Source** to **GitHub Actions**. Each push to `main`
then runs the tests and publishes the site if they pass. In a fork, also update the repository links in
`app/version.js`, `index.html` and `.github/ISSUE_TEMPLATE/`.

## Contributing

Bug reports, wrong numbers and ideas are welcome as GitHub issues. The **Report** button in the lab opens one
with a link to the exact view you were looking at.

## License and credits

Licensed under the GNU GPL, version 2. See [`LICENSE`](LICENSE).

- Orbit prediction: [satellite.js](https://github.com/shashwatak/satellite-js) (MIT)
- Equations: [KaTeX](https://katex.org) (MIT)
- Coastlines: [Natural Earth](https://www.naturalearthdata.com) (public domain), by way of world-atlas
- Orbital data: [Space-Track.org](https://www.space-track.org), by way of [SatNOGS DB](https://db.satnogs.org)