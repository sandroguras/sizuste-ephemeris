# SPDX-License-Identifier: GPL-3.0-only
"""Build the Phase 50 Horizons reference with the Python standard library only.

Same queries, rotation, TDB to TT conversion and two-ellipse search as
reference44.py and reference42.py. Use --phase49 to fetch the Phase 49 dates
again and compare the result with the committed fixture without writing it.
"""
from math import cos, sin, sqrt, radians, pi
from pathlib import Path
from random import Random
from urllib.parse import urlencode
from urllib.request import urlopen
import json
import sys
import time

check = '--phase49' in sys.argv
suffix, seed = ('49r', 490096) if check else ('50', 500096)
# One draw per equal time stratum. The seed was fixed before measuring any error.
rng = Random(seed)
epochs = [2415020.5 + (k + rng.random())*73414/96 for k in range(96)]
bodies = [2, 3, 14, 4, 5, 6, 7, 8, 9]
eps = radians(84381.448/3600)
steps = [(cos(k*pi/24), sin(k*pi/24)) for k in range(48)]
cache = Path('.cache/lab')


def fetch(mode, target):
    path = cache/f'{mode}{suffix}-{target}.txt'
    if not path.exists():
        chunks = []
        for start in range(0, len(epochs), 40):
            params = dict(format='json', COMMAND=f"'{target}'", CENTER="'500@10'",
                          EPHEM_TYPE=mode, VEC_TABLE='2', VEC_CORR='NONE',
                          REF_PLANE='FRAME' if mode == 'VECTORS' else 'ECLIPTIC',
                          OUT_UNITS='AU-D', VEC_LABELS='NO', OBJ_DATA='NO', CSV_FORMAT='YES',
                          TLIST='\n'.join(f"'{t:.9f}'" for t in epochs[start:start+40]))
            url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urlencode(params)
            with urlopen(url, timeout=60) as response:
                data = json.load(response)
            result = data.get('result', '')
            assert '$$SOE' in result, data.get('error', result[:300])
            chunks.append(result.split('$$SOE')[1].split('$$EOE')[0].strip())
            time.sleep(.4)
        path.write_text('\n'.join(chunks))
    rows = [line.split(',') for line in path.read_text().splitlines()]
    assert len(rows) == len(epochs)
    assert all(abs(float(r[0])-t) < 2e-9 for r, t in zip(rows, epochs))
    print(mode, target, flush=True)
    return rows


def rotate(x, y, z):
    return [x, y*cos(eps)+z*sin(eps), z*cos(eps)-y*sin(eps)]


def to_tt(tdb):
    # USNO Circular 179 eq. 2.6, as in Skyfield's tdb_jd.
    t = (tdb-2451545)/36525
    return tdb - (0.001657*sin(628.3076*t+6.2401) + 0.000022*sin(575.3385*t+4.2970)
                  + 0.000014*sin(1256.6152*t+6.1969) + 0.000005*sin(606.9777*t+4.0212)
                  + 0.000005*sin(52.9691*t+0.4444) + 0.000002*sin(21.3299*t+5.5431)
                  + 0.000010*t*sin(628.3076*t+4.2490))/86400


def ellipse(e, inc, node, arg, a):
    i, n, w = radians(inc), radians(node), radians(arg)
    x = [cos(n), sin(n), 0.]
    y = [-sin(n)*cos(i), cos(n)*cos(i), sin(i)]
    p = [a*(u*cos(w)+v*sin(w)) for u, v in zip(x, y)]
    q = [a*sqrt(1-e*e)*(v*cos(w)-u*sin(w)) for u, v in zip(x, y)]
    return p, q, [-e*u for u in p]


def point(orbit, c, s):
    p, q, o = orbit
    return (p[0]*c+q[0]*s+o[0], p[1]*c+q[1]*s+o[1], p[2]*c+q[2]*s+o[2])


def simplex(f, x0):
    """Nelder-Mead in two angles with SciPy's default coefficients and start."""
    points = [list(x0)]
    for k in range(2):
        p = list(x0)
        p[k] = p[k]*1.05 if p[k] else 0.00025
        points.append(p)
    sim = sorted(((f(p), p) for p in points), key=lambda r: r[0])
    # reference42.py stops at 700. One Neptune-Jupiter search here crawls along a
    # flat valley for longer. Searches that end sooner are unaffected.
    for _ in range(20000):
        if (max(abs(p[k]-sim[0][1][k]) for _, p in sim[1:] for k in range(2)) <= 1e-8
                and max(abs(v-sim[0][0]) for v, _ in sim[1:]) <= 1e-11):
            return sim[0][0]
        mid = [(sim[0][1][k]+sim[1][1][k])/2 for k in range(2)]
        worst = sim[2]

        def trial(scale):
            p = [mid[k]+scale*(mid[k]-worst[1][k]) for k in range(2)]
            return f(p), p
        r = trial(1)
        if r[0] < sim[0][0]:
            e = trial(2)
            new = e if e[0] < r[0] else r
        elif r[0] < sim[1][0]:
            new = r
        else:
            c = trial(.5 if r[0] < worst[0] else -.5)
            new = c if c[0] <= min(r[0], worst[0]) else None
        if new:
            sim[2] = new
        else:
            best = sim[0][1]
            for j in (1, 2):
                p = [best[k]+.5*(sim[j][1][k]-best[k]) for k in range(2)]
                sim[j] = (f(p), p)
        sim.sort(key=lambda r: r[0])
    raise AssertionError('No convergence')


def bounds(left, right):
    a = [point(left, *u) for u in steps]
    b = [point(right, *u) for u in steps]
    d2 = [[(p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2 for q in b] for p in a]
    out = []
    for sign in (1, -1):
        def objective(u):
            p = point(left, cos(u[0]), sin(u[0]))
            q = point(right, cos(u[1]), sin(u[1]))
            return sign*((p[0]-q[0])**2+(p[1]-q[1])**2+(p[2]-q[2])**2)
        # Refine every discrete local optimum. Angles are periodic and unbounded.
        found = []
        for i in range(48):
            for j in range(48):
                v = sign*d2[i][j]
                if (v <= sign*d2[i-1][j] and v <= sign*d2[(i+1) % 48][j]
                        and v <= sign*d2[i][j-1] and v <= sign*d2[i][(j+1) % 48]):
                    found.append(simplex(objective, (i*pi/24, j*pi/24)))
        out.append(sqrt(sign*min(found)))
    return out


def build():
    vectors, elements = [], []
    for target in range(199, 1000, 100):
        v, el = fetch('VECTORS', target), fetch('ELEMENTS', target)
        assert [float(r[0]) for r in v] == [float(r[0]) for r in el]
        vectors.append([[float(r[k]) for k in range(2, 8)] for r in v])
        # e, inclination, node, perihelion, a, then q and Q.
        elements.append([[float(r[k]) for k in (2, 4, 5, 6, 11, 3, 12)] for r in el])
        dates = [float(r[0]) for r in v]
    rows = []
    for i, tdb in enumerate(dates):
        states = [[body, *rotate(*v[i][:3]), *rotate(*v[i][3:]), *el[i][5:]]
                  for body, v, el in zip(bodies, vectors, elements)]
        orbits = [ellipse(*el[i][:5]) for el in elements]
        pairs = [[bodies[j], bodies[k], *bounds(orbits[j], orbits[k])]
                 for j in range(9) for k in range(j)]
        rows.append(dict(tt=to_tt(tdb), states=states, pairs=pairs))
    return rows


def compare(rows, saved):
    """Largest absolute differences from a committed fixture, in days and AU."""
    assert len(rows) == len(saved)
    worst = dict(tt=0., states=0., pairs=0.)
    for a, b in zip(rows, saved):
        worst['tt'] = max(worst['tt'], abs(a['tt']-b['tt']))
        for key, ids in (('states', 1), ('pairs', 2)):
            assert [r[:ids] for r in a[key]] == [r[:ids] for r in b[key]]
            worst[key] = max([worst[key]]+[abs(x-y) for r, s in zip(a[key], b[key]) for x, y in zip(r, s)])
    print('largest differences', worst)
    # 1e-11 AU is 1.5 m, far below the kilometre-scale distance errors under test.
    assert worst['tt'] < 1e-9 and worst['states'] < 1e-13 and worst['pairs'] < 1e-11


cache.mkdir(parents=True, exist_ok=True)
result = build()
print(len(result), len(result)*36)
if check:
    compare(result, json.loads(Path('tests/fixtures/orbits49.json').read_text()))
else:
    Path('tests/fixtures/orbits50.json').write_text(json.dumps(result, allow_nan=False, separators=(',', ':'))+'\n')
