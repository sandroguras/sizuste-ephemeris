# SPDX-License-Identifier: GPL-3.0-only
"""Resolve outer planet center motion using two-hour Horizons offsets."""

import json
from pathlib import Path
import numpy as np
from scipy.fft import rfft, next_fast_len


def refine(center, rotation, cache, *, body=7, terms_limit=146, precision=7):
    grid = {7: "uranus46", 8: "neptune47"}[body]
    # Adjacent Horizons chunks share one endpoint. Drop it in each chunk
    # so that the DFT covers an integer number of days without duplicates.
    parts = [
        np.fromfile(cache / f"{grid}-{i}.bin", "<f8").reshape(-1, 7)[:-1]
        for i in range(12)
    ]
    states = np.vstack(parts)
    assert len(states) == 73440 * 12
    assert np.max(abs(states[:, 0] - (2415003.5 + np.arange(len(states)) / 12))) < 2e-8
    t = states[:, 0] - 2451545
    p = states[:, 1:4] @ rotation.T
    v = states[:, 4:] @ rotation.T * 86400
    freq = np.array(center["terms"])[:, 0]
    assert len(freq) == (75 if body == 7 else 67)
    # Keep the long-period and previously resolved terms, discard the
    # daily-grid aliases. Fit on a deterministic spread of off-grid samples.
    freq = freq[: 42 if body == 7 else 19]
    sample = np.random.default_rng(46).choice(len(t), 180000, replace=False)
    sample.sort()

    # Fit both position and analytic rate. Accumulate in chunks to bound memory.
    def solve():
        n = len(freq) * 2 + 1
        gram = np.zeros((n, n))
        rhs = np.zeros((n, 3))
        for start in range(0, len(sample), 8192):
            j = sample[start : start + 8192]
            phase = t[j, None] * freq
            c, s = np.cos(phase), np.sin(phase)
            a = np.column_stack((np.ones(len(c)), c, s))
            b = np.column_stack((np.zeros(len(c)), -s * freq, c * freq))
            gram += a.T @ a + b.T @ b
            rhs += a.T @ p[j] + b.T @ v[j]
        return np.linalg.lstsq(gram, rhs, rcond=1e-11)[0]

    coef = solve()
    residual = np.column_stack((p - coef[0], v))
    for w, c, s in zip(freq, *np.split(coef[1:], 2)):
        phase = t[:, None] * w
        residual[:, :3] -= np.cos(phase) * c + np.sin(phase) * s
        residual[:, 3:] -= w * (np.cos(phase) * s - np.sin(phase) * c)
    n = next_fast_len(len(t), real=True)
    while len(freq) < terms_limit:
        spectrum = rfft(residual, n=n, axis=0)
        peak = np.argmax(np.sum(abs(spectrum[2:]) ** 2, axis=1)) + 2
        w = peak * 24 * np.pi / n
        # Refine the peak on the continuous time axis with bounded Newton steps.
        ts = t[sample]
        ys = residual[sample]
        for _ in range(4):
            ph = np.exp(-1j * w * ts)
            f = ph @ ys
            df = (-1j * ts * ph) @ ys
            ddf = (-(ts * ts) * ph) @ ys
            step = np.vdot(f, df).real / (np.vdot(df, df) + np.vdot(f, ddf)).real
            w -= np.clip(step, -2 / 73440, 2 / 73440)
        freq = np.r_[freq, w]
        ph = np.exp(1j * w * t)
        residual -= (ph[:, None] * (ph.conj() @ residual) * (2 / len(t))).real
    coef = solve()
    assert np.isfinite(coef).all()
    # Millimetre or finer amplitude precision. Preserve phase across the full span.
    cos, sin = np.split(coef[1:], 2)
    terms = np.column_stack(
        (freq.round(13), cos.round(precision), sin.round(precision))
    )
    return dict(mean=coef[0].round(precision).tolist(), terms=terms.tolist())


if __name__ == "__main__":
    import sys

    cache, dest = map(Path, sys.argv[1:])
    angle = np.deg2rad(84381.448 / 3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    meta = json.loads(dest.read_text())
    prior = json.loads(Path("tests/fixtures/uranus45.json").read_text())
    meta["centers"]["7"] = refine(prior, rotation, cache)
    dest.write_text(json.dumps(meta, separators=(",", ":"), allow_nan=False) + "\n")
