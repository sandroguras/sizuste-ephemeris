"""Reproduce the independent, test-only TT comparison with NASA and JPL."""
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from skyfield.api import load, load_file

kernel = load_file(sys.argv[1])
ts = load.timescale(builtin=True)
types = dict(N='penumbral', P='partial', T='total', A='annular', H='hybrid')
catalog = {}
for kind, prefix in [('solar', 'SE'), ('lunar', 'LE')]:
    rows = []
    for years in ['1801-1900', '1901-2000', '2001-2100']:
        name = prefix + years + '.html'
        path = Path('.cache') / name
        path.parent.mkdir(exist_ok=True)
        if not path.exists():
            url = f'https://eclipse.gsfc.nasa.gov/{prefix}cat5/{name}'
            path.write_bytes(urlopen(url, timeout=45).read())
        for line in path.read_text(encoding='latin1').splitlines():
            clean = re.sub('<[^>]*>', '', line).strip()
            if not re.match(r'^\d{5}\s+(19|20|21)\d\d\s+\w{3}\s+\d+\s+\d\d:', clean):
                continue
            f = clean.split()
            dt = datetime.strptime(' '.join(f[1:5]), '%Y %b %d %H:%M:%S')
            jd = dt.replace(tzinfo=timezone.utc).timestamp()/86400 + 2440587.5
            rows.append([jd, types[f[8][0]], float(f[10])])

    def distance_squared(days):
        earth = kernel['earth'].at(ts.tt_jd(days))
        sun, moon = [earth.observe(kernel[b]).apparent().xyz.km.T for b in ('sun', 'moon')]
        axis = moon - sun if kind == 'solar' else -sun
        cross = np.cross(moon, axis)
        return (cross*cross).sum(axis=1)/(axis*axis).sum(axis=1)

    # Quadratic vertex in a shrinking window. NASA supplies only the initial seed.
    days = np.array([r[0] for r in rows])
    for seconds in (600, 60, 10, 2):
        step = seconds / 86400
        left, mid, right = [distance_squared(days+h) for h in (-step, 0, step)]
        assert np.all(left+right > 2*mid)
        offset = step * (left-right)/(2*(left+right-2*mid))
        assert np.all(abs(offset) < step)
        days += offset
    for row, day in zip(rows, days):
        row.append(round(float(day), 10))
    print(kind, len(rows), rows[:1], rows[-1:])
    catalog[kind] = rows

Path('tests/fixtures/eclipses.json').write_text(json.dumps(catalog, separators=(',', ':'))+'\n')
