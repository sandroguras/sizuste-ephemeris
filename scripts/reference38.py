# SPDX-License-Identifier: GPL-3.0-only
"""Solve independently sampled JPL Horizons geocentric astrometric contacts in TT."""
import json
from pathlib import Path
import struct

import numpy as np
from numpy.polynomial import Chebyshev

from horizons_contacts import geometry


def roots(poly):
    return sorted(x.real for x in poly.roots() if abs(x.imag) < 1e-8 and abs(x.real) < 2.25)


# Only take candidate identifiers and approximate centers from the fit, never coefficients.
data = Path('data/contacts38.bin').read_bytes()
assert data[:8] == b'SZCONT38'
records = list(struct.iter_unpack('<I4xd144x', data[8:]))
offsets = np.arange(-6, 7)*.375
ids = np.repeat([row[0] for row in records], len(offsets))
times = (np.array([row[1] for row in records])[:, None]+offsets).ravel()
samples = np.array(geometry(ids, times)).reshape(4, -1, len(offsets))
events, contacts = [], []
for i, (body, center) in enumerate(records):
    sep, ratio, front, _ = samples[:, i]
    c = Chebyshev.fit(offsets, sep**2, 12)
    r = Chebyshev.fit(offsets, ratio, 8)
    closest = min(roots(c.deriv()), key=c)
    assert abs(closest) < .03 and np.all(front == front[0])
    event = [body, center, 'transit' if front[0] else 'occultation',
             float(np.sqrt(max(c(closest), 0))), None, None, None, None]
    for sign, columns in [(1, (4, 7)), (-1, (5, 6))]:
        eq = c-(1+sign*r)**2
        hits = roots(eq)
        assert len(hits) in (0, 2)
        for x, col in zip(hits, columns):
            event[col] = center+x
            contacts.append((i, col, sign, eq.deriv()(x)/(2*(1+sign*r(x)))))
    events.append(event)

# Refine every root directly against Horizons. No runtime evaluator is used here.
contact_ids = np.array([events[i][0] for i, *_ in contacts])
for iteration in range(2):
    times = np.array([events[i][col] for i, col, *_ in contacts])
    sep, ratio, _, parallax = geometry(contact_ids, times)
    corrections = []
    for j, (i, col, sign, speed) in enumerate(contacts):
        delta = (sep[j]-1-sign*ratio[j])/speed
        corrections.append(abs(delta)*86400)
        events[i][col] = float(times[j]-delta)
    print('Newton seconds', np.percentile(corrections, [50, 95, 100]), flush=True)
assert max(corrections) < .02
fixture = Path('tests/fixtures/contacts38.json')
fixture.write_text(json.dumps(events, separators=(',', ':'), allow_nan=False)+'\n')

# First-order differential parallax for a one-Earth-radius displacement
# projected along the separation axis. This is a scale, not a site prediction.
radial = np.array([abs(row[3]) for row in contacts])
def summary(values):
    return dict(zip(('median', 'p95', 'max'), np.percentile(values, [50, 95, 100]).tolist()))


sensitivity = {
    'unit': 'seconds',
    'lastNewtonChange': summary(corrections),
    'projectedEarthRadiusLinearEstimate': summary(parallax*86400/radial),
    'solarRadiusPlus100kmLinearEstimate': summary((100/695700)*86400/radial)
}
Path('benchmarks/sensitivity38.json').write_text(json.dumps(sensitivity, indent=2)+'\n')
