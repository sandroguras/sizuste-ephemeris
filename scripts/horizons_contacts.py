# SPDX-License-Identifier: GPL-3.0-only
"""Solve independently sampled JPL Horizons geocentric or local astrometric contacts in TT."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import numpy as np

RADII = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]
TARGETS = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999]


def lookup(body, epochs, site=None):
    if len(epochs) > 3500:
        return np.vstack([lookup(body, part, site) for part in np.array_split(epochs, 2)])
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
    if site:
        lon, lat, height = site
        settings = f"CENTER='coord@399'\nCOORD_TYPE='GEODETIC'\nSITE_COORD='{lon},{lat},{height}'"
        query = query.replace("CENTER='500@399'", settings)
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


def geometry(ids, times, site=None):
    sun = lookup(0, times, site)
    planets = np.empty_like(sun)
    for body in np.unique(ids):
        mask = ids == body
        planets[mask] = lookup(body, times[mask], site)
    a, b = np.radians(sun[:, :2]).T
    c, d = np.radians(planets[:, :2]).T
    hav = np.sin((b-d)/2)**2 + np.cos(b)*np.cos(d)*np.sin((a-c)/2)**2
    angle = 2*np.arcsin(np.sqrt(hav))
    sd, pd = sun[:, 2]*149597870.7, planets[:, 2]*149597870.7
    rs = np.arcsin(RADII[0]/sd)
    rp = np.arcsin(np.array(RADII)[ids]/pd)
    return angle/rs, rp/rs, pd < sd, np.abs(1/pd-1/sd)*6378.137/rs
