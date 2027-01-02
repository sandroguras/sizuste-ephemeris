# SPDX-License-Identifier: GPL-3.0-only
"""Geocentric apparent ecliptic longitude of date from JPL kernels, in the convention of history28.bin.

Dynamics:  JPL DE440. The Moon relative to Earth is from DE441, like JPL Horizons and history28.bin.
Centres:   offsets from system barycentres to planet centres are from JPL satellite kernels.
Apparent:  light time, deflection by the Sun, annual aberration (ERFA ab).
Frame:     IAU 1976/1980 ecliptic and equinox of date plus 0.0655 arcsec in longitude. Horizons
           applies this constant to dates from 1799 to 1962 (its first EOP nutation correction).
           Before 1799-01-01 Horizons uses another long-term precession. That changes longitude by
           about 0.002 arcsec. This model stays with one formula, so it has no step at that date.
Angles in degrees unless stated. Dates are JD TT.
"""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

import erfa
import numpy as np
from jplephem.spk import SPK

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache/history53'
AU, C = 149597870.7, 299792.458
SUN_RADIUS = 695700.0
DE440_SHA = 'a4ce9bf9b3282becc9f4b2ac3cebe03a2ae7599981aabd7265fd8482fff7c4b5'
FRAME_OFFSET = 0.0655 / 3600
BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']
HORIZONS = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999]


@lru_cache(None)
def kernel(name):
    path = ROOT / '.cache/de440.bsp' if name == 'de440' else CACHE / 'kernels' / (name + '.bsp')
    if name == 'de440' and sha256(path.read_bytes()).hexdigest() != DE440_SHA:
        raise ValueError('Expected JPL DE440')
    return SPK.open(str(path))


def posvel(name, centre, target, jd, dt):
    """Position in km and velocity in km/day at jd + dt TDB, from the segments that hold each date.

    Dates outside the stored polynomials give NaN. The dates that an excerpt claims to cover can be wider.
    """
    jd, dt = (np.array(x) for x in np.broadcast_arrays(np.asarray(jd, float), np.asarray(dt, float)))
    p, v = np.full((len(jd), 3), np.nan), np.full((len(jd), 3), np.nan)
    for s in kernel(name).segments:
        if (s.center, s.target) != (centre, target):
            continue
        init, length, coefficients = s._data
        first = 2451545 + init / 86400
        last = first + length * coefficients.shape[2] / 86400
        use = np.isnan(p[:, 0]) & (jd + dt >= first) & (jd + dt <= last)
        if use.any():
            a, b = s.compute_and_differentiate(jd[use], dt[use])
            p[use], v[use] = a[:3].T, b[:3].T
    return p, v


def tdb_offset(jd):
    return erfa.dtdb(jd, 0., 0., 0., 0., 0.) / 86400


JUPITER_START = 2305457.0  # jup365 begins on 1600-01-10.
URANUS_START = 2305452.5  # ura184 begins on 1600-01-04.
PLUTO_START = 2378505.5  # plu060 begins on 1800-01-02.
MOON_PERIODS = (1.769137761, 3.551181041, 7.154553, 16.689017)


def fit_jupiter(first, days=240):
    """Harmonic model of Jupiter about its barycentre, fitted to jup365 after `first`, for use just before."""
    t = np.arange(0.05, days, 0.11)
    data = posvel('jup365', 5, 599, first + t, 0.)[0]

    def basis(x):
        columns = [np.ones_like(x)]
        for period in MOON_PERIODS:
            a = 2 * np.pi * x / period
            columns += [np.cos(a), np.sin(a), x * np.cos(a), x * np.sin(a), np.cos(2 * a), np.sin(2 * a)]
        return np.column_stack(columns)

    c = np.linalg.lstsq(basis(t), data, rcond=None)[0]
    return lambda jd: basis(np.asarray(jd) - first) @ c


@lru_cache(None)
def jupiter_before():
    return fit_jupiter(JUPITER_START)


@lru_cache(None)
def uranus_shift():
    """Line through the first two days of ura184 minus the long-span solution, for the padding before it."""
    jd = np.array([URANUS_START, URANUS_START + 2])
    d = (posvel('ura184', 0, 7, jd, 0.)[0] + posvel('ura184', 7, 799, jd, 0.)[0]
         - posvel('de440', 0, 7, jd, 0.)[0] - posvel('ura111xl', 7, 799, jd, 0.)[0])
    return jd[0], d[0], (d[1] - d[0]) / 2


def position(body, jd, dt):
    """Barycentric ICRF position in km of a body centre at jd + dt TDB. IDs 0 (Sun) to 9 (Pluto)."""
    from extend53 import neptune_shift, pluto_offset
    jd, dt = (np.array(x) for x in np.broadcast_arrays(jd, dt))
    t = jd + dt

    def at(name, a, b):
        return posvel(name, a, b, jd, dt)[0]

    if body == 0:
        return at('de440', 0, 10)
    if body == 1:
        return at('de440', 0, 3) + at('de441-moon', 3, 301)
    if body == 2:
        return at('de440', 0, 1) + at('de440', 1, 199)
    if body == 3:
        return at('de440', 0, 2) + at('de440', 2, 299)
    p = at('de440', 0, body)
    if body == 4:  # Phobos and Deimos move Mars by less than a metre.
        return p
    if body == 5:
        o = at('jup365', 5, 599)
        early = t < JUPITER_START
        if early.any():
            o[early] = jupiter_before()(t[early])
        return p + o
    if body == 6:
        return p + at('sat441xl', 6, 699)
    if body == 7:
        q = at('ura184', 0, 7) + at('ura184', 7, 799)
        early = t < URANUS_START
        if early.any():
            t0, d, rate = uranus_shift()
            q[early] = (p + at('ura111xl', 7, 799))[early] + d + np.multiply.outer(t[early] - t0, rate)
        return q
    if body == 8:
        start, shift = neptune_shift()
        q = at('nep098', 0, 8) + at('nep098', 8, 899)
        early = t < start
        if early.any():
            q[early] = (p + at('nep097xl', 8, 899))[early] + shift(t[early])[:3].T
        return q
    o = at('plu060', 9, 999)
    early = t < PLUTO_START
    if early.any():
        o[early] = pluto_offset()(t[early])
    return p + o


def frame(jd):
    """Rotation from ICRF to the IAU 1976/1980 true ecliptic and equinox of date."""
    return erfa.rx(erfa.obl80(jd, 0.) + erfa.nut80(jd, 0.)[1], erfa.pnm80(jd, 0.))


def apparent(body, jd, disk='horizons', barycentre=False):
    """Apparent longitude, latitude and separation from the Sun.

    The separation is geometric, in solar radii, and negative in front of the Sun. `disk` selects the
    deflection of a planet behind the disk: 'horizons' omits it, 'linear' lets it fall to zero at the centre.
    """
    jd = np.asarray(jd, float)
    dt = tdb_offset(jd)
    e, ev = (a + b for a, b in zip(posvel('de440', 0, 3, jd, dt),
                                   posvel('de441-moon' if body == 1 else 'de440', 3, 399, jd, dt)))

    def target(tau):
        return posvel('de440', 0, body, jd, dt - tau)[0] if barycentre else position(body, jd, dt - tau)

    def light(get):
        tau = np.zeros(len(jd))
        for _ in range(4):
            p = get(tau)
            d = np.linalg.norm(p - e, axis=1)
            tau = d / C / 86400
        return p, d, tau

    p, d, tau = light(target)
    u = (p - e) / d[:, None]
    sun_now = posvel('de440', 0, 10, jd, dt)[0]
    es = (e - sun_now) / AU
    em = np.linalg.norm(es, axis=1)
    radii = np.full(len(jd), np.inf)
    if body > 1:
        s, ds, _ = light(lambda tau: posvel('de440', 0, 10, jd, dt - tau)[0])
        w = (s - e) / ds[:, None]
        cross = np.linalg.norm(np.cross(u, w), axis=1)
        near = (u * w).sum(1) > 0
        radii = np.where(near, cross / (SUN_RADIUS / ds), np.inf) * np.where(d < ds, -1, 1)
        q = p - posvel('de440', 0, 10, jd, dt - tau)[0]
        q /= np.linalg.norm(q, axis=1)[:, None]
        bent = erfa.ld(1.0, u, q, es / em[:, None], em, 1e-9)
        inside = (radii >= 0) & (radii < 1)
        scale = np.where(inside, 0 if disk == 'horizons' else radii**2, 1)
        u = u + (bent - u) * scale[:, None]
    v = ev / 86400 / C
    u = erfa.ab(u, v, em, np.sqrt(1 - (v * v).sum(1)))
    x = np.einsum('nij,nj->ni', frame(jd), u)
    return ((np.degrees(np.arctan2(x[:, 1], x[:, 0])) + FRAME_OFFSET) % 360,
            np.degrees(np.arcsin(x[:, 2] / np.linalg.norm(x, axis=1))), radii)


def nodes(jd, check=False):
    """True and mean ascending node, with the formulas of scripts/nodes31.py and DE440."""
    jd = np.asarray(jd, float)
    dt = tdb_offset(jd)
    r, v = (m - e for m, e in zip(posvel('de440', 3, 301, jd, dt), posvel('de440', 3, 399, jd, dt)))
    rotation = erfa.rx(erfa.obl80(jd, 0.), erfa.pmat76(jd, 0.))

    def rotate(x):
        return np.einsum('nij,nj->ni', rotation, x)

    if check:  # Ascending intersection from the in-plane vector with zero z.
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


def wrap(x):
    """Signed degrees in [-180, 180)."""
    return (np.asarray(x) + 180) % 360 - 180
