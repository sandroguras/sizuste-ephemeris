# SPDX-License-Identifier: GPL-3.0-only
"""Generate data/orientation29.bin and tests/fixtures/houses29.json with pyerfa.

Run from the repository root: python3 scripts/orientation29.py

Table: "SZORNT29", float64 first JD TT, uint32 count, then daily int32 pairs:
nutation in obliquity and equation of the equinoxes, in 0.1 microarcsecond.
Fixture rows: [jdUT1, deltaT, lat, lon, GAST, true obliquity, [asc, mc, c11, c12, c2, c3]].
Angles are in degrees. The cusps are Placidus, solved here without the engine.
"""
import json
import struct
from pathlib import Path

import erfa
import numpy as np

START, END = 2378527.5, 2415020.5
PAD = 8


def write_table():
    days = np.arange(START - PAD, END + PAD + 1)
    parts = []
    for t in np.array_split(days, 20):
        _, de = erfa.nut06a(t, 0.0)
        parts.append(np.column_stack([de, erfa.ee06a(t, 0.0)]))
    values = np.rint(np.degrees(np.concatenate(parts)) * 3.6e10)
    assert np.isfinite(values).all() and np.abs(values).max() < 2**31
    data = b'SZORNT29' + struct.pack('<dI', days[0], len(days)) + values.astype('<i4').tobytes()
    Path('data/orientation29.bin').write_bytes(data)
    print('orientation29.bin', len(days), 'rows', len(data), 'bytes')


def bisect(f, a, b):
    assert f(a) <= 0 <= f(b)
    for _ in range(100):
        mid = (a + b) / 2
        if f(mid) < 0:
            a = mid
        else:
            b = mid
    return (a + b) / 2


def angles(theta, eps, lat):
    """Ascendant, MC and Placidus cusps 11, 12, 2, 3. All angles in radians."""
    ce, se = np.cos(eps), np.sin(eps)

    def longitude(ra):
        return np.arctan2(np.sin(ra), ce * np.cos(ra))

    def semi_arc(ra):
        return np.arccos(-np.tan(lat) * np.tan(eps) * np.sin(ra))

    # Ascendant: the eastern intersection of the horizon and ecliptic planes.
    zenith = np.array([np.cos(lat) * np.cos(theta), np.cos(lat) * np.sin(theta), np.sin(lat)])
    rising = np.cross([0.0, -se, ce], zenith)
    if rising @ [-np.sin(theta), np.cos(theta), 0.0] < 0:
        rising = -rising
    asc = np.arctan2(rising @ [0.0, ce, se], rising[0])

    result = [asc, longitude(theta)]
    for part in (1 / 3, 2 / 3):  # cusps 11, 12: part of the diurnal semi-arc east of the MC
        x = bisect(lambda x: x - part * semi_arc(theta + x), 0.0, np.pi * part)
        result.append(longitude(theta + x))
    for part in (2 / 3, 1 / 3):  # cusps 2, 3: part of the nocturnal semi-arc before the IC
        x = bisect(lambda x: x - part * (np.pi - semi_arc(theta + np.pi - x)), 0.0, np.pi * part)
        result.append(longitude(theta + np.pi - x))
    return [float(np.degrees(a) % 360) for a in result]


def write_fixture():
    rng = np.random.default_rng(29)
    lats = [-60.0, -33.86, 12.5, 40.4, 51.48, 64.0]
    # Delta T was within about 20 s in this period. One hour exposes a mix-up of UT1 and TT.
    deltas = [-7.5, 0.0, 13.7, 3600.0, -3600.0]
    dates = [START + 0.05, END - 0.05, *rng.uniform(START + 1, END - 1, 238)]
    rows = []
    for i, jd in enumerate(dates):
        jd = float(jd)
        delta = deltas[i % len(deltas)]
        lat = lats[i % len(lats)]
        lon = float(np.round(rng.uniform(-180, 180), 4))
        tt = jd + delta / 86400
        assert START <= tt < END
        gast = float(erfa.gst06a(jd, 0.0, tt, 0.0))
        eps = float(erfa.obl06(tt, 0.0) + erfa.nut06a(tt, 0.0)[1])
        cusps = angles(gast + np.radians(lon), eps, np.radians(lat))
        rows.append([jd, delta, lat, lon, float(np.degrees(gast) % 360), float(np.degrees(eps)), cusps])
    path = Path('tests/fixtures/houses29.json')
    path.write_text('[\n' + ',\n'.join(json.dumps(row) for row in rows) + '\n]\n')
    print('houses29.json', len(rows), 'rows')


if __name__ == '__main__':
    write_table()
    write_fixture()
