"""Compute matching local apparent sidereal angles and true obliquity for the Phase 17 grid."""
import json
import math
from pathlib import Path
import erfa

fixtures = Path('tests/fixtures')
grid = json.loads((fixtures / 'house-geometry.json').read_text())
angles = {}
for jd, lat, lon, tt, _, _ in grid:
    theta = (math.degrees(erfa.gst06a(jd, 0., tt, 0.)) + lon) % 360
    eps = math.degrees(erfa.obl06(tt, 0.) + erfa.nut06a(tt, 0.)[1])
    angles[str(jd)] = [theta, eps]
(fixtures / 'armc27.json').write_text(json.dumps(angles, indent=2) + '\n')
