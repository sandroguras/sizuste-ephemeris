# SPDX-License-Identifier: GPL-3.0-only
"""Sample 48 disjoint epochs in TDB and optimize independent Horizons ellipses."""
from pathlib import Path
import json
import time
import sys
from urllib.parse import urlencode
from urllib.request import urlopen
from reference42 import build

validation = '--validation' in sys.argv
suffix = '44b' if validation else '44'
epochs = [2415020.5 + (k + .24951)*73414/24 for k in range(24)] if validation else [2415020.5 + (k + .61731)*73414/48 for k in range(48)]
if '--phase45' in sys.argv:
    suffix = '45'
    epochs = [2415020.5 + (k + .83142)*73414/40 for k in range(40)]
if "--phase45-validation" in sys.argv:
    suffix = "45b"
    epochs = [2415020.5 + (k + .68729)*73414/24 for k in range(24)]
if '--phase46' in sys.argv:
    suffix = '46'
    epochs = [2415020.5 + (k + .34717)*73414/40 for k in range(40)]
if '--phase46-validation' in sys.argv:
    suffix = '46b'
    epochs = [2415020.5 + (k + .93614)*73414/24 for k in range(24)]
for target in range(199, 1000, 100):
    for mode in ('VECTORS', 'ELEMENTS'):
        path = Path(f'.cache/lab/{mode}{suffix}-{target}.txt')
        if not path.exists():
            params = dict(format='json', COMMAND=f"'{target}'", CENTER="'500@10'",
                          EPHEM_TYPE=mode, VEC_TABLE='2', VEC_CORR='NONE',
                          REF_PLANE='FRAME' if mode == 'VECTORS' else 'ECLIPTIC',
                          OUT_UNITS='AU-D', VEC_LABELS='NO', OBJ_DATA='NO', CSV_FORMAT='YES',
                          TLIST='\n'.join(f"'{t:.9f}'" for t in epochs))
            url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urlencode(params)
            with urlopen(url, timeout=60) as response:
                data = json.load(response)
            result = data.get('result', '')
            assert '$$SOE' in result, data.get('error', result[:300])
            path.write_text(result.split('$$SOE')[1].split('$$EOE')[0].strip())
            time.sleep(.4)
        lines = path.read_text().splitlines()
        assert len(lines) == len(epochs)
        assert all(abs(float(row.split(',')[0])-t) < 2e-9 for row, t in zip(lines, epochs))
        print(mode, target, flush=True)

build('VECTORS'+suffix, 'ELEMENTS'+suffix, f'tests/fixtures/orbits{suffix}.json')
