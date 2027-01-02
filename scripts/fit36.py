# SPDX-License-Identifier: GPL-3.0-only
"""Fit smooth longitude and a separate rational approximation of solar deflection."""
import struct
from pathlib import Path
import numpy as np
from numpy.polynomial.chebyshev import chebfit, chebpts1
from reference36 import de, ts, observer, windows, erfa

records = windows()
pack = bytearray(b'SZLIMB36')
nodes = chebpts1(32)
for body, target in enumerate([199, 299, 4, 5, 6, 7, 8, 9], 2):
    centers = np.array([t for i, t in records if i == body])
    # Allow for conjunctions between sample instants. No validation epochs enter selection.
    check = ts.tt_jd((centers[:, None] + np.arange(-1, 1.01, .25)).ravel())
    earth = de[399].at(check)
    sun = earth.observe(de[10])
    distance = earth.observe(de[target]).separation_from(sun).radians / np.arcsin(695700 / sun.distance().km)
    centers = centers[distance.reshape(-1, 9).min(axis=1) < 4.5]
    print('windows', body, len(centers), flush=True)
    if not len(centers):
        continue
    times = ts.tt_jd((centers[:, None] + 2 * nodes).ravel())
    earth = de[399].at(times)
    obs = observer(body, target, times, earth)
    deflectors = tuple(i for i in (599, 699) if i // 100 != target)
    sun = earth.observe(de[10])
    radius = np.arcsin(695700 / sun.distance().km)
    c = (obs.separation_from(sun).radians / radius)**2
    smooth = obs.apparent(deflectors=deflectors)
    d = (smooth.separation_from(sun.apparent(deflectors=(599, 699))).radians / radius)**2
    bent = obs.apparent(deflectors=(10, *deflectors))
    jd = times.tt
    frame = erfa.rx(erfa.obl80(jd, 0.) + erfa.nut80(jd, 0.)[1], erfa.pnm80(jd, 0.))

    def longitude(direction):
        x, y, _ = np.einsum('nij,jn->in', frame, direction.position.au)
        return np.degrees(np.unwrap(np.arctan2(y, x).reshape(-1, len(nodes)), axis=1)).ravel()

    a = longitude(smooth)
    b = ((longitude(bent) - a + 180) % 360 - 180) * c
    arrays = [chebfit(nodes, v.reshape(-1, len(nodes)).T, order).T
              for v, order in [(a, 20), (b, 10), (c, 10), (d, 10)]]
    for t, coeff in zip(centers, np.hstack(arrays)):
        if not np.isfinite(coeff).all():
            raise ValueError(t)
        pack.extend(struct.pack('<Id3d18f3d8f3d8f3d8f', body, t, *coeff))
Path('data/limb36.bin').write_bytes(pack)
