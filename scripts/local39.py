# SPDX-License-Identifier: GPL-3.0-only
"""Build the transit pack and independently solve site contacts using DE440."""
import json
import struct
from pathlib import Path
import numpy as np
from numpy.polynomial.chebyshev import chebfit, chebpts1
from skyfield.api import wgs84
from skyfield.framelib import itrs
from reference36 import de, ts

raw = Path("data/contacts38.bin").read_bytes()
records = [struct.unpack_from("<IId", raw, i) for i in range(8, len(raw), 160)]
sites = [(0, 0, 0), (47.01, 28.86, 80), (-33.87, 151.21, 50),
         (19.82, -155.47, 4205), (78.22, 15.65, 10), (-75, -179, 100)]
output, rows = [], []
for body, target, radius in [(2, 199, 2439.7), (3, 299, 6051.8)]:
    centers = np.array([t for i, front, t in records if i == body and front])
    x = chebpts1(32)
    offsets = np.tile(3*x, len(centers))
    times = ts.tt_jd(np.repeat(centers, len(x)), offsets)
    earth = de[399].at(times)
    objects = [earth.observe(de[k]) for k in (10, target)]
    series = [obj.position.km for obj in objects]
    for k, obj in zip((10, target), objects):
        series.append(de[k].at(times - obj.light_time).velocity.km_per_s)
    # Factor out daily rotation before fitting the slowly changing orientation.
    c, s = np.cos(2*np.pi*offsets), np.sin(2*np.pi*offsets)
    z = np.zeros_like(c)
    undo = np.array([[c, s, z], [-s, c, z], [z, z, z+1]])
    matrix = np.einsum("jin,jkn->ikn", itrs.rotation_at(times), undo)
    series.append(matrix.reshape(9, -1))
    y = np.vstack(series).reshape(-1, len(x))
    coef = chebfit(x, y.T, 15).T.reshape(21, len(centers), 16)
    for i, t in enumerate(centers):
        output.append((t, struct.pack("<dd", body, t) + coef[:, i].astype("<f8").tobytes()))
    for lat, lon, height in sites:
        observer = de[399] + wgs84.latlon(lat, lon, height)

        def gap(jd, sign=1):
            point = observer.at(ts.tt_jd(jd))
            sun, planet = point.observe(de[10]), point.observe(de[target])
            return (sun.separation_from(planet).radians - np.arcsin(695700/sun.distance().km)
                    - sign*np.arcsin(radius/planet.distance().km))

        # Locate each local minimum independently, then bracket each side.
        contacts = []
        for sign in (1, -1):
            mid = centers.copy()
            for h in (0.02, 0.004, 0.0008, 0.00016, 0.000032):
                a, b, d = gap(np.concatenate([mid-h, mid, mid+h]), sign).reshape(3, -1)
                mid += np.clip(h*(a-d)/(2*(a-2*b+d)), -h, h)
            active = gap(mid, sign) < 0
            inside = np.tile(mid, 2)
            outside = inside + np.repeat([-.6, .6], len(mid))
            assert np.all(gap(outside, sign) > 0)
            for _ in range(32):
                trial = (inside + outside)/2
                hit = gap(trial, sign) <= 0
                inside = np.where(hit, trial, inside)
                outside = np.where(hit, outside, trial)
            contacts.extend(np.where(active, inside.reshape(2, -1), np.nan))
        for t, values in zip(centers, np.array(contacts)[[0, 2, 3, 1]].T):
            rows.append(dict(id=body, center=t, site=dict(lat=lat, lon=lon, height=height),
                             times=[float(v) if np.isfinite(v) else None for v in values]))
        print(body, lat, len(centers), active.sum(), flush=True)
Path("data/local39.bin").write_bytes(b"SZSITE39"+b"".join(r for _, r in sorted(output)))
Path("tests/fixtures/local39.json").write_text(json.dumps(rows, indent=2, allow_nan=False)+"\n")
