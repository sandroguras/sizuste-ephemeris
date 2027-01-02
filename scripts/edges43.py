# SPDX-License-Identifier: GPL-3.0-only
"""Get geometric heliocentric ICRF states near both TT limits from JPL Horizons."""
import json
import math
from pathlib import Path
import time
import sys
import urllib.parse
import urllib.request

from skyfield.api import load

ts = load.timescale(builtin=True)
eps = math.radians(84381.448/3600)
c, s = math.cos(eps), math.sin(eps)
targets = [199, 299, 399, 499, 599, 699, 799, 899, 999]
offsets = [1/86400, .017, .231, .75, 1.125, 3.625, 7.125, 15.375, 30.125, 60.75, 120.625, 364.875]
dates = sorted([2415020.5+x for x in offsets]+[2488434.5-x for x in offsets])
holdout = '--holdout' in sys.argv
if holdout:
    # Disjoint from the original and boundary fixtures. Generated after freezing the fit.
    dates = [2415020.5 + (k + .412735) * 73414 / 32 for k in range(32)]
prefix = 'holdout43' if holdout else 'edge43'
epochs = [float(ts.tt_jd(t).tdb) for t in dates]
rows = [dict(tt=t, states=[]) for t in dates]


def rotate(x, y, z):
    return [x, c*y+s*z, c*z-s*y]


for target, body in zip(targets, [2, 3, 14, 4, 5, 6, 7, 8, 9]):
    path = Path(f'.cache/lab/{prefix}-{target}.txt')
    if not path.exists():
        params = dict(format='json', COMMAND=f"'{target}'", CENTER="'500@10'",
                      EPHEM_TYPE='VECTORS', VEC_TABLE='2', VEC_CORR='NONE',
                      REF_PLANE='FRAME', OUT_UNITS='AU-D', VEC_LABELS='NO',
                      OBJ_DATA='NO', CSV_FORMAT='YES', TLIST='\n'.join(f"'{t:.9f}'" for t in epochs))
        url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(params)
        with urllib.request.urlopen(url, timeout=60) as response:
            data = json.load(response)
        result = data.get('result', '')
        assert '$$SOE' in result, data.get('error', result[:300])
        path.write_text(result.split('$$SOE')[1].split('$$EOE')[0].strip())
        time.sleep(.4)
    lines = path.read_text().splitlines()
    assert len(lines) == len(rows)
    for line, epoch, row in zip(lines, epochs, rows):
        fields = line.split(',')
        assert abs(float(fields[0])-epoch) < 2e-9
        v = list(map(float, fields[2:8]))
        row['states'].append([body, *rotate(*v[:3]), *rotate(*v[3:])])
    print(target, flush=True)
Path('tests/fixtures/holdout43.json' if holdout else 'tests/fixtures/edges43.json').write_text(json.dumps(rows, allow_nan=False, separators=(',', ':'))+'\n')
