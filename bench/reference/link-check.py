"""Work out the link budgets and Doppler fits again, from the formulas, with NumPy and SciPy.

    node bench/reference/link-dump.mjs | python3 bench/reference/link-check.py

Written from the sources named in core/satlink.js and not from its code: antenna noise is
integrated over the beam, the error function is SciPy's, and the orbit is sgp4's.
"""
import json, math, sys
import numpy as np
from scipy.constants import c as C, k as KB
from scipy.optimize import least_squares
from scipy.stats import norm
from sgp4.api import Satrec

data = json.load(sys.stdin)
P372 = {"city": (76.8, 27.7), "residential": (72.5, 27.7), "rural": (67.2, 27.7), "quiet": (53.6, 28.6)}
GAIN = {"yagi": 10.0, "crossed": 13.0}
SPILL = {"whip": .5, "turnstile": .15, "yagi": .1, "crossed": .07, "dish": .07}
bad = 0


def report(name, worst, limit):
    global bad
    bad += not worst <= limit
    print(f"{'ok  ' if worst <= limit else 'FAIL'} {name}: worst {worst:.2e} (limit {limit})")


def link(p, s):
    f, a, lam = p["f"], p["antenna"], C / p["f"]
    ratio = lambda db: 10 ** (db / 10)
    if a == "whip":  # half-wave dipole, standing up
        e = s["el"]; g = max(-40, 2.15 + 20 * math.log10(abs(math.cos(math.pi / 2 * math.sin(e)) / math.cos(e))))
        aim = s["el"]
    elif a == "turnstile":
        g = 10 * math.log10(3 * math.sqrt(math.sin(s["el"]))); aim = s["el"]
    else:
        aim = s["aimEl"]
        peak = 10 * math.log10(.55 * (math.pi * p["dish"] / lam) ** 2) if a == "dish" else GAIN[a]
        directivity = peak - 10 * math.log10(.55) if a == "dish" else peak
        bw = math.sqrt(16 * math.log(2) / ratio(directivity))  # Gaussian beam: G = 16 ln2 / θ²
        g = max(min(peak, -8), peak - 12 * (s["off"] / bw) ** 2)
    deg = math.degrees
    mass = lambda e: 1 / (math.sin(e) + .15 * (deg(e) + 3.885) ** -1.253)
    air = lambda e: .035 * min(1, f / 1e9) ** 2 * mass(e)
    pol = 0 if a == "dish" or (p["satPol"] == "circular" and a in ("turnstile", "crossed")) else 3
    signal = p["eirp"] - 20 * math.log10(4 * math.pi * s["range"] * 1e3 / lam) - air(s["el"]) - pol + g - p["line"]
    ground = SPILL[a] + (0 if a in ("whip", "turnstile") else (1 - SPILL[a]) * norm.sf(aim / (bw / math.sqrt(8 * math.log(2)))))
    through, mhz = ratio(-air(aim)), math.log10(f / 1e6)
    a_, b_ = P372[p["site"]]
    hears = (1 - ground) * (through * (2.7 + 290 * ratio(52 - 23 * mhz)) + 275 * (1 - through)) + 290 * ground + 290 * ratio(a_ - b_ * mhz)
    L = ratio(p["line"])
    t = hears / L + 290 * (1 - 1 / L) + 290 * (ratio(p["nf"]) - 1)
    return signal, 10 * math.log10(KB * t * 1000), t


dc = dn = 0
for x in data["links"]:
    sig, n0, t = link(x["p"], x["s"])
    dc = max(dc, abs(sig - x["c"])); dn = max(dn, abs(n0 + 10 * math.log10(x["bw"]) - x["n"]))
report("signal, dB", dc, .02)  # 1.133 for the beam solid angle is a rounded constant
report("noise, dB", dn, .02)

OMEGA, RE, F = 7.292115146706979e-5, 6378.137, 1 / 298.257223563
lat, lon = math.radians(40), math.radians(-75)
e2 = F * (2 - F); N = RE / math.sqrt(1 - e2 * math.sin(lat) ** 2)
SITE = np.array([N * math.cos(lat) * math.cos(lon), N * math.cos(lat) * math.sin(lon), N * (1 - e2) * math.sin(lat)])


def spin(a, v):
    c, s = np.cos(a), np.sin(a)
    return np.stack([c * v[:, 0] + s * v[:, 1], c * v[:, 1] - s * v[:, 0], v[:, 2]], 1)


def gmst(ms):
    T = (ms / 86400000 + 2440587.5 - 2451545) / 36525
    return np.radians((67310.54841 + (3155760000 + 8640184.812866) * T + .093104 * T ** 2 - 6.2e-6 * T ** 3) / 240 % 360)


def ranges(sat, epoch, t, late, swing):
    r = np.array([sat.sgp4_tsince((x - late * 1000 - epoch) / 60000)[1] for x in t])
    return np.linalg.norm(spin(gmst(t) - swing, r) - SITE, axis=1)


worst = dict.fromkeys(["frequency, Hz", "lateness, s", "swing, degrees", "error bars, share", "fly-by range, km", "fly-by speed, km/s"], 0.)
up = lambda k, v: worst.__setitem__(k, max(worst[k], abs(float(v))))
for x in data["fits"]:
    t, y, f = np.array(x["t"]), np.array(x["y"]), x["f"]
    sat = Satrec.twoline2rv(*x["tle"])
    if x["used"] != [len(t)] * 2: continue  # compare only fits that set nothing aside
    size = np.array([100, 1, .003])
    def model(q):  # range rate by differencing the range over a second: a different route
        p = (q - 10) * size  # started away from zero so that SciPy's relative steps work
        return (f + p[0]) * (1 - (ranges(sat, x["epoch"], t + 500, p[1], p[2]) - ranges(sat, x["epoch"], t - 500, p[1], p[2])) * 1000 / C) - y
    s = least_squares(model, [10, 10, 10], diff_step=1e-4, xtol=1e-12, ftol=1e-12)
    sd = np.sqrt(np.diag(np.linalg.inv(s.jac.T @ s.jac)) * 2 * s.cost / (len(t) - 3)) * size
    s.x = (s.x - 10) * size
    up("frequency, Hz", s.x[0] - x["offset"]); up("lateness, s", s.x[1] - x["late"]); up("swing, degrees", math.degrees(s.x[2] - x["swing"]))
    for a, b in zip(sd, (x["sig"]["offset"], x["sig"]["late"], x["sig"]["swing"])): up("error bars, share", a / b - 1)
    u = (t - t[0]) / 1000
    unit = np.array([100, 10, 100, 1])  # as above: parameters near 10, so relative steps are sensible
    fly = lambda q: (lambda p: (f + p[0]) * (1 - p[3] ** 2 * (u - p[1]) / np.hypot(p[2], p[3] * (u - p[1])) * 1000 / C) - y)((q - 10) * unit)
    s = min((least_squares(fly, np.array([100, u[-1] / 2, d, 7]) / unit + 10, jac="3-point", diff_step=1e-4, xtol=1e-14, ftol=1e-14) for d in (500, 1500)), key=lambda q: q.cost)
    s.x = (s.x - 10) * unit
    up("fly-by range, km", abs(s.x[2]) - x["range"]); up("fly-by speed, km/s", abs(s.x[3]) - x["speed"])
for (k, v), lim in zip(worst.items(), (.5, .05, .01, .03, 1., .01)): report(k, v, lim)
print(f"{len(data['links'])} links and {len(data['fits'])} fits compared")
sys.exit(bool(bad))
