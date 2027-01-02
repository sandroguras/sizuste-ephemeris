# SPDX-License-Identifier: GPL-3.0-only
"""Fit JPL system-to-center offsets on two differently spaced grids."""
from pathlib import Path
import json
import numpy as np


def dominant(times, residual, spacing):
    """Refine the strongest Fourier peak and return its possible daily aliases."""
    amplitude = np.linalg.norm(np.fft.rfft(residual, axis=0), axis=1)
    peak = np.argmax(amplitude[2:])+2
    n = len(times)
    omega = start = peak*2*np.pi/n/spacing
    for _ in range(4):
        ph = np.exp(-1j*omega*times)
        f = ph@residual
        df = (-1j*times*ph)@residual
        ddf = (-(times*times)*ph)@residual
        step = np.vdot(f, df).real/(np.vdot(df, df)+np.vdot(f, ddf)).real
        omega = np.clip(omega-np.clip(step, -2/n, 2/n), start-np.pi/n, start+np.pi/n)
    return [abs(omega+2*np.pi*j/spacing) for j in range(-5, 6)]


def refit(center, daily, rotation, body, cache):
    staggered = np.fromfile(cache/f'stagger45-{body}.bin', '<f8').reshape(-1, 7)
    assert len(staggered) == 70196 and len(daily) == 73451
    states = np.vstack((daily, staggered))
    t = states[:, 0]-2451545
    p = states[:, 1:4]@rotation.T
    v = states[:, 4:]@rotation.T*86400
    # Preserve the resolved Uranus terms or the original Triton sidebands.
    keep, budget = {7: (38, 75), 8: (15, 67)}[body]
    freq = np.r_[np.array(center['terms'])[:keep, 0], np.arange(1, 5)*np.pi/np.ptp(daily[:, 0])]

    def fit():
        phase = t[:, None]*freq
        c, s = np.cos(phase), np.sin(phase)
        a = np.column_stack((np.ones(len(t)), c, s))
        b = np.column_stack((np.zeros(len(t)), -s*freq, c*freq))
        # Velocity weighted as half a day of displacement.
        gram = a.T@a+.25*(b.T@b)
        coef = np.linalg.lstsq(gram, a.T@p+.25*(b.T@v), rcond=1e-11)[0]
        return v-b@coef, coef

    residual, coef = fit()
    m = len(daily)
    for k in range(budget-len(freq)):
        candidates = dominant(t[:m], residual[:m], 1)
        candidates += dominant(t[m:], residual[m:], 1507/1440)
        # A frequency that aliases on one grid must also explain the other.
        f = max(candidates, key=lambda x: np.linalg.norm(np.exp(-1j*x*t)@residual))
        freq = np.r_[freq, f]
        ph = np.exp(1j*t*f)
        residual -= (ph[:, None]*(ph.conj()@residual)*(2/len(t))).real
        if k % 6 == 5 or len(freq) in (57, budget):
            residual, coef = fit()
    assert np.isfinite(coef).all()
    cos, sin = np.split(coef[1:], 2)
    return dict(mean=coef[0].tolist(), terms=np.column_stack((freq, cos, sin)).tolist())


if __name__ == '__main__':
    import sys
    source, lab, cache, dest = map(Path, sys.argv[1:])
    meta = json.loads(source.read_text())
    angle = np.deg2rad(84381.448/3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    for body in (7, 8):
        data = np.fromfile(lab/f'center{body}.bin', '<f8').reshape(-1, 7)
        meta['centers'][str(body)] = refit(meta['centers'][str(body)], data, rotation, body, cache)
    dest.write_text(json.dumps(meta, separators=(',', ':'), allow_nan=False)+'\n')
