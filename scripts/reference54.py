# SPDX-License-Identifier: GPL-3.0-only
"""Check or rebuild the Phase 54 blind dates and their JPL Horizons reference. Standard library only.

    python3 scripts/reference54.py dates            checks the dates against the seed, offline
    python3 scripts/reference54.py rebuild [DIR]    fetches every table again and compares the fixtures

DIR holds the Horizons tables, .cache/reference54 by default. Tables already there are not fetched
again. Nothing is written to the repository. The queries, rotation, time conversion and ellipse
search are the functions of reference50.py, executed from that file.
"""
from hashlib import sha256
from multiprocessing import Pool, cpu_count
from pathlib import Path
from random import Random
from urllib.request import urlopen
import functools
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT/'scripts/reference50.py'
PROTOCOL = json.loads((ROOT/'benchmarks/protocol54.json').read_text())
# Body numbers of the system barycenters. 14 is the Earth-Moon barycenter here.
BARYCENTERS = {3: 14, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9}


def load(name):
    """A sealed fixture, after checking its hash."""
    entry = PROTOCOL['seal'][name]
    data = (ROOT/entry['path']).read_bytes()
    assert sha256(data).hexdigest() == entry['sha256'], entry['path']+' differs from the seal'
    return json.loads(data)


def reference():
    """The definitions of reference50.py, without its closing top-level run."""
    source = SOURCE.read_bytes()
    assert sha256(source).hexdigest() == PROTOCOL['commitment']['referenceSha256'], 'reference50.py changed'
    head, mark, _ = source.decode().partition('\ncache.mkdir(')
    assert mark
    names = {'__name__': 'reference50'}
    argv, sys.argv = sys.argv, ['reference50.py']
    try:
        exec(compile(head, str(SOURCE), 'exec'), names)
    finally:
        sys.argv = argv
    return names


def dates():
    """Each date must come from the seeded stream, in order, with the committed number of redraws.

    A date was redrawn when it came too close to an earlier fixture date or to a date in unpublished
    working files. The second list is not public, so only the count of redraws can be checked.
    """
    saved, epochs = PROTOCOL['commitment'], PROTOCOL['epochsTDB']
    text = ''.join(f'{t:.9f}\n' for t in epochs)
    assert sha256(text.encode()).hexdigest() == saved['epochsSha256'], 'Dates differ from the commitment'
    count, start, span = saved['count'], saved['startTDB'], saved['endTDB']-saved['startTDB']
    assert len(epochs) == count
    rng, redraws = Random(saved['seed']), 0
    for k, t in enumerate(epochs):
        while round(start+(k+rng.random())*span/count, 9) != t:
            redraws += 1
            assert redraws <= saved['redraws'], 'A date does not come from the seed'
    assert redraws == saved['redraws']
    to_tt = reference()['to_tt']
    assert all(abs(to_tt(t)-row['tt']) < 1e-9 for t, row in zip(epochs, load('fixture')))
    earlier = []
    for name, value in saved['orbitFixtures'].items():
        data = (ROOT/'tests/fixtures'/name).read_bytes()
        assert sha256(data).hexdigest() == value, name+' changed since the commitment'
        earlier += [row['tt'] for row in json.loads(data)]
    nearest = min(abs(t-u) for t in epochs for u in earlier)
    assert nearest > 1-1e-6
    print(count, 'dates follow from seed', saved['seed'], 'with', redraws, 'redraws')
    print('nearest earlier orbit fixture date:', round(nearest, 3), 'days')


@functools.cache
def solver():
    return reference()['bounds']


def solve(pair):
    return solver()(*pair)


def build(names):
    """reference50's own build, with its independent ellipse searches run in parallel."""
    tasks = []

    def record(left, right):
        tasks.append((left, right))
        return [0., 1.]
    names['bounds'] = record
    names['build']()
    with Pool(max(1, min(8, (cpu_count() or 2)//2))) as pool:
        results = iter(pool.map(solve, tasks, chunksize=36))
    names['bounds'] = lambda left, right: next(results)
    return names['build']()


def barycenters(names):
    """DE441 barycenter states, and each center's offset from its barycenter in one solution."""
    states, offsets = {}, {}
    names['suffix'] = '54bary'
    for target, body in BARYCENTERS.items():
        states[body] = names['fetch']('VECTORS', target)
    for target, body in BARYCENTERS.items():
        def relative(url, timeout=60, target=target):
            sun = 'CENTER=%27500%4010%27'
            assert url.count(sun) == 1
            return urlopen(url.replace(sun, f'CENTER=%27500%40{target}%27'), timeout=timeout)
        names.update(suffix='54offset', urlopen=relative)
        offsets[body] = names['fetch']('VECTORS', target*100+99)
    names.update(suffix='54', urlopen=urlopen)

    def turned(tables, i):
        rows = []
        for body, table in tables.items():
            r = [float(x) for x in table[i][2:8]]
            rows.append([body, *names['rotate'](*r[:3]), *names['rotate'](*r[3:])])
        return rows
    return [dict(tt=names['to_tt'](float(r[0])), states=turned(states, i), offsets=turned(offsets, i))
            for i, r in enumerate(states[14])]


def rebuild(folder):
    folder.mkdir(parents=True, exist_ok=True)
    names = reference()
    names.update(epochs=PROTOCOL['epochsTDB'], suffix='54', cache=folder)
    bary, rows = barycenters(names), build(names)
    for name, value in PROTOCOL['seal']['tables'].items():
        if sha256((folder/name).read_bytes()).hexdigest() != value:
            print('Horizons now prints other digits in', name)
    names['compare'](rows, load('fixture'))
    saved = load('barycenters')
    assert len(saved) == len(bary)
    for a, b in zip(bary, saved):
        assert abs(a['tt']-b['tt']) < 1e-9
        for key in ('states', 'offsets'):
            assert [r[0] for r in a[key]] == [r[0] for r in b[key]]
            assert all(abs(x-y) < 1e-13 for r, s in zip(a[key], b[key]) for x, y in zip(r, s))
    for name, value in (('fixture', rows), ('barycenters', bary)):
        data = (json.dumps(value, allow_nan=False, separators=(',', ':'))+'\n').encode()
        same = sha256(data).hexdigest() == PROTOCOL['seal'][name]['sha256']
        print(name, 'rebuilt,', 'identical bytes' if same else 'equal within the tolerances of reference50.py')


if __name__ == '__main__':
    if sys.argv[1:] == ['dates']:
        dates()
    elif sys.argv[1:2] == ['rebuild'] and len(sys.argv) < 4:
        rebuild(Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT/'.cache/reference54')
    else:
        sys.exit(__doc__)
