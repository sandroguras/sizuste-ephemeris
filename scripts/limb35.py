# SPDX-License-Identifier: GPL-3.0-only
"""Independent, unrounded apparent longitude stencils with satellite-system center corrections."""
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
import subprocess

archive = data / 'centers35.json'
centers = json.loads(archive.read_text()) if archive.exists() else {}


def correction(body, times):
    target = body * 100 + 99
    dates, index = np.unique(times, return_inverse=True)
    if str(body) not in centers:
        query = f"""!$$SOF
COMMAND='{target}'
OBJ_DATA='NO'
EPHEM_TYPE='VECTORS'
CENTER='500@{body}'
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
        if not (f'({target})' in sources[0] and f'({body})' in sources[1]
                and 'ICRF' in header and 'KM-S' in header and 'GEOMETRIC' in header):
            raise ValueError(header[:1600])
        rows = [s.split(',') for s in table.split('$$EOE')[0].strip().splitlines()]
        centers[str(body)] = dict(sources=sources, states=[
            [float(r[0]), *map(float, r[2:8])] for r in rows])
        print(sources, len(rows), flush=True)
    states = np.array(centers[str(body)]['states'])
    if states.shape != (len(dates), 7) or not np.isfinite(states).all():
        raise ValueError('Incomplete Horizons data')
    np.testing.assert_allclose(states[:, 0], dates, rtol=0, atol=2e-8)
    return states[index, 1:].T / 149597870.7


old = np.array(json.loads((data / 'limb34.json').read_text()))
fresh = np.array(json.loads((data / 'epochs35.json').read_text()))
epochs = np.vstack((old[:, :2], fresh))
step = 1 / 512
offsets = np.array([-4, -2, -1, 0, 1, 2, 4]) * step
result = np.zeros((len(epochs), 9))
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

    def measure(direction):
        x, y, _ = np.einsum('nij,jn->in', frame, direction.position.au)
        lon = (np.degrees(np.arctan2(y, x)) % 360).reshape(-1, 7)

        def gap(i, j):
            return (lon[:, i] - lon[:, j] + 180) % 360 - 180
        return np.column_stack((lon[:, 3], (8 * gap(4, 2) - gap(5, 1)) / (12 * step)))

    result[mask, 2:4] = measure(apparent)
    if body >= 4:
        obs = earth.observe(de[target])
        emission = times.tdb - obs.light_time
        states = correction(body, emission)
        delta = states[:3]
        # First-order change in emission time when moving from barycenter to center.
        dt = (np.linalg.norm(obs.position.au + delta, axis=0) - obs.distance().au) / 173.14463267424034
        velocity = de[target].at(ts.tdb_jd(emission)).velocity.au_per_d + states[3:] * 86400
        obs.position.au[:] += delta - velocity * dt
        apparent = obs.apparent(deflectors=deflectors)
    result[mask, 4:6] = measure(apparent)
    sun = earth.observe(de[10]).apparent(deflectors=(599, 699))
    radius = np.arcsin(695700 / sun.distance().km)
    ratio = (apparent.separation_from(sun).radians / radius).reshape(-1, 7)
    behind = (apparent.distance().au > sun.distance().au).reshape(-1, 7)
    result[mask, 6:8] = np.column_stack((ratio.min(axis=1), behind[:, 3]))

result[:len(old), 8] = 1
np.testing.assert_allclose(result[:len(old), :4], old[:, :4], rtol=0, atol=1e-9)
if not np.isfinite(result).all() or not np.all(result[:, 6] > 0):
    raise ValueError('Incomplete reference')
for dest, obj in [(archive, centers), (data / 'limb35.json', result.tolist())]:
    dest.write_text(json.dumps(obj, separators=(',', ':'), allow_nan=False) + '\n')
