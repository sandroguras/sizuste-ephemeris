"""Compare heliocentric states in a moving frame against Horizons ICRF vectors."""
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
import ssl
import certifi
import erfa
import numpy as np
from skyfield.api import load

cache = Path('.cache/lab')
ts = load.timescale(builtin=True)


def rotation(tt):
    _, deps = erfa.nut80(tt, 0.)
    return erfa.rx(erfa.obl80(tt, 0.) + deps, erfa.pnm80(tt, 0.))


output = []
for body, target in zip([14, *range(2, 10)], [399, 199, 299, 499, 599, 699, 799, 899, 999]):
    path = cache / f'orbit-{target}.txt'
    if not path.exists():
        query = urlencode(dict(format='json', COMMAND=f"'{target}'", CENTER="'500@10'",
                               OBJ_DATA='NO', EPHEM_TYPE='VECTORS', VEC_TABLE='2',
                               VEC_CORR='NONE', REF_PLANE='FRAME', OUT_UNITS='AU-D',
                               CSV_FORMAT='YES', VEC_LABELS='NO', START_TIME="'1900-06-15'",
                               STOP_TIME="'2100-12-31'", STEP_SIZE="'347 d'"))
        with urlopen('https://ssd.jpl.nasa.gov/api/horizons.api?' + query, timeout=40,
                     context=ssl.create_default_context(cafile=certifi.where())) as response:
            text = json.load(response)['result']
        path.write_text(text.split('$$SOE')[1].split('$$EOE')[0].strip())
    data = np.loadtxt(path, delimiter=',', usecols=[0, 2, 3, 4, 5, 6, 7])
    t = ts.tdb_jd(data[:, 0]).tt
    matrix = rotation(t)
    # Rotate dX/dt and add dR/dt times X in the moving coordinate system.
    h = .001
    derivative = (rotation(t + h) - rotation(t - h)) / (2 * h)
    x = np.einsum('nij,nj->ni', matrix, data[:, 1:4])
    v = np.einsum('nij,nj->ni', matrix, data[:, 4:7]) + np.einsum('nij,nj->ni', derivative, data[:, 1:4])
    for jd, pos, vel in zip(t, x, v):
        output.append([body, jd, pos.tolist(), vel.tolist()])
(cache / 'orbit-reference.json').write_text(json.dumps(output))
print(len(output))
