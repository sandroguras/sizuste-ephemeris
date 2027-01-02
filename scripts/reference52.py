# SPDX-License-Identifier: GPL-3.0-only
"""Write ERFA, USNO and IERS reference values for Phase 52.

python -I scripts/reference52.py tests/fixtures/erfa52.json

Needs pyerfa 2.0.1.5, numpy 2.6.0 and skyfield 1.55. No network access.

calendar: Julian date at 0h, year, month, day in the proleptic Gregorian calendar (eraJd2cal, eraCal2jd)
tdb: TT Julian date, TDB - TT in seconds at the geocenter (eraDtdb, full series)
rotation: UT1 Julian date, Delta T, shift, and the change of apparent sidereal time in degrees
    when UT1 moves by the shift at fixed TT (eraGst06a)
usno: TT Julian date, Delta T observed, from the USNO historic table bundled with Skyfield
iers: TT Julian date, TT - UT1 from the IERS and USNO table bundled with Skyfield. The rows from
    2004 on are also the observed values in engine/delta-t.mts.
"""
import json
import sys
from random import Random

import erfa
import numpy as np
import skyfield
from skyfield.api import load
from skyfield.functions import load_bundled_npy

random = Random(520096)

calendar = []
# The first supported year of eraCal2jd is -4799.
fixed = [-31738.5, -0.5, 0.5, 1721059.5, 1721119.5, 2299159.5, 2299160.5, 2415020.5, 2451604.5]
for jd in fixed + [random.randrange(-31000, 3000000) + 0.5 for _ in range(391)]:
    year, month, day, _ = erfa.jd2cal(jd, 0.0)
    assert sum(erfa.cal2jd(year, month, day)) == jd
    calendar.append([jd, int(year), int(month), int(day)])

tdb = []
for first, last, count in [(990575.0, 2305447.5, 150), (2305447.5, 2524593.5, 250)]:
    for i in range(count):
        jd = first + (i + random.random()) * (last - first) / count
        tdb.append([jd, float(erfa.dtdb(jd, 0.0, 0.0, 0.0, 0.0, 0.0))])

rotation = []
for jd, dt, shift in [
    (991000.3, 46600.0, 3728.0), (1355818.1, 25400.0, 636.0), (1538433.7, 16900.0, 431.0),
    (1721060.2, 10440.0, 265.0), (1903682.9, 5590.0, 160.0), (2086308.4, 1650.0, 200.0),
    (2268930.6, 290.0, 120.0), (2341972.5, 14.0, 11.0), (2378497.25, 18.0, 6.0), (2415020.75, -2.0, 2.5),
]:
    tt = dt / 86400
    a = erfa.gst06a(jd, 0.0, jd, tt)
    b = erfa.gst06a(jd, shift / 86400, jd, tt)
    rotation.append([jd, dt, shift, float(np.degrees((b - a + np.pi) % (2 * np.pi) - np.pi))])

historic = load_bundled_npy('historic_deltat.npy')
usno = [[float(t), float(v)] for t, v in historic.T[::8]]
table_tt, table_dt = load.timescale(builtin=True).delta_t_table
last = np.searchsorted(table_tt, 2458484.5)
iers = [[float(table_tt[i]), float(table_dt[i])] for i in range(0, last, 180)]

result = dict(
    versions=dict(erfa=erfa.version.erfa_version, pyerfa=erfa.__version__, numpy=np.__version__, skyfield=skyfield.__version__),
    calendar=calendar, tdb=tdb, rotation=rotation, usno=usno, iers=iers,
)
with open(sys.argv[1], 'w') as f:
    f.write('{\n')
    f.write(',\n'.join(f'"{k}": {json.dumps(v)}' for k, v in result.items()))
    f.write('\n}\n')
print({k: len(v) for k, v in result.items()})
