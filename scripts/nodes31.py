# SPDX-License-Identifier: GPL-3.0-only
"""Build lunar nodes using geocentric DE440 vectors and the natal frame convention."""
from pathlib import Path
import hashlib
import json
import struct
import erfa
import numpy as np
from jplephem.spk import SPK

path = Path('.cache/de440.bsp')
if hashlib.sha256(path.read_bytes()).hexdigest() != 'a4ce9bf9b3282becc9f4b2ac3cebe03a2ae7599981aabd7265fd8482fff7c4b5':
    raise ValueError('Expected JPL DE440')
kernel = SPK.open(str(path))


def nodes(jd, check=False):
    # DE440 uses TDB. Keep the fractional correction in a separate JD part.
    dt = erfa.dtdb(jd, 0., 0., 0., 0., 0.) / 86400
    moon = kernel[3, 301].compute_and_differentiate(jd, dt)
    earth = kernel[3, 399].compute_and_differentiate(jd, dt)
    r, v = [(m - e).T for m, e in zip(moon, earth)]
    rotation = erfa.rx(erfa.obl80(jd, 0.), erfa.pmat76(jd, 0.))
    def rotate(x):
        return np.einsum('nij,nj->ni', rotation, x)
    if check:
        # Ascending intersection from the in-plane vector with zero z.
        p, q = rotate(r), rotate(v)
        line = p * q[:, 2, None] - q * p[:, 2, None]
        true = np.degrees(np.arctan2(line[:, 1], line[:, 0]))
    else:
        h = rotate(np.cross(r, v))
        true = np.degrees(np.arctan2(h[:, 0], -h[:, 1]))
    t = (jd - 2451545.) / 36525
    mean = 125.04455501 + t * (-1934.1361849 + t * (0.0020762 + t * (1/467410 - t/60616000)))
    nut = np.degrees(erfa.nut06a(jd, 0.)[0])
    return (np.column_stack((true, mean)) + nut[:, None]) % 360


rows = []
for name, start, end in [('past', 2378527.5, 2415020.5), ('future', 2488434.5, 2524228.5)]:
    grid = np.arange(start - 8, end + 8.25, .5)
    with open(f'data/{name}-nodes31.bin', 'wb') as out:
        out.write(struct.pack('<8sdI', b'SZIND31' + name[0].upper().encode(), grid[0], len(grid)))
        for i in range(0, len(grid), 4096):
            lon = nodes(grid[i:i + 4096])
            out.write(np.rint(((lon + 180) % 360 - 180) * 1e7).astype('<i4').tobytes())
    dates = np.arange(start + .173, end, 71.127)
    step = 1 / 1024
    speed = ((nodes(dates + step, True) - nodes(dates - step, True) + 180) % 360 - 180) / (2 * step)
    rows.extend(np.column_stack((dates, nodes(dates, True), speed)).tolist())
kernel.close()
Path('tests/fixtures/nodes31.json').write_text(json.dumps(rows, separators=(',', ':')) + '\n')
print(len(rows), 'off-grid epochs')
