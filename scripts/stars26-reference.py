"""Independent astrometry checks for the additional HYG v4.1 stars. See data/STARS.md."""
import csv
import hashlib
import json
import math
from pathlib import Path

import erfa
import numpy as np

source = Path('.cache/hyg26.csv')
assert hashlib.sha256(source.read_bytes()).hexdigest() == 'd9f69fd86bbf90a4e4d52b4c5c53eacfa6dfc0bfdef85bfd94f095e0bebe4ebd'
with source.open(encoding='utf8') as f:
    rows = [r for r in csv.DictReader(f)
            if not r['proper'] and r['mag'] and 3.5 < float(r['mag']) <= 5]
# Stress the largest motions and sample the remaining RA range.
rows.sort(key=lambda r: -math.hypot(float(r['pmra'] or 0), float(r['pmdec'] or 0)))
remaining = sorted(rows[16:], key=lambda r: float(r['rarad']))
selected = rows[:16] + [remaining[i * len(remaining) // 16] for i in range(16)]
times = 2451545.375 + np.array([-99, -74, -49, -24, 0, 24, 49, 74, 99]) * 365.25
output = []
for row in selected:
    ra, dec, dist = map(float, (row['rarad'], row['decrad'], row['dist']))
    parallax = 1 / dist if 0 < dist < 100000 else 0
    def position(moving):
        factor = math.radians(1 / 3600000) if moving else 0
        a, b, eo = erfa.atci13(ra, dec, float(row['pmra'] or 0) * factor / math.cos(dec),
                               float(row['pmdec'] or 0) * factor, parallax,
                               float(row['rv'] or 0) if moving else 0, times, 0.)
        return np.degrees(a - eo) % 360, np.degrees(b)
    for values in zip(times, *position(True), *position(False)):
        output.append(['HYG' + row['id'], *values])
assert len(output) == 288
Path('tests/fixtures/stars26.json').write_text(json.dumps(output, separators=(',', ':'), allow_nan=False) + '\n')
print(len(rows),len(output))
