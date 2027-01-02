# SPDX-License-Identifier: GPL-3.0-only
"""Write validation fixtures for tables that are already built. Nothing here feeds build53.py.

longitudes53.json  [id, jdTT, longitude, centre, separation] on 240 random dates shared by all bodies,
                   [id, ...] on random dates within five days of conjunctions in "sun"
stations53.json    five Horizons longitudes three hours apart around sampled stations, and a census of
                   every direction change on a three-day noon grid
angles53.json      ERFA sidereal time, obliquity and Placidus cusps; lunar nodes from an independent construction

Horizons has no planet centre for Saturn before 1750 and for Neptune and Pluto before 1800. There `centre`
is 0: the reference is the Horizons system barycentre plus the small barycentre-to-centre shift of model53.
`separation` is in solar radii, negative in front of the Sun, and null far from it.
Output: tests/fixtures. Usage: python validate53.py longitudes|stations|angles
"""
import json
import struct
import sys

import erfa
import numpy as np

import orientation29 as cusps
from build53 import END, START
from horizons53 import observer, observer_range
from model53 import HORIZONS, ROOT, apparent, nodes, wrap

FIRST_CENTRE = {4: 2305449.5, 5: 2305458.5, 6: 2360234.5, 7: 2305453.5, 8: 2378497.5, 9: 2378499.5}


def reference(body, jd):
    """Horizons longitudes of planet centres, and a flag for directly tabulated centres."""
    jd = np.asarray(jd, float)
    lon, direct = np.empty(len(jd)), jd >= FIRST_CENTRE.get(body, 0)
    if direct.any():
        lon[direct] = observer(HORIZONS[body], jd[direct])[:, 0]
    if (~direct).any():
        t = jd[~direct]
        shift = wrap(apparent(body, t)[0] - apparent(body, t, barycentre=True)[0])
        lon[~direct] = (observer(body, t)[:, 0] + shift) % 360
    return lon, direct


def rows(body, jd):
    lon, direct = reference(body, jd)
    radii = apparent(body, jd)[2]
    return [[body, float(t), round(float(x), 9), int(c), round(float(r), 4) if np.isfinite(r) else None]
            for t, x, c, r in zip(jd, lon, direct, radii)]


def minutes(jd):
    return np.round(np.asarray(jd) * 1440) / 1440


def longitudes():
    rng = np.random.default_rng(5310)
    # Both ends of the range are always included.
    common = np.sort(minutes(np.concatenate([rng.uniform(START, END, 230), rng.uniform(START, START + 9, 3),
                                             rng.uniform(END - 9, END, 7)])))
    data = {'common': [r for body in range(10) for r in rows(body, common)], 'sun': []}
    records = (ROOT / 'data/early-windows53.bin').read_bytes()[8:]
    windows = np.array([struct.unpack_from('<Id', records, i) for i in range(0, len(records), 208)])
    for body in range(2, 10):
        centre = windows[windows[:, 0] == body, 1]
        centre = centre[(centre > START + 5) & (centre < END - 5)]
        chosen = rng.choice(centre, min(90, len(centre)), replace=False)
        # Half the dates are within 1.2 days, where the planet can be beside or behind the Sun.
        reach = np.where(np.arange(len(chosen)) % 2, 5., 1.2)
        data['sun'] += rows(body, np.sort(minutes(chosen + rng.uniform(-1, 1, len(chosen)) * reach)))
    return 'longitudes53.json', data


def stations():
    rng = np.random.default_rng(5311)
    timing, census = [], []
    for body in range(2, 10):
        target = HORIZONS[body] if body in (2, 3) else body
        # Noon samples. System barycentres are enough to bracket outer-planet stations.
        t, lon = observer_range(target, START - 5.5, 24367, 3)
        v = wrap(np.diff(lon))
        turn = np.flatnonzero((v[1:] < 0) != (v[:-1] < 0))
        for i in turn:
            # Parabola through three samples around the change.
            at = float(t[i + 1] + 1.5 * (v[i] + v[i + 1]) / (v[i] - v[i + 1]))
            if START + 3 < at < END - 3:
                census.append([body, round(at, 2), int(v[i + 1] < 0)])
        mine = np.array([c[1] for c in census if c[0] == body])
        picked = np.sort(rng.choice(mine, 16, replace=False))
        jd = (np.round(picked * 24) / 24)[:, None] + np.arange(-2, 3) / 8
        lon, direct = reference(body, jd.ravel())
        for k, row in enumerate(lon.reshape(jd.shape)):
            timing.append([body, float(jd[k, 2]), int(direct[5 * k]), *np.round(row, 9).tolist()])
        print(body, len(mine), flush=True)
    return 'stations53.json', {'timing': timing, 'census': census}


def angles():
    rng = np.random.default_rng(5312)
    lats, deltas = [-60., -33.86, 12.5, 40.4, 51.48, 64.], [0., 15.3, 120., 3600., -3600.]
    houses = []
    for i, jd in enumerate([START + .05, END - .05, *rng.uniform(START + 1, END - 1, 238)]):
        jd, delta, lat = float(jd), deltas[i % 5], lats[i % 6]
        lon = float(np.round(rng.uniform(-180, 180), 4))
        tt = jd + delta / 86400
        gast = float(erfa.gst06a(jd, 0., tt, 0.))
        eps = float(erfa.obl06(tt, 0.) + erfa.nut06a(tt, 0.)[1])
        houses.append([jd, delta, lat, lon, float(np.degrees(gast) % 360), float(np.degrees(eps)),
                       cusps.angles(gast + np.radians(lon), eps, np.radians(lat))])
    jd = np.sort(rng.uniform(START + .01, END - .01, 900))
    step = 1 / 1024
    speed = wrap(nodes(jd + step, True) - nodes(jd - step, True)) / (2 * step)
    return 'angles53.json', {'houses': houses, 'nodes': np.column_stack((jd, nodes(jd, True), speed)).tolist()}


if __name__ == '__main__':
    name, data = {'longitudes': longitudes, 'stations': stations, 'angles': angles}[sys.argv[1]]()
    path = ROOT / 'tests/fixtures' / name
    path.write_text(json.dumps(data, separators=(',', ':'), allow_nan=False) + '\n')
    print(name, {k: len(v) for k, v in data.items()})
