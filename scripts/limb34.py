# SPDX-License-Identifier: GPL-3.0-only
"""Independent, unrounded apparent longitude stencils at the Phase 30 epochs."""
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from skyfield.api import load, load_file
import erfa

kernel = Path('.cache/de440.bsp')
if sha256(kernel.read_bytes()).hexdigest() != 'a4ce9bf9b3282becc9f4b2ac3cebe03a2ae7599981aabd7265fd8482fff7c4b5':
    raise ValueError('Expected JPL DE440')
de = load_file(str(kernel))
ts = load.timescale(builtin=True)
data = Path('tests/fixtures')
epochs = np.array(json.loads((data / 'velocity30.json').read_text()))[:, :2]
step = 1 / 512
offsets = np.array([-4, -2, -1, 0, 1, 2, 4]) * step
result = np.zeros((len(epochs), 5))
result[:, :2] = epochs
geometry = np.zeros((len(epochs), 3))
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
    x, y, _ = np.einsum('nij,jn->in', frame, apparent.position.au)
    lon = (np.degrees(np.arctan2(y, x)) % 360).reshape(-1, 7)
    result[mask, 2] = lon[:, 3]
    # Wrap each angular difference separately across the Aries point.
    def gap(i, j):
        return (lon[:, i] - lon[:, j] + 180) % 360 - 180
    result[mask, 3] = (8 * gap(4, 2) - gap(5, 1)) / (12 * step)
    result[mask, 4] = (8 * gap(5, 1) - gap(6, 0)) / (24 * step)

    # Flag point-mass deflection inside the nominal photosphere separately.
    sun = earth.observe(de[10]).apparent(deflectors=(599, 699))
    radius = np.arcsin(695700 / sun.distance().km)
    ratio = (apparent.separation_from(sun).radians / radius).reshape(-1, 7)
    behind = (apparent.distance().au > sun.distance().au).reshape(-1, 7)
    geometry[mask] = np.column_stack((ratio[:, 3], ratio.min(axis=1), behind[:, 3]))

if not np.isfinite(result).all() or not np.all(geometry[:, 1] > 0):
    raise ValueError('Incomplete reference')
for name, rows in [('limb34', result), ('limb34-geometry', geometry)]:
    (data / (name + '.json')).write_text(json.dumps(rows.tolist(), separators=(',', ':'), allow_nan=False) + '\n')
