"""Build a natal-only data set using the planetary generator and JPL samples."""
import json
import runpy
from pathlib import Path
import erfa
import numpy as np

lab = Path(__file__).resolve().parents[1]
g = runpy.run_path(str(lab / 'generate.py'))
cache, meta = g['cache'], g['metadata']
grid, basis, eph, ts = (g[k] for k in ('grid', 'basis', 'eph', 'ts'))
n = meta['n']
days = grid.ravel()
# Retain the high precision planetary longitude planes. Outer system
# displacement projection requires only approximate latitude and range.
values = list(g['scaled'][:10])
scales = list(g['scale'][:10])
for i in [*range(15, 20), *range(25, 30)]:
    unit = 1e4 if i < 20 else 1e5
    coarse = np.zeros_like(grid)
    coarse[:, :4] = g['coeff'][i, :, :4] * unit
    values.append(coarse)
    scales.append(np.full(n, unit))
for i in (31, 30):
    values.append(g['scaled'][i])
    scales.append(g['scale'][i])


def append(longitude, unit):
    arcs = np.unwrap(longitude.reshape(grid.shape), period=360)
    coeff = arcs @ basis
    coeff[:, 0] %= 360
    values.append(coeff * unit)
    scales.append(np.full(n, unit))


# Ascending intersection of the instantaneous lunar orbital plane and
# mean ecliptic of date. Rotate the angular momentum vector, not dr/dt.
t = ts.tt_jd(days)
moon = (eph[301] - eph[399]).at(t)
momentum = np.cross(moon.xyz.au.T, moon.velocity.au_per_d.T)
rotation = erfa.rx(erfa.obl80(days, 0.), erfa.pmat76(days, 0.))
h = np.einsum('nij,nj->ni', rotation, momentum)
append(np.degrees(np.arctan2(h[:, 0], -h[:, 1])), 3600 * 300)

# Interpolate unwrapped apparent longitudes from a separate two-day grid.
# Remove shared nutation before fitting. Test grids are never read here.
minor = ['chiron', 'ceres', 'pallas', 'juno', 'vesta']
for name in minor:
    dates, lon = np.array(json.loads((cache / f'{name}.json').read_text())).T
    common = np.degrees(erfa.nut80(dates, 0.)[0]) + np.interp(dates, *g['eop'][:, :2].T) / 3600
    series = np.unwrap(lon - common, period=360)
    index = (days - dates[0]) / 2
    left = np.floor(index).astype(int) - 5
    assert left.min() >= 0 and left.max() + 11 < len(series)
    u = index - left
    fitted = np.zeros_like(u)
    for j in range(12):
        term = series[left + j].copy()
        for k in range(12):
            if j != k:
                term *= (u - k) / (j - k)
        fitted += term
    append(fitted, 3600 * 100)

meta['scale'] = np.array(scales).tolist()
meta['names'] = meta['names'] + ['true-node'] + minor
meta['special'] = [row[:15] for row in meta['special']]
meta['orders'] = g['encode'](np.array(values), 'natal.bin')
# Omit high bytes that carry no information using signed extension.
path = cache / 'natal.bin'
planes = np.fromfile(path, dtype='u1').reshape(-1, 4, meta['blocks'])
sizes, chunks = [], []
for plane in planes:
    size = 4
    while size > 1 and np.array_equal(plane[size - 1], np.where(plane[size - 2] >= 128, 255, 0)):
        size -= 1
    if size == 1 and not plane[0].any():
        size = 0
    sizes.append(size)
    chunks.append(plane[:size].tobytes())
meta['sizes'] = sizes
# Store the correction rows as little-endian doubles to preserve all bits.
patches = np.array(meta.pop('special'), dtype='<f8')
assert patches.shape[1] == 15
meta['patchCount'] = len(patches)
# Many higher planes contain only sign extension. One bit per byte suffices.
raw = np.frombuffer(b''.join(chunks), dtype='u1')
groups = np.pad(raw, (0, -len(raw) % 32)).reshape(-1, 32)
signs = np.all((groups == 0) | (groups == 255), axis=1)
path.write_bytes(signs.astype('u1').tobytes() + np.packbits(groups[signs], bitorder='little').tobytes()
                 + groups[~signs].tobytes() + patches.tobytes())
(cache / 'natal.json').write_text(json.dumps(meta, separators=(',', ':')))
