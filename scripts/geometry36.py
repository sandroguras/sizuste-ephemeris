# SPDX-License-Identifier: GPL-3.0-only
"""Check whether wider Horizons finite differences cross the opaque disk."""
import json
import numpy as np
from reference36 import data, de, observer, ts

rows = np.array(json.loads((data / 'horizons36.json').read_text()))
offsets = np.arange(-4, 5) / 64
minimum = np.zeros(len(rows))
for body, target in enumerate([199, 299, 4, 5, 6, 7, 8, 9], 2):
    mask = rows[:, 0] == body
    if not mask.any():
        continue
    times = ts.tt_jd((rows[mask, 1, None] + offsets).ravel())
    earth = de[399].at(times)
    obs = observer(body, target, times, earth)
    deflectors = tuple(i for i in (10, 599, 699) if i // 100 != target)
    sun = earth.observe(de[10]).apparent(deflectors=(599, 699))
    radius = np.arcsin(695700 / sun.distance().km)
    ratio = obs.apparent(deflectors=deflectors).separation_from(sun).radians / radius
    minimum[mask] = ratio.reshape(-1, len(offsets)).min(axis=1)
assert np.all(minimum > 0)
print('Wider stencils crossing disk', (minimum <= 1).sum())
(data / 'geometry36.json').write_text(json.dumps(np.column_stack((rows[:, :2], minimum)).tolist(),
                                                separators=(',', ':'), allow_nan=False) + '\n')
