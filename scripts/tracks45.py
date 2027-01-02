# SPDX-License-Identifier: GPL-3.0-only
"""Pack one heliocentric system track and one differential track."""
from pathlib import Path
import numpy as np
from scipy.interpolate import CubicHermiteSpline


def systems(lab, cache):
    def sample(body):
        c = np.fromfile(lab/f'center{body}.bin', '<f8').reshape(-1, 7)
        s = np.fromfile(cache/f'outer45-{body}.bin', '<f8').reshape(-1, 7)[:len(c)]
        assert np.array_equal(s[:, 0], c[:, 0])
        assert np.array_equal(c[:, 0], 2415003.5+np.arange(len(c)))
        return s[:, 1:]-c[:, 1:]
    uranus = sample(7)
    return {7: uranus, 8: sample(8)-uranus}


def pack(out, meta, rotation, body, data):
    width, n = {7: (56, 14), 8: (168, 10)}[body]
    blocks = 73416//width
    theta = np.pi*(np.arange(n)+.5)/n
    days = meta['start']-2415003.5 + width*(np.arange(blocks)[:, None]+.5) + (width/2+1)*np.cos(theta)
    f = CubicHermiteSpline(np.arange(len(data)), data[:, :3], data[:, 3:]*86400, extrapolate=False)
    basis = np.cos(np.outer(theta, np.arange(n)))*(2/n)
    basis[:, 0] *= .5
    coeff = (rotation@f(days.ravel()).T).reshape(3, blocks, n)@basis
    assert np.isfinite(coeff).all()
    packed = np.rint(coeff*1e7).astype('<i8')
    offset, sizes = out.tell(), []
    for k in range(n):
        plane = packed[:, :, k].copy()
        size = (int(np.max(abs(plane))).bit_length()+8)//8
        sizes.append(size)
        out.write(plane.view('u1').reshape(-1, 8)[:, :size].T.copy().tobytes())
    meta['tracks'][str(body)] = dict(width=width, n=n, blocks=blocks, sizes=sizes, offset=offset)
    if body == 8:
        meta['tracks']['8']['relativeTo'] = 7


if __name__ == '__main__':
    import json
    import sys
    source, lab, cache, dest = map(Path, sys.argv[1:])
    meta = json.loads((source/'orbits.json').read_text())
    old = (source/'orbits.bin').read_bytes()
    tracks = meta['tracks']
    angle = np.deg2rad(84381.448/3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    with (dest/'orbits.bin').open('wb') as stream:
        stream.write(old[:tracks['7']['offset']])
        for body, data in systems(lab, cache).items():
            pack(stream, meta, rotation, body, data)
        end = tracks['9']['offset']
        meta['nutationOffset'] += stream.tell()-end
        tracks['9']['offset'] = stream.tell()
        stream.write(old[end:])
    (dest/'orbits.json').write_text(json.dumps(meta, separators=(',', ':'))+'\n')
