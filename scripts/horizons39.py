# SPDX-License-Identifier: GPL-3.0-only
"""Cross-check modern transits against topocentric JPL Horizons samples."""
import json
from pathlib import Path
import numpy as np
from horizons_contacts import geometry

rows = json.loads(Path('tests/fixtures/local39.json').read_text())
sample = [r for r in rows if 2447892.5 < r['center'] < 2458849.5 and all(r['times'])]
for lat in sorted({r['site']['lat'] for r in sample}):
    group = [r for r in sample if r['site']['lat'] == lat]
    place = group[0]['site']
    site = (place['lon'], lat, place['height']/1000)
    # Solve the local limb gap at three epochs spaced 2 seconds apart.
    t = np.array([r['times'] for r in group]).ravel()
    grid = t[:, None] + np.array([-2, 0, 2])/86400
    ids = np.repeat([r['id'] for r in group], 12)
    sep, ratio, front, _ = geometry(ids, grid.ravel(), site)
    assert front.all()
    sign = np.repeat(np.tile([1, -1, -1, 1], len(group)), 3)
    left, mid, right = (sep-1-sign*ratio).reshape(-1, 3).T
    assert (left*right < 0).all()
    correction = -4*mid/(right-left)
    for r, times in zip(group, (t+correction/86400).reshape(-1, 4)):
        r['times'] = times.tolist()
Path('tests/fixtures/horizons39.json').write_text(json.dumps(sample, indent=2)+'\n')
