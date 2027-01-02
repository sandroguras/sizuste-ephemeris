# SPDX-License-Identifier: GPL-3.0-only
"""Independent, unrounded apparent longitude stencils with satellite-system center corrections."""
from hashlib import sha256
import json
import struct
import subprocess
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


def correction(body, times, origin=None):
    """Return geometric states relative to the system barycenter or a named numeric origin."""
    if origin is None:
        origin = body
    # Keep queries within Horizons file API limits. No concurrent requests.
    if len(times) > 5000:
        return np.hstack([correction(body, chunk, origin) for chunk in np.array_split(times, 2)])
    target = body * 100 + 99
    dates, index = np.unique(times, return_inverse=True)
    query = f"""!$$SOF
COMMAND='{target}'
OBJ_DATA='NO'
EPHEM_TYPE='VECTORS'
CENTER='500@{origin}'
TIME_TYPE='TDB'
VEC_TABLE='2'
REF_PLANE='FRAME'
OUT_UNITS='KM-S'
CSV_FORMAT='YES'
TLIST=""" + ''.join(f"'{jd:.9f}'\n" for jd in dates)
    cache = Path('.cache') / ('center35-' + sha256(query.encode()).hexdigest())
    if not cache.exists():
        raw = subprocess.check_output([
            'curl', '--retry', '3', '--max-time', '100', '-fsS', '-F', 'format=json',
            '-F', 'input=@-;filename=input.txt', 'https://ssd.jpl.nasa.gov/api/horizons_file.api'
        ], input=query.encode())
        response = json.loads(raw)['result']
        if '$$SOE' not in response:
            raise ValueError(response[:500])
        cache.write_text(response)
    header, table = cache.read_text().split('$$SOE')
    sources = [s.strip() for s in header.splitlines() if 'body name:' in s]
    if not (f'({target})' in sources[0] and f'({origin})' in sources[1]
            and 'ICRF' in header and 'KM-S' in header and 'GEOMETRIC' in header):
        raise ValueError(header[:1600])
    rows = [s.split(',') for s in table.split('$$EOE')[0].strip().splitlines()]
    states = np.array([[float(r[0]), *map(float, r[2:8])] for r in rows])
    print(body, len(rows), cache.name, sources[0], flush=True)
    if states.shape != (len(dates), 7) or not np.isfinite(states).all():
        raise ValueError('Incomplete Horizons data')
    np.testing.assert_allclose(states[:, 0], dates, rtol=0, atol=2e-8)
    return states[index, 1:].T / 149597870.7


def observer(body, target, times, earth):
    obs = earth.observe(de[target])
    if body >= 4:
        emission = times.tdb - obs.light_time
        states = correction(body, emission)
        delta = states[:3]
        # First-order change in emission time when moving from barycenter to center.
        dt = (np.linalg.norm(obs.position.au + delta, axis=0) - obs.distance().au) / 173.14463267424034
        velocity = de[target].at(ts.tdb_jd(emission)).velocity.au_per_d + states[3:] * 86400
        obs.position.au[:] += delta - velocity * dt
    return obs


def windows():
    records = (Path('data') / 'windows30.bin').read_bytes()
    assert records[:8] == b'SZWIND30'
    return list(struct.iter_unpack('<Id196x', records[8:]))
