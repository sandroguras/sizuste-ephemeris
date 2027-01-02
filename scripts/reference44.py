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
if '--phase47' in sys.argv:
    suffix = '47'
    epochs = [2415020.5 + (k + .17463)*73414/40 for k in range(40)]
if '--phase47-validation' in sys.argv:
    suffix = '47b'
    epochs = [2415020.5 + (k + .50213)*73414/24 for k in range(24)]
if '--phase47-edges' in sys.argv:
    suffix = '47edges'
    # Six four-day boundaries spanning 1900–2100, sampled on both sides.
    epochs = [2451546.5 + 4*k + offset/1440
              for k in (-9125, -6031, -3079, 0, 4127, 9119)
              for offset in (-43, -1, 1, 43)]
if '--phase48' in sys.argv:
    suffix = '48'
    epochs = [2415020.5 + (k + .72963)*73414/40 for k in range(40)]
if '--phase48-validation' in sys.argv:
    suffix = '48b'
    epochs = [2415020.5 + (k + .31281)*73414/24 for k in range(24)]
if '--phase48-edges' in sys.argv:
    suffix = '48edges'
    epochs = [2451546.5 + 2*k + offset/1440
              for k in (-18203, -12176, -5851, 346, 9031, 18108)
              for offset in (-29, -2, 2, 29)]
if '--phase48-extra' in sys.argv:
    # Stratified dates for follow-up checks on the initial candidate.
    from random import Random
    rng = Random(480032)
    suffix = '48extra'
    epochs = [2415020.5 + (k + rng.random())*73414/32 for k in range(32)]
if '--phase49' in sys.argv:
    # Preselected without reference to errors. One draw per equal time stratum.
    from random import Random
    rng = Random(490096)
    suffix = '49'
    epochs = [2415020.5 + (k + rng.random())*73414/96 for k in range(96)]
for target in range(199, 1000, 100):
    for mode in ('VECTORS', 'ELEMENTS'):
        path = Path(f'.cache/lab/{mode}{suffix}-{target}.txt')
        if not path.exists():
            chunks = []
            for start in range(0, len(epochs), 40):
                batch = epochs[start:start+40]
                params = dict(format='json', COMMAND=f"'{target}'", CENTER="'500@10'",
                              EPHEM_TYPE=mode, VEC_TABLE='2', VEC_CORR='NONE',
                              REF_PLANE='FRAME' if mode == 'VECTORS' else 'ECLIPTIC',
                              OUT_UNITS='AU-D', VEC_LABELS='NO', OBJ_DATA='NO', CSV_FORMAT='YES',
                              TLIST='\n'.join(f"'{t:.9f}'" for t in batch))
                url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urlencode(params)
                with urlopen(url, timeout=60) as response:
                    data = json.load(response)
                result = data.get('result', '')
                assert '$$SOE' in result, data.get('error', result[:300])
                chunks.append(result.split('$$SOE')[1].split('$$EOE')[0].strip())
                time.sleep(.4)
            path.write_text('\n'.join(chunks))
        lines = path.read_text().splitlines()
        assert len(lines) == len(epochs)
        assert all(abs(float(row.split(',')[0])-t) < 2e-9 for row, t in zip(lines, epochs))
        print(mode, target, flush=True)

build('VECTORS'+suffix, 'ELEMENTS'+suffix, f'tests/fixtures/orbits{suffix}.json')
