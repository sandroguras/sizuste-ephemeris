# SPDX-License-Identifier: GPL-3.0-only
"""Refine a planetary center using only the original daily training states."""
import numpy as np


def refit(center, data, rotation, body=6):
    t = data[:, 0] - 2451545
    p = data[:, 1:4] @ rotation.T
    v = data[:, 4:] @ rotation.T * 86400
    # The velocity peak search misses secular displacement. Reuse four
    # trailing frequency slots for long periods over twice the sample span.
    freq = np.array(center['terms'])[:, 0].copy()
    assert len(freq) == (42 if body == 9 else 72)
    # Pluto already resolves its slow motion. Keep all 42 frequencies.
    if body != 9:
        freq[-4:] = np.arange(1, 5) * np.pi / np.ptp(t)
    phase = t[:, None] * freq
    c, s = np.cos(phase), np.sin(phase)
    a = np.column_stack((np.ones(len(t)), c, s))
    b = np.column_stack((np.zeros(len(t)), -s*freq, c*freq))
    # Weight each velocity as a displacement over 0.3 day. Discard nearly
    # dependent modes so that large opposing coefficients do not cancel.
    coef = np.linalg.lstsq(np.vstack((a, .3*b)), np.vstack((p, .3*v)), rcond=1e-5)[0]
    assert np.max(np.linalg.norm(p-a@coef, axis=1)) < .4
    assert np.std(v-b@coef) < .008
    cos, sin = np.split(coef[1:], 2)
    return dict(mean=coef[0].tolist(), terms=np.column_stack((freq, cos, sin)).tolist())


if __name__ == '__main__':
    import json
    from pathlib import Path
    import sys

    original, daily, dest = map(Path, sys.argv[1:4])
    body = sys.argv[4] if len(sys.argv) == 5 else "6"
    assert body in ("5", "6", "9")
    meta = json.loads(original.read_text())
    states = np.fromfile(daily, '<f8').reshape(-1, 7)
    angle = np.deg2rad(84381.448 / 3600)
    c, s = np.cos(angle), np.sin(angle)
    rotation = np.array([[1, 0, 0], [0, c, s], [0, -s, c]])
    meta['centers'][body] = refit(meta['centers'][body], states, rotation, int(body))
    dest.write_text(json.dumps(meta, separators=(',', ':'), allow_nan=False)+'\n')
