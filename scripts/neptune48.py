# SPDX-License-Identifier: GPL-3.0-only
"""Neptune center reconstruction on two-day Horizons intervals."""

import json
from pathlib import Path
import numpy as np
from scipy.fft import rfft, next_fast_len


def fit(rotation, cache):
    prior = json.loads(Path("tests/fixtures/neptune47.json").read_text())
    parts = [
        np.fromfile(cache / f"neptune47-{j}.bin", "<f8").reshape(-1, 7)[:-1]
        for j in range(12)
    ]
    states = np.vstack(parts)[12:-12]
    t = states[:, 0] - 2451545
    assert (
        len(t) == 36719 * 24
        and np.max(abs(t + 36540.5 - np.arange(len(t)) / 12)) < 2e-8
    )
    p = states[:, 1:4] @ rotation.T
    v = states[:, 4:] @ rotation.T * 86400
    # Estimate the phase rates of the six families of sidebands spaced
    # by pi radians/day. Isolate each from the prior fit before refinement.
    terms = np.asarray(prior["terms"])
    w = terms[:, 0]
    starts = t[::24]
    rates = []
    for rate in (1.23824, 0.074472, 1.053109, 1.322237, 0.684769, 0.648243):
        mask = abs(abs(w - np.rint(w / np.pi) * np.pi) - rate) > 3e-6
        c, s = np.split(terms[mask, 1:], 2, axis=1)
        y = v.copy()
        for start in range(0, len(t), 8192):
            j = slice(start, start + 8192)
            a = t[j, None] * w[mask]
            y[j] -= (np.cos(a) * w[mask]) @ s - (np.sin(a) * w[mask]) @ c
        y = y.reshape(-1, 72)
        for _ in range(4):
            ph = np.exp(-1j * starts * rate)
            h = ph @ y
            df = (-1j * starts * ph) @ y
            ddf = (-(starts * starts) * ph) @ y
            rate -= np.vdot(h, df).real / (np.vdot(df, df) + np.vdot(h, ddf)).real
        rates.append(float(rate))
    angle = starts[:, None] * rates
    block = np.stack((np.cos(angle), np.sin(angle)), axis=2).reshape(len(starts), 12)
    x = np.arange(24) / 12 - 1
    value = np.polynomial.chebyshev.chebvander(x, 10)
    slope = value[:, :-1] @ np.polynomial.chebyshev.chebder(np.eye(11))
    # Resolve the slow variation of Triton and its first harmonic without
    # repeatedly selecting nearly coincident spectral peaks.
    step = 4 * np.pi / (3 * 73440)
    freq = np.r_[
        1.06914 + np.arange(-11, 12) * step,
        2.13823 + np.arange(-4, 5) * step,
        w[15:19],
        5.59841645 + np.r_[-5:0, 1:6] * step,
    ]
    sample = np.sort(np.random.default_rng(48).choice(len(t), 150000, replace=False))

    def design(j):
        phase = t[j, None] * freq
        a, b = np.cos(phase), np.sin(phase)

        def local(matrix):
            return (block[j // 24, :, None] * matrix[j % 24, None, :]).reshape(
                len(j), 132
            )

        return np.column_stack((np.ones(len(j)), a, b, local(value))), np.column_stack(
            (np.zeros(len(j)), -b * freq, a * freq, local(slope))
        )

    def solve():
        n = 1 + 2 * len(freq) + 132
        gram = np.zeros((n, n))
        rhs = np.zeros((n, 3))
        for k in range(0, len(sample), 4096):
            j = sample[k : k + 4096]
            a, b = design(j)
            gram += a.T @ a + b.T @ b
            rhs += a.T @ p[j] + b.T @ v[j]
        return np.linalg.lstsq(gram, rhs, rcond=1e-13)[0]

    coef = solve()
    residual = np.column_stack((p, v))
    for j in np.array_split(np.arange(len(t)), 200):
        a, b = design(j)
        residual[j] -= np.column_stack((a @ coef, b @ coef))
    n = next_fast_len(len(t), real=True)
    while len(freq) < 54:
        power = np.sum(abs(rfft(residual, n=n, axis=0)) ** 2, axis=1)
        power[:2] = 0
        for f in freq:
            k = round(f * n / (24 * np.pi))
            power[max(0, k - 1) : k + 2] = 0
        omega = np.argmax(power) * 24 * np.pi / n
        ts, ys = t[sample], residual[sample]
        for _ in range(4):
            ph = np.exp(-1j * omega * ts)
            h = ph @ ys
            df = (-1j * ts * ph) @ ys
            ddf = (-(ts * ts) * ph) @ ys
            omega -= np.clip(
                np.vdot(h, df).real / (np.vdot(df, df) + np.vdot(h, ddf)).real,
                -2 / 73440,
                2 / 73440,
            )
        freq = np.r_[freq, omega]
        ph = np.exp(1j * omega * t)
        residual -= (ph[:, None] * (ph.conj() @ residual) * (2 / len(t))).real
    coef = solve()
    assert np.isfinite(coef).all()
    c, s = np.split(coef[1:-132], 2)
    blocks = coef[-132:].reshape(6, 2, 11, 3).transpose(0, 1, 3, 2).reshape(6, 66)
    return dict(
        mean=coef[0].round(8).tolist(),
        terms=np.column_stack((freq.round(14), c.round(7), s.round(7))).tolist(),
        waves=[
            dict(rate=r, coeff=row.round(8).tolist()) for r, row in zip(rates, blocks)
        ],
    )


if __name__ == "__main__":
    import sys

    cache, dest = map(Path, sys.argv[1:])
    meta = json.loads(dest.read_text())
    angle = np.deg2rad(84381.448 / 3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    meta["centers"]["8"] = fit(rotation, cache)
    dest.write_text(json.dumps(meta, separators=(",", ":"), allow_nan=False) + "\n")
