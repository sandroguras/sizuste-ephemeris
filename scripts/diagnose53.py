# SPDX-License-Identifier: GPL-3.0-only
"""Diagnostics after validation. Nothing here changes the tables.

1. Explain the longitude differences before 1799 by one small rotation per date, common to all bodies.
2. Measure the offset between the longitude frame (IAU 1976/1980) and the house frame (IAU 2006/2000A).
"""
import json

import erfa
import numpy as np

from model53 import FRAME_OFFSET, ROOT, apparent, frame, wrap

rows = json.loads((ROOT / 'tests/fixtures/longitudes53.json').read_text())['common']
jd = np.array(sorted({r[1] for r in rows}))
ref = np.array([[r[2] for r in rows if r[0] == b] for b in range(10)])
model = [apparent(b, jd) for b in range(10)]
lon, lat = (np.array([m[k] for m in model]) for k in (0, 1))
e = wrap(lon - ref) * 3600
left = []
for i in np.flatnonzero(jd < 2378131.5):
    l, t = np.radians(lon[:, i]), np.tan(np.radians(lat[:, i]))
    a = np.column_stack([np.ones(10), t * np.sin(l), t * np.cos(l)])
    left.append(e[:, i] - a @ np.linalg.lstsq(a, e[:, i], rcond=None)[0])
left = np.abs(left)
before = np.abs(e[:, jd < 2378131.5])
print(f'before 1799, model minus Horizons: median {np.median(before):.5f} max {before.max():.5f} arcsec')
print(f'after one rotation per date:       median {np.median(left):.5f} max {left.max():.5f} arcsec')

for year, t in ((1600, 2305447.5), (1700, 2341972.5), (1800, 2378527.5), (1900, 2415020.5)):
    t = np.array([t])
    now = erfa.rx(erfa.obl06(t, 0.) + erfa.nut06a(t, 0.)[1], erfa.pnm06a(t, 0.))
    x = np.einsum('nij,nkj->nik', now, frame(t))[0, :, 0]  # Equinox of the longitude frame in the house frame.
    print(year, 'longitude in the house frame minus longitude in the table frame:',
          f'{np.degrees(np.arctan2(x[1], x[0])) * 3600 - FRAME_OFFSET * 3600:.3f} arcsec')
