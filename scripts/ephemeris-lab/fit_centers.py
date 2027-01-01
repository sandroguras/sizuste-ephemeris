"""Compress daily center offsets to a few dominant orbital frequencies."""
from pathlib import Path
import json
import numpy as np

cache = Path('.cache/lab')
obliquity = np.deg2rad(84381.448 / 3600)
c, s = np.cos(obliquity), np.sin(obliquity)
rotation = np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def fit(body, count):
    data = np.fromfile(cache / f'center{body}.bin', '<f8').reshape(-1, 7)
    t = data[:, 0] - 2451545
    position = data[:, 1:4] @ rotation
    velocity = data[:, 4:7] @ rotation * 86400
    mean = position.mean(axis=0)
    position -= mean
    terms = []
    window = np.hanning(len(t))
    window *= 2 / window.sum()
    for _ in range(count):
        z = window[:, None] * velocity
        spectrum = np.fft.rfft(z, axis=0)
        peak = np.argmax(np.sum(abs(spectrum)**2, axis=1)[2:]) + 2
        freq = 2 * np.pi * peak / len(t)
        # Refine the spectral maximum by differentiating its squared amplitude.
        for _ in range(5):
            phasor = np.exp(-1j * freq * t)
            p = phasor @ z
            dp = (-1j * t * phasor) @ z
            ddp = (-(t**2) * phasor) @ z
            step = np.vdot(p, dp).real / (np.vdot(dp, dp) + np.vdot(p, ddp)).real
            freq -= np.clip(step, -np.pi / len(t), np.pi / len(t))
        phase = np.exp(-1j * freq * t) * window
        amp = phase @ position
        rate = phase @ velocity
        # Daily sampling aliases fast moons. Velocity resolves the cycle count.
        actual = np.vdot(amp, rate).imag / np.vdot(amp, amp).real
        cycles = round((actual - freq) / (2 * np.pi))
        freq += 2 * np.pi * cycles
        amp *= (-1) ** cycles  # Midnight epochs lie half a day from J2000 noon.
        wave = np.exp(1j * freq * t)[:, None] * amp
        position -= wave.real
        velocity -= (1j * freq * wave).real
        terms.append([freq, *amp.real, *(-amp.imag)])
    print(body, 'RMS km and km/day', np.sqrt(np.mean(position**2)), np.sqrt(np.mean(velocity**2)))
    return dict(mean=mean.tolist(), terms=terms)


models = {i: fit(i, k) for i, k in [(5, 10), (6, 8), (7, 6), (8, 10), (9, 2)]}
(cache / 'centers.json').write_text(json.dumps(models))
