# SPDX-License-Identifier: GPL-3.0-only
"""Build the Phase 47 outer centers from their respective JPL grids."""

import json
import sys
from pathlib import Path
import numpy as np
from uranus46 import refine


def folded(center, rotation, cache):
    # Sidebands separated by pi/2 rad/day describe one four-day waveform
    # with a slowly rotating phase. Recover it before sampling aliases
    # obscure the individual peaks at the two-hour Nyquist frequency.
    parts = [
        np.fromfile(cache / f"uranus46-{i}.bin", "<f8").reshape(-1, 7)[:-1]
        for i in range(12)
    ]
    states = np.vstack(parts)[36:-12]
    t = states[:, 0] - 2451545
    assert len(t) == 18359 * 48
    assert np.max(abs(t - (-36538.5 + np.arange(len(t)) / 12))) < 2e-8
    terms = np.array(center["terms"])
    w = terms[:, 0]
    folded_rate = abs(w - np.rint(w * 2 / np.pi) * np.pi / 2)
    keep = abs(folded_rate - 0.393477) > 3e-6
    assert sum(~keep) == 43
    terms = terms[keep]
    p = states[:, 1:4] @ rotation.T - center["mean"]
    v = states[:, 4:] @ rotation.T * 86400
    w = terms[:, 0]
    c, s = np.split(terms[:, 1:], 2, axis=1)
    for start in range(0, len(t), 8192):
        j = slice(start, start + 8192)
        phase = t[j, None] * w
        a, b = np.cos(phase), np.sin(phase)
        p[j] -= a @ c + b @ s
        v[j] -= (a * w) @ s - (b * w) @ c
    # Fit the common angular rate across complete blocks.
    starts = t[::48]
    y = v.reshape(-1, 144)
    omega = 0.393477
    for _ in range(4):
        ph = np.exp(-1j * starts * omega)
        h = ph @ y
        df = (-1j * starts * ph) @ y
        ddf = (-(starts * starts) * ph) @ y
        omega -= np.vdot(h, df).real / (np.vdot(df, df) + np.vdot(h, ddf)).real
    angle = starts * omega
    basis = np.column_stack((np.cos(angle), np.sin(angle)))
    # One Chebyshev series per quadrature and axis, with analytic slope.
    x = np.arange(48) / 24 - 1
    value = np.polynomial.chebyshev.chebvander(x, 15)
    slope = value[:, :-1] @ np.polynomial.chebyshev.chebder(np.eye(16)) / 2

    def project(z):
        return (
            np.linalg.lstsq(basis, z.reshape(-1, 144), rcond=None)[0]
            .reshape(2, 48, 3)
            .transpose(1, 0, 2)
            .reshape(48, 6)
        )

    coef = np.linalg.lstsq(
        np.vstack((value, slope)), np.vstack((project(p), project(v))), rcond=None
    )[0]
    return dict(
        mean=center["mean"],
        terms=terms.tolist(),
        block=dict(rate=float(omega), coeff=coef.T.round(10).ravel().tolist()),
    )


def fit(body, rotation, cache):
    prior = json.loads(Path("tests/fixtures/outer46.json").read_text())[str(body)]
    if body == 7:
        return folded(prior, rotation, cache)
    return refine(prior, rotation, cache, body=8, terms_limit=124, precision=6)


if __name__ == "__main__":
    cache, dest = map(Path, sys.argv[1:3])
    meta = json.loads(dest.read_text())
    angle = np.deg2rad(84381.448 / 3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    for body in list(map(int, sys.argv[3:])) or [7, 8]:
        meta["centers"][str(body)] = fit(body, rotation, cache)
    dest.write_text(json.dumps(meta, separators=(",", ":"), allow_nan=False) + "\n")
