"""Compare the lab with independent code: the sgp4 and skyfield Python packages.

    pip install -r bench/reference/requirements.txt
    node bench/reference/dump.mjs | python3 bench/reference/check.py

Skyfield works from a fuller Earth model (UT1, nutation), so small differences are expected.
The limits below are what those differences explain, not what makes the test pass.
"""
import json, math, sys
import numpy as np
from scipy.integrate import solve_ivp
from datetime import datetime, timezone
from sgp4.api import Satrec, jday
from skyfield.api import EarthSatellite, load, wgs84

data = json.load(sys.stdin)
ts = load.timescale(builtin=True)
at = lambda s: wgs84.latlon(s["lat"], s["lon"])
worst = {"SGP4 position, km": 0, "pointing, degrees": 0, "range, km": 0, "range rate, km/s": 0, "ground point, degrees": 0, "height, km": 0}
limit = {"SGP4 position, km": 0.005, "pointing, degrees": 0.08, "range, km": 0.6, "range rate, km/s": 0.001, "ground point, degrees": 0.01, "height, km": 0.1}
up = lambda k, v: worst.__setitem__(k, max(worst[k], abs(v)))
for row in data["rows"]:
    st = at(row["st"])
    d = datetime.fromtimestamp(row["ms"] / 1000, timezone.utc)
    jd, fr = jday(d.year, d.month, d.day, d.hour, d.minute, d.second + d.microsecond / 1e6)
    err, r, _ = Satrec.twoline2rv(*row["tle"]).sgp4(jd, fr)
    assert err == 0
    up("SGP4 position, km", math.dist(r, row["r"]))
    sat, t = EarthSatellite(*row["tle"], ts=ts), ts.from_datetime(d)
    topo = (sat - st).at(t)
    el, az, rng, _, _, rate = topo.frame_latlon_and_rates(st)
    a, b, e1, e2 = (math.radians(x) for x in (az.degrees, row["az"], el.degrees, row["el"]))
    c = math.sin(e1) * math.sin(e2) + math.cos(e1) * math.cos(e2) * math.cos(a - b)
    up("pointing, degrees", math.degrees(math.acos(min(1, c))))
    up("range, km", rng.km - row["range"])
    up("range rate, km/s", rate.km_per_s - row["rate"])
    g = wgs84.geographic_position_of(sat.at(t))
    up("ground point, degrees", g.latitude.degrees - row["lat"])
    up("ground point, degrees", ((g.longitude.degrees - row["lon"] + 180) % 360 - 180) * math.cos(g.latitude.radians))
    up("height, km", g.elevation.km - row["h"])
# passes: the same ones, at the same times. Low, grazing passes magnify timing differences, so
# times are compared only for those that peak above 5 degrees.
worst["rise and set, s"] = worst["peak elevation, degrees"] = 0
limit["rise and set, s"], limit["peak elevation, degrees"] = 1.0, 0.08
count = 0
for s in data["passes"]:
    st = at(s["st"])
    t0, t1 = (ts.from_datetime(datetime.fromtimestamp(s[k] / 1000, timezone.utc)) for k in ("t0", "t1"))
    sat = EarthSatellite(*s["tle"], ts=ts)
    t, e = sat.find_events(st, t0, t1, altitude_degrees=0.0)
    peaks = [x for x, k in zip(t, e) if k == 1]
    ours = [p for p in s["list"] if not p["open"]]
    assert len(peaks) - len(ours) in (0, 1, 2), f"{s['id']}: {len(ours)} passes, skyfield has {len(peaks)}"
    times = [(x.utc_datetime().timestamp() * 1000, k) for x, k in zip(t, e)]
    for p in ours:
        count += 1
        for key, kind in (("rise", 0), ("set", 2)):
            if p["max"] > 5:
                up("rise and set, s", min(abs(x - p[key]) for x, k in times if k == kind) / 1000)
        pk = min(peaks, key=lambda x: abs(x.utc_datetime().timestamp() * 1000 - p["peak"]))
        up("peak elevation, degrees", (sat - st).at(pk).altaz()[0].degrees - p["max"])

# J2 drift: follow the satellite for 60 laps under the Earth's pull with its bulge, and see how fast
# the plane and the perigee turn. The formulas are first order in J2, so a percent or so is expected.
MU, RE, J2 = 398600.4418, 6378.137, 1.08262668e-3
def pull(_, s):
    x, y, z = s[:3]; r2 = x * x + y * y + z * z; r = math.sqrt(r2); k = 1.5 * J2 * RE * RE / r2; q = 5 * z * z / r2
    g = -MU / (r2 * r)
    return [s[3], s[4], s[5], g * x * (1 + k * (1 - q)), g * y * (1 + k * (1 - q)), g * z * (1 + k * (3 - q))]
def angles(s):
    r, v = s[:3], s[3:]; h = np.cross(r, v); n = np.array([-h[1], h[0], 0.0]); e = np.cross(v, h) / MU - r / np.linalg.norm(r)
    w = math.atan2(np.dot(np.cross(n, e), h) / np.linalg.norm(h), np.dot(n, e))
    return math.atan2(n[1], n[0]), w
worst["plane drift, %"] = worst["perigee drift, % of the plane's scale"] = 0
limit["plane drift, %"], limit["perigee drift, % of the plane's scale"] = 1.0, 2.0
for d in data["drift"]:
    el, T = d["el"], 2 * math.pi * math.sqrt(d["el"]["a"] ** 3 / MU)
    t = np.linspace(0, 60 * T, 60 * 64 + 1)
    sol = solve_ivp(pull, (0, t[-1]), d["r"] + d["v"], method="DOP853", rtol=1e-11, atol=1e-9, t_eval=t)
    # average over whole laps, then a straight line through the averages: that removes the ripple within a lap
    ang = np.unwrap(np.array([angles(s) for s in sol.y.T]), axis=0)[:-1].reshape(60, 64, 2).mean(axis=1)
    raan, argp = np.polyfit(np.arange(60) * T, ang, 1)[0]
    # the start point is on the ripple, so the mean orbit is a little different from the one asked for:
    # compare with the formulas at the mean a, e and i
    r, v = sol.y[:3].T, sol.y[3:].T; R = np.linalg.norm(r, axis=1); h = np.cross(r, v); H = np.linalg.norm(h, axis=1)
    a = np.mean(1 / (2 / R - (v ** 2).sum(1) / MU)); e = np.mean(np.linalg.norm(np.cross(v, h) / MU - r / R[:, None], axis=1)); i = np.mean(np.arccos(h[:, 2] / H))
    k = lambda a, e: 1.5 * math.sqrt(MU / a ** 3) * (RE / (a * (1 - e * e))) ** 2 * J2
    size, at0 = k(a, e), k(el["a"], el["e"])
    f = size / at0; ci, c0 = math.cos(i), math.cos(el["i"])
    up("plane drift, %", 100 * (raan / (d["rates"]["raan"] * f * ci / c0) - 1))
    up("perigee drift, % of the plane's scale", 100 * (argp - d["rates"]["argp"] * f * (5 * ci * ci - 1) / (5 * c0 * c0 - 1)) / size)
bad = 0
for k, v in worst.items():
    ok = v <= limit[k]; bad += not ok
    print(f"{'ok  ' if ok else 'FAIL'} {k}: worst {v:.2e} (limit {limit[k]})")
print(f"{len(data['rows'])} positions and {count} passes compared, from {len({(r['st']['lat'], r['st']['lon']) for r in data['rows']})} places")
sys.exit(bool(bad))
