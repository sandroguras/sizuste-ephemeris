# SPDX-License-Identifier: GPL-3.0-only
"""Build the optional tables for 1600-01-01 to 1800-02-01 TT. engine/early53.mts reads the files.

Inputs: .cache/de440.bsp and the kernel excerpts from fetch53.py. No Horizons data and no Swiss data.
Usage: python build53.py [output directory, default .cache/history53/data]
"""
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from pathlib import Path
import struct
import sys

import erfa
import numpy as np

from model53 import CACHE, apparent, nodes, wrap

START, END = 2305447.5, 2378527.5  # 1600-01-01 inclusive, 1800-02-01 exclusive
POINTS = 14
# Days between samples. Io moves Jupiter with a period of 1.77 days, so Jupiter needs half-day steps.
STEPS = {0: 2., 1: 1., 2: 1., 3: 1., 4: 1., 5: .5, 6: 1., 7: 1., 8: 1., 9: 1.}
MEAN_NODE, TRUE_NODE = 10, 11


def encode(degrees):
    value = np.rint(wrap(degrees) * 1e7).astype(np.int64)
    if not (np.abs(value) <= 1800000000).all():
        raise ValueError('Longitude out of range')
    value[value == 1800000000] = -1800000000
    return value.astype('<i4')


def grid(step):
    """Midnight-aligned samples with enough padding to centre every 14-point stencil."""
    pad = POINTS // 2 * step
    return np.arange(START - pad, END + pad + step / 2, step)


def track(body):
    jd = grid(STEPS[body])
    lon = np.concatenate([apparent(body, t, 'linear')[0] for t in np.array_split(jd, 12)])
    return body, jd[0], STEPS[body], encode(lon)


def windows(body):
    """Quarter-day samples around every conjunction in longitude with the Sun."""
    days = np.arange(START - 6, END + 7)
    d = np.concatenate([wrap(apparent(body, t)[0] - apparent(0, t)[0]) for t in np.array_split(days, 12)])
    cross = np.flatnonzero(((d[1:] < 0) != (d[:-1] < 0)) & (np.abs(np.diff(d)) < 180))
    centres = days[cross] + .5
    centres = centres[(centres > START - 5) & (centres < END + 5)]
    jd = centres[:, None] + np.arange(-24, 25) / 4
    lon = encode(apparent(body, jd.ravel(), 'linear')[0]).reshape(jd.shape)
    return b''.join(struct.pack('<Id', body, c) + row.tobytes() for c, row in zip(centres, lon))


def tracks_file(tracks):
    """SZLONG53: signature, count, zero, one 24-byte directory entry per track, then the samples."""
    data = b'SZLONG53' + struct.pack('<II', len(tracks), 0)
    data += b''.join(struct.pack('<IIdd', i, len(v), first, step) for i, first, step, v in tracks)
    return data + b''.join(v.tobytes() for *_, v in tracks)


def nodes_file():
    jd = grid(1.)
    lon = np.concatenate([nodes(t) for t in np.array_split(jd, 20)])
    return tracks_file([(MEAN_NODE, jd[0], 1., encode(lon[:, 1])), (TRUE_NODE, jd[0], 1., encode(lon[:, 0]))])


def rotation_file():
    """The layout and ERFA terms of scripts/orientation29.py."""
    jd = np.arange(START - 8, END + 9)
    parts = [np.column_stack([erfa.nut06a(t, 0.)[1], erfa.ee06a(t, 0.)]) for t in np.array_split(jd, 20)]
    values = np.rint(np.degrees(np.concatenate(parts)) * 3.6e10)
    if not np.abs(values).max() < 2**31:
        raise ValueError('Orientation out of range')
    return b'SZROTA53' + struct.pack('<dI', jd[0], len(jd)) + values.astype('<i4').tobytes()


if __name__ == '__main__':
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else CACHE / 'data'
    out.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        tracks = pool.map(track, range(10))
        sun = pool.map(windows, range(2, 10))
        node, rotation = pool.submit(nodes_file), pool.submit(rotation_file)
        files = {'early-longitude53.bin': tracks_file(list(tracks)), 'early-windows53.bin': b'SZWIND30' + b''.join(sun),
                 'early-nodes53.bin': node.result(), 'early-rotation53.bin': rotation.result()}
    sums = ''
    for name, data in files.items():
        (out / name).write_bytes(data)
        sums += f'{sha256(data).hexdigest()}  data/{name}\n'
        print(name, len(data), 'bytes')
    (out / 'early53.sha256').write_text(sums)  # Compare with data/SHA256SUMS.
