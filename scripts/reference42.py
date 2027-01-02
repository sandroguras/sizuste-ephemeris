# SPDX-License-Identifier: GPL-3.0-only
"""Independent relative vectors and two-ellipse extrema from Horizons output."""
from pathlib import Path
import json
import numpy as np
from scipy.optimize import minimize
from skyfield.api import load

ts = load.timescale(builtin=True)
bodies = [2, 3, 14, 4, 5, 6, 7, 8, 9]
eps = np.radians(84381.448/3600)
rot = np.array([[1, 0, 0], [0, np.cos(eps), -np.sin(eps)], [0, np.sin(eps), np.cos(eps)]])
grid = np.arange(48)*np.pi/24
circles = np.array([np.cos(grid), np.sin(grid), np.ones_like(grid)])


def ellipse(row):
    # Eccentric anomaly parameterization in the orbital plane, then rotate
    # by the independently supplied node, inclination and perihelion angles.
    e, inc, node, arg, a = row
    i, n, w = np.radians([inc, node, arg])
    x = np.array([np.cos(n), np.sin(n), 0.])
    y = np.array([-np.sin(n)*np.cos(i), np.cos(n)*np.cos(i), np.sin(i)])
    p = a*(x*np.cos(w)+y*np.sin(w))
    q = a*np.sqrt(1-e*e)*(y*np.cos(w)-x*np.sin(w))
    return np.stack([p, q, -e*p], axis=1)


def bounds(left, right):
    delta = (left@circles)[:, :, None] - (right@circles)[:, None, :]
    d2 = np.sum(delta**2, axis=0)
    out = []
    for sign in [1, -1]:
        cost = d2*sign
        mask = np.ones_like(cost, dtype=bool)
        for axis in (0, 1):
            for shift in (-1, 1):
                mask &= cost <= np.roll(cost, shift, axis=axis)
        # Refine every discrete local optimum with an independent
        # derivative-free simplex. Angles are periodic and unbounded.
        def objective(u):
            v = left@[np.cos(u[0]), np.sin(u[0]), 1] - right@[np.cos(u[1]), np.sin(u[1]), 1]
            return sign*(v@v)
        candidates = []
        for ij in np.argwhere(mask):
            result = minimize(objective, grid[ij], method='Nelder-Mead',
                              options={'xatol': 1e-8, 'fatol': 1e-11, 'maxiter': 700})
            assert result.success
            candidates.append(result.fun)
        out.append(float(np.sqrt(sign*min(candidates))))
    return out


def build(vector_prefix, element_prefix, output):
    vectors, elements = [], []
    for target in range(199, 1000, 100):
        def table(kind, columns):
            return np.loadtxt(f'.cache/lab/{kind}-{target}.txt', delimiter=',', usecols=columns)
        v = table(vector_prefix, [0, 2, 3, 4, 5, 6, 7])
        el = table(element_prefix, [0, 2, 4, 5, 6, 11, 3, 12])
        assert np.array_equal(v[:, 0], el[:, 0])
        if vectors:
            assert np.array_equal(dates, v[:, 0])
        dates = v[:, 0]
        vectors.append(np.hstack([v[:, 1:4]@rot, v[:, 4:]@rot]))
        elements.append(el[:, 1:])

    rows = []
    for i, epoch in enumerate(dates):
        states = [[body, *vec[i].tolist(), *el[i, 5:].tolist()] for body, vec, el in zip(bodies, vectors, elements)]
        orbits = [ellipse(el[i, :5]) for el in elements]
        pairs = [[bodies[j], bodies[k], *bounds(orbits[j], orbits[k])]
                 for j in range(len(bodies)) for k in range(j)]
        rows.append(dict(tt=float(ts.tdb_jd(epoch).tt), states=states, pairs=pairs))
    print(len(rows), len(rows)*len(pairs))
    Path(output).write_text(json.dumps(rows, allow_nan=False, separators=(',', ':'))+'\n')

if __name__ == '__main__':
    build('offgrid', 'angles', 'tests/fixtures/orbits42.json')
