# SPDX-License-Identifier: GPL-3.0-only
"""Generate data/rotation30.bin and tests/fixtures/rotation30.json with pyerfa.

Run from the repository root: python3 scripts/rotation30.py

Table: "SZROTA30", float64 first JD TT, uint32 count, then daily int32 pairs:
nutation in obliquity and equation of the equinoxes, in 0.1 microarcsecond.
Fixture rows: [jdUT1, deltaT, lat, lon, GAST, true obliquity,
[asc, mc, c11, c12, c2, c3], shift, shifted GAST].
Angles are in degrees. The cusps are Placidus, solved without the engine.
The shifted GAST is for UT1 later by shift seconds at the same TT.
"""
import json
import struct
from pathlib import Path

import erfa
import numpy as np

from orientation29 import angles

START, END = 2488434.5, 2524228.5
PAD = 8


def write_table():
    days = np.arange(START - PAD, END + PAD + 1)
    parts = []
    for t in np.array_split(days, 20):
        _, de = erfa.nut06a(t, 0.0)
        parts.append(np.column_stack([de, erfa.ee06a(t, 0.0)]))
    values = np.rint(np.degrees(np.concatenate(parts)) * 3.6e10)
    assert np.isfinite(values).all() and np.abs(values).max() < 2**31
    data = b'SZROTA30' + struct.pack('<dI', days[0], len(days)) + values.astype('<i4').tobytes()
    Path('data/rotation30.bin').write_bytes(data)
    print('rotation30.bin', len(days), 'rows', len(data), 'bytes')


def write_fixture():
    rng = np.random.default_rng(30)
    lats = [-60.0, -33.86, 12.5, 40.4, 51.48, 64.0]
    # Arbitrary inputs that separate UT1 from TT. They are not Delta T predictions.
    deltas = [-100.0, 0.0, 250.0, 3600.0, -3600.0]
    shifts = [1.0, -1.0, 30.0, -30.0, 120.0, -120.0, 300.0]
    dates = [START + 0.05, END - 0.05, *rng.uniform(START + 1, END - 1, 238)]
    rows = []
    for i, jd in enumerate(dates):
        jd = float(jd)
        delta = deltas[i % len(deltas)]
        lat = lats[i % len(lats)]
        lon = float(np.round(rng.uniform(-180, 180), 4))
        tt = jd + delta / 86400
        shift = shifts[i % len(shifts)]
        moved = jd + shift / 86400
        assert START <= tt < END and START <= moved < END
        gast = float(erfa.gst06a(jd, 0.0, tt, 0.0))
        later = float(erfa.gst06a(moved, 0.0, tt, 0.0))
        eps = float(erfa.obl06(tt, 0.0) + erfa.nut06a(tt, 0.0)[1])
        cusps = angles(gast + np.radians(lon), eps, np.radians(lat))
        rows.append([
            jd, delta, lat, lon, float(np.degrees(gast) % 360), float(np.degrees(eps)),
            cusps, shift, float(np.degrees(later) % 360),
        ])
    path = Path('tests/fixtures/rotation30.json')
    path.write_text('[\n' + ',\n'.join(json.dumps(row) for row in rows) + '\n]\n')
    print('rotation30.json', len(rows), 'rows')


if __name__ == '__main__':
    write_table()
    write_fixture()
