# SPDX-License-Identifier: GPL-3.0-only
"""Astrometric disk geometry for close geocentric conjunctions, TT."""
from pathlib import Path
import struct
import numpy as np
from numpy.polynomial.chebyshev import chebfit, chebpts1
from reference36 import de, correction, ts

START, END = 2378527.5, 2524228.5
RADII = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]


def coarse(target, dates):
    earth = de[399].at(ts.tt_jd(dates))
    sun = earth.observe(de[10])
    return earth.observe(de[target]).separation_from(sun).radians / np.arcsin(RADII[0]/sun.distance().km)


def candidates(target):
    # Find all daily minima near the Sun, including a margin for fast inferior conjunctions.
    grid = np.arange(START-4, END+5)
    r = np.concatenate([coarse(target, part) for part in np.array_split(grid, 12)])
    t = grid[1:-1][(r[1:-1] <= r[:-2]) & (r[1:-1] < r[2:]) & (r[1:-1] < 9)]
    for h in (.5, .05, .005):
        a, b, c = coarse(target, (t[:, None] + [-h, 0, h]).ravel()).reshape(-1, 3).T**2
        t += h*(a-c)/(2*(a-2*b+c))
    return np.round(t[coarse(target, t) < 1.25]*1024)/1024


nodes = chebpts1(32)
records = []
for body, target in enumerate([199, 299, 4, 5, 6, 7, 8, 9], 2):
    centers = candidates(target)
    print(body, len(centers), flush=True)
    if not len(centers):
        continue
    dates = (centers[:, None] + 3*nodes).ravel()
    times = ts.tt_jd(dates)
    earth = de[399].at(times)
    sun = earth.observe(de[10])
    planet = earth.observe(de[target])
    if body >= 4:
        # Some satellite kernels use a different system barycenter than DE440.
        # Obtain the entire planet center in the common solar-system frame.
        emission = times.tdb - planet.light_time
        states = correction(body, emission, origin=0)
        xyz = states[:3] - earth.position.au
        dt = (np.linalg.norm(xyz, axis=0) - planet.distance().au) / 173.14463267424034
        planet.position.au[:] = xyz - states[3:] * (86400 * dt)
    solar = np.arcsin(RADII[0]/sun.distance().km)
    c = (planet.separation_from(sun).radians / solar)**2
    ratio = np.arcsin(RADII[body]/planet.distance().km)/solar
    transit = (planet.distance().km < sun.distance().km).reshape(-1, len(nodes))
    assert (transit == transit[:, :1]).all()
    series = [chebfit(nodes, arr.reshape(-1, len(nodes)).T, degree).T
              for arr, degree in [(c, 23), (ratio, 7)]]
    for jd, front, coef in zip(centers, transit[:, 0], np.hstack(series)):
        assert np.isfinite(coef).all()
        records.append((jd, struct.pack('<IId4d28f', body, int(front), jd, *coef)))
Path('data/contacts38.bin').write_bytes(b'SZCONT38'+b''.join(row for _, row in sorted(records)))
