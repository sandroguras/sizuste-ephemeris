# SPDX-License-Identifier: GPL-3.0-only
"""Sample every unused conjunction window independently of the fit and its selection."""
import json
import numpy as np
from reference36 import data, de, ts, windows, erfa, observer

old = np.array(json.loads((data / 'limb35.json').read_text()))
old[:, 8] = 1
# Odd dyadic offsets within 0.75 day, distinct from quarter-day and Chebyshev samples.
epochs = np.array([(body, t + ((k * 997 % 1536) * 2 - 1535) / 2048)
                   for k, (body, t) in enumerate(windows())
                   if not np.any((old[:, 0] == body) & (np.abs(old[:, 1] - t) <= 6))])
step = 1 / 512
offsets = np.array([-4, -2, -1, 0, 1, 2, 4]) * step
result = np.zeros((len(epochs), 9))
result[:, :2] = epochs
# Use TT epochs exactly representable as doubles. Recompute the apparent
# position at every offset, including light time, aberration and frame motion.
for body, target in enumerate([199, 299, 4, 5, 6, 7, 8, 9], start=2):
    mask = epochs[:, 0] == body
    times = ts.tt_jd((epochs[mask, 1, None] + offsets).ravel())
    earth = de[399].at(times)
    deflectors = tuple(i for i in (10, 599, 699) if i // 100 != target)
    apparent = earth.observe(de[target]).apparent(deflectors=deflectors)
    jd = times.tt
    frame = erfa.rx(erfa.obl80(jd, 0.) + erfa.nut80(jd, 0.)[1], erfa.pnm80(jd, 0.))

    def measure(direction):
        x, y, _ = np.einsum('nij,jn->in', frame, direction.position.au)
        lon = (np.degrees(np.arctan2(y, x)) % 360).reshape(-1, 7)

        def gap(i, j):
            return (lon[:, i] - lon[:, j] + 180) % 360 - 180
        return np.column_stack((lon[:, 3], (8 * gap(4, 2) - gap(5, 1)) / (12 * step)))

    result[mask, 2:4] = measure(apparent)
    if body >= 4:
        obs = observer(body, target, times, earth)
        apparent = obs.apparent(deflectors=deflectors)
    result[mask, 4:6] = measure(apparent)
    sun = earth.observe(de[10]).apparent(deflectors=(599, 699))
    radius = np.arcsin(695700 / sun.distance().km)
    ratio = (apparent.separation_from(sun).radians / radius).reshape(-1, 7)
    behind = (apparent.distance().au > sun.distance().au).reshape(-1, 7)
    result[mask, 6:8] = np.column_stack((ratio.min(axis=1), behind[:, 3]))

assert np.all(result[:, 6] > 0)
(data / 'limb36.json').write_text(json.dumps(np.vstack([old, result]).tolist(),
                                            separators=(',', ':'), allow_nan=False) + '\n')
