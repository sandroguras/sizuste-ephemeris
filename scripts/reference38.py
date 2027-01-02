# SPDX-License-Identifier: GPL-3.0-only
"""Solve independently sampled JPL Horizons geocentric astrometric contacts in TT."""
from hashlib import sha256
import json
from pathlib import Path
import struct
import subprocess

import numpy as np
from numpy.polynomial import Chebyshev

RADII = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]
TARGETS = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999]


def lookup(body, epochs):
    if len(epochs) > 3500:
        return np.vstack([lookup(body, part) for part in np.array_split(epochs, 2)])
    dates, reverse = np.unique(epochs, return_inverse=True)
    query = f"""!$$SOF
COMMAND='{TARGETS[body]}'
OBJ_DATA='NO'
EPHEM_TYPE='OBSERVER'
CENTER='500@399'
TIME_TYPE='TT'
QUANTITIES='1,20'
ANG_FORMAT='DEG'
EXTRA_PREC='YES'
CSV_FORMAT='YES'
CAL_FORMAT='JD'
TLIST=""" + ''.join(f"'{jd:.9f}'\n" for jd in dates)
    cache = Path('.cache') / ('reference38-' + sha256(query.encode()).hexdigest())
    if not cache.exists():
        raw = subprocess.check_output([
            'curl', '--retry', '3', '--max-time', '180', '-fsS', '-F', 'format=json',
            '-F', 'input=@-;filename=input.txt', 'https://ssd.jpl.nasa.gov/api/horizons_file.api'
        ], input=query.encode())
        response = json.loads(raw)['result']
        if '$$SOE' not in response:
            raise ValueError(response[:500])
        cache.write_text(response)
    header, table = cache.read_text().split('$$SOE')
    assert all(key in header for key in ('JDTT', 'ICRF', '(399)', f'({TARGETS[body]})'))
    rows = [s.split(',') for s in table.split('$$EOE')[0].strip().splitlines()]
    values = np.array([[float(r[i]) for i in (0, 3, 4, 5)] for r in rows])
    assert np.isfinite(values).all() and np.all(values[:, 3] > 0)
    np.testing.assert_allclose(values[:, 0], dates, rtol=0, atol=2e-8)
    print('Horizons', body, len(rows), flush=True)
    return values[reverse, 1:]


def geometry(ids, times):
    sun = lookup(0, times)
    planets = np.empty_like(sun)
    for body in np.unique(ids):
        mask = ids == body
        planets[mask] = lookup(body, times[mask])
    a, b = np.radians(sun[:, :2]).T
    c, d = np.radians(planets[:, :2]).T
    hav = np.sin((b-d)/2)**2 + np.cos(b)*np.cos(d)*np.sin((a-c)/2)**2
    angle = 2*np.arcsin(np.sqrt(hav))
    sd, pd = sun[:, 2]*149597870.7, planets[:, 2]*149597870.7
    rs = np.arcsin(RADII[0]/sd)
    rp = np.arcsin(np.array(RADII)[ids]/pd)
    return angle/rs, rp/rs, pd < sd, np.abs(1/pd-1/sd)*6378.137/rs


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
