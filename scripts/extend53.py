# SPDX-License-Identifier: GPL-3.0-only
"""Extend two JPL centre solutions to dates before their kernels begin.

barycentre_shift: difference between a satellite kernel's system barycentre and DE440's. Two nearby
orbits separate under the gradient of the same gravity field, a linear equation. It is integrated
from the kernel's state at one epoch. No observation or validation date is used.

pluto_offset: Pluto relative to the system barycentre, mirrored by Charon on a nearly circular
6.387-day orbit. A harmonic series is fitted to plu060 from 1800 to 1900 and evaluated earlier.
"""
from functools import lru_cache

import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import least_squares

from model53 import posvel

# DE440 gravitational parameters, km^3/s^2, of the Sun and the systems that matter for tides here.
GM = {10: 132712440041.279419, 5: 126712764.100000, 6: 37940584.841800, 7: 5794556.400000, 8: 6836527.100580}
DAY = 86400.0


def integrate_shift(body, start, state, end, step=40.0):
    """Shift in km and km/day on a uniform grid from start to end (JD TDB), by the tidal equation."""
    low, high = min(start, end) - step, max(start, end) + step
    grid = np.arange(low, high + step, step / 4)
    fields = []
    own = posvel('de440', 0, body, grid, 0.)[0]
    for other, gm in GM.items():
        if other != body:
            r = own - posvel('de440', 0, other, grid, 0.)[0]
            d = np.linalg.norm(r, axis=1)[:, None, None]
            fields.append(gm * DAY**2 * (3 * r[:, :, None] * r[:, None, :] / d**5 - np.eye(3) / d**3))
    tensor = sum(fields)

    def force(t, y):
        # Cubic Lagrange interpolation of the slowly varying tensor.
        x = (t - low) / (step / 4)
        i = min(max(int(x) - 1, 0), len(grid) - 4)
        s = x - i
        w = [-(s - 1) * (s - 2) * (s - 3) / 6, s * (s - 2) * (s - 3) / 2, -s * (s - 1) * (s - 3) / 2,
             s * (s - 1) * (s - 2) / 6]
        k = sum(a * b for a, b in zip(w, tensor[i:i + 4]))
        return np.concatenate([y[3:], k @ y[:3]])

    return solve_ivp(force, (start, end), state, method='DOP853', rtol=1e-11, atol=1e-9, max_step=200.,
                     dense_output=True).sol


def shift_state(name, body, jd):
    p, v = posvel(name, 0, body, [jd], 0.)
    q, w = posvel('de440', 0, body, [jd], 0.)
    return np.concatenate([(p - q)[0], (v - w)[0]])


@lru_cache(None)
def neptune_shift():
    """nep098 minus DE440 barycentre before 1800-01-20, continued from the kernel's own state there."""
    start = 2378515.5
    return start, integrate_shift(8, start, shift_state('nep098', 8, start), 2305380.5)


FIT = (2378505.5, 2414990.5)


def _basis(t, n, orders=3, rates=True):
    columns = [np.ones_like(t)]
    for k in range(1, orders + 1):
        c, s = np.cos(k * n * t), np.sin(k * n * t)
        columns += [c, s]
        if rates and k == 1:
            columns += [t / 36525 * c, t / 36525 * s]
    return np.column_stack(columns)


def fit_pluto(first, last, count=6000):
    """Least squares over [first, last]. Returns a function of JD TDB in km and the rms residual."""
    rng = np.random.default_rng(1)
    jd = np.sort(rng.uniform(first, last, count))
    middle = (first + last) / 2
    t = jd - middle
    data = posvel('plu060', 9, 999, jd, 0.)[0]

    def solve(n):
        b = _basis(t, n)
        x = np.linalg.lstsq(b, data, rcond=None)[0]
        return x, data - b @ x

    # Refine the mean motion from a scan that cannot lose a cycle.
    span = last - first
    centre, width = 2 * np.pi / 6.3872273, 8 / span
    for _ in range(4):
        trial = centre + np.linspace(-width, width, 41)
        centre = trial[np.argmin([np.square(solve(n)[1]).sum() for n in trial])]
        width /= 15
    n = least_squares(lambda x: solve(centre + x[0] / span)[1].ravel(), [0.], x_scale=1e-3).x[0] / span + centre
    x, residual = solve(n)
    return (lambda when: _basis(np.asarray(when) - middle, n) @ x), np.sqrt(np.square(residual).sum(1).mean()), n


@lru_cache(None)
def pluto_offset():
    return fit_pluto(*FIT)[0]


if __name__ == '__main__':
    def size(x):
        return np.linalg.norm(x, axis=1).round(2)

    for name, body, start, end in (('nep098', 8, 2378515.5, 2451500.5), ('nep098', 8, 2414990.5, 2378515.5),
                                   ('ura184', 7, 2378515.5, 2305500.5)):
        sol = integrate_shift(body, start, shift_state(name, body, start), end)
        when = np.linspace(start, end, 9)
        truth = posvel(name, 0, body, when, 0.)[0] - posvel('de440', 0, body, when, 0.)[0]
        print(name, start, '->', end, '\n shift km', size(truth), '\n error km', size(sol(when)[:3].T - truth))
    start, sol = neptune_shift()
    print('Neptune shift back to 1600, km', size(sol(np.linspace(start, 2305390.5, 9))[:3].T))

    half = (FIT[0] + FIT[1]) / 2
    for first, last in ((half, FIT[1]), FIT):
        f, rms, n = fit_pluto(first, last)
        test = np.linspace(FIT[0], first, 3001)
        error = posvel('plu060', 9, 999, test, 0.)[0] - f(test)
        print(f'Pluto fit {first}..{last}: rms {rms:.4f} km, period {2 * np.pi / n:.8f} d,',
              f'backward error max {size(error).max():.4f} km')
