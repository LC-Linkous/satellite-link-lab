"""Compare the lab with independent code: the sgp4 and skyfield Python packages.

    pip install -r bench/reference/requirements.txt
    node bench/reference/dump.mjs | python3 bench/reference/check.py

Skyfield works from a fuller Earth model (UT1, nutation), so small differences are expected.
The limits below are what those differences explain, not what makes the test pass.
"""
import json, math, sys
from datetime import datetime, timezone
from sgp4.api import Satrec, jday
from skyfield.api import EarthSatellite, load, wgs84

data = json.load(sys.stdin)
ts = load.timescale(builtin=True)
st = wgs84.latlon(data["station"]["lat"], data["station"]["lon"])
worst = {"SGP4 position, km": 0, "pointing, degrees": 0, "range, km": 0, "range rate, km/s": 0, "ground point, degrees": 0, "height, km": 0}
limit = {"SGP4 position, km": 0.005, "pointing, degrees": 0.08, "range, km": 0.6, "range rate, km/s": 0.001, "ground point, degrees": 0.01, "height, km": 0.1}
up = lambda k, v: worst.__setitem__(k, max(worst[k], abs(v)))
for row in data["rows"]:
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
bad = 0
for k, v in worst.items():
    ok = v <= limit[k]; bad += not ok
    print(f"{'ok  ' if ok else 'FAIL'} {k}: worst {v:.2e} (limit {limit[k]})")
print(f"{len(data['rows'])} positions and {count} passes compared")
sys.exit(bool(bad))
