"""Fit apparent geocentric coordinates in TT. No Swiss inputs or fixture fitting."""
from pathlib import Path
import json
import numpy as np
from skyfield.api import load, load_file
import erfa

cache = Path('.cache/lab')
eph = load_file(str(cache / 'de440s.bsp'))
ts = load.timescale(builtin=True)
start, end = 2415020.5, 2488434.5  # Jan 1900 through Dec 2100
names = 'sun moon mercury venus mars jupiter saturn uranus neptune pluto'.split()
targets = [10, 301, 199, 299, 4, 5, 6, 7, 8, 9]


# USNO finals.all, IAU 1980 dPsi in milliarcseconds. Hold endpoints
# outside the data span. Use a weekly mean to limit noise in derivatives.
eop = np.array([(float(line[7:15]) + 2400000.5, float(line[97:106]) / 1000, float(line[116:125]) / 1000)
                for line in (cache / 'finals.all').read_text().splitlines()
                if line[97:106].strip()])
eop[:, 1] = np.convolve(np.pad(eop[:, 1], 3, mode='edge'), np.ones(7) / 7, mode='valid')
special = []
# Remove the separate satellite offset before updating the slow system orbit.
# Interpolate only geometric vectors, never measured apparent chart longitudes.
outer = {}
for i in (7, 8):
    data = np.array(json.loads((cache / f'outer{i}.json').read_text()))
    centers = np.fromfile(cache / f'center{i}.bin', '<f8').reshape(-1, 7)[::50]
    assert np.array_equal(data[:, 0], centers[:, 0])
    base = eph[i].at(ts.tdb_jd(data[:, 0])).xyz.km.T
    outer[i] = (data[:, 0], (data[:, 1:] - centers[:, 1:4] - base) / 149597870.7)


def adjust(target, days, xyz):
    if target in outer:
        dates, offsets = outer[target]
        for axis in range(3):
            xyz[axis] += np.interp(days, dates, offsets[:, axis])


def sample(days, first=None):
    earth = eph[399].at(ts.tt_jd(days))
    dpsi, deps = erfa.nut80(days, 0.)
    rotation = erfa.rx(erfa.obl80(days, 0.) + deps, erfa.pnm80(days, 0.))
    offset = np.interp(days, eop[:, 0], eop[:, 1]) / 3600

    def angles_of(observation, masses):
        vector = observation.apparent(deflectors=masses).xyz.au
        x, y, z = np.einsum('nij,jn->in', rotation, vector)
        return np.degrees(np.arctan2(y, x)), np.degrees(np.arctan2(z, np.hypot(x, y)))

    sun = earth.observe(eph[10])
    slon, slat = angles_of(sun, ())
    radius = np.degrees(np.arcsin(0.00465047 / sun.distance().au))
    values = [(slon + offset) % 360]
    latitudes = [slat]
    distances = [sun.distance().au]
    obliquity = np.degrees(erfa.obl80(days, 0.) + deps) + np.interp(days, eop[:, 0], eop[:, 2]) / 3600
    for body, target in enumerate(targets[1:], 1):
        obs = earth.observe(eph[target])
        adjust(target, obs.t.tdb - obs.light_time, obs.xyz.au)
        base, lat = angles_of(obs, ())
        bent, bent_lat = angles_of(obs, (10,))
        delta = (bent - base + 180) % 360 - 180
        # In solar radii squared. The point-mass correction diverges inside
        # the disc. Omit it there, and isolate the sharp limb from the fit.
        dx = (base - slon + 180) % 360 - 180
        r2 = (dx**2 + (lat - slat)**2) / radius**2
        behind = obs.distance().au > sun.distance().au
        lon = base + np.where(behind & (r2 < 1), 0, delta)
        apparent_lat = np.where(behind & (r2 < 1), lat, bent_lat)
        if first is not None:
            # Fit two smooth polynomials instead of fitting a pole. Near the
            # limb delta behaves like dx/r2. Reconstruct its ratio at lookup.
            near = ((r2 < 400) & behind).reshape(-1, n).any(axis=1)
            for i in np.flatnonzero(near):
                span = slice(i * n, (i + 1) * n)
                den = r2[span] @ basis[:, :7]
                num = (delta[span] * 3600 * r2[span]) @ basis[:, :7]
                lat_num = ((bent_lat - lat)[span] * 3600 * r2[span]) @ basis[:, :7]
                special.append([body * (blocks + 1) + first + int(i),
                                *np.rint(np.r_[den, num, lat_num] * 10000).astype(int).tolist()])
                lon[span] = base[span]
                apparent_lat[span] = lat[span]
        latitudes.append(apparent_lat)
        distances.append(obs.distance().au)
        values.append((lon + offset) % 360)
    # Factor the shared nutation out before quantization.
    common = np.degrees(dpsi) + offset
    return np.vstack([np.array(values) - common, latitudes, distances, obliquity, common])


# Interpolate on Chebyshev roots. Unwrap each arc before fitting across Aries.
width, n, overlap = 16, 18, 0.5
blocks = int(np.ceil((end - start) / width))
angles = np.pi * (np.arange(n) + .5) / n
# Include the preceding arc for the negative TT offset in 1900.
grid = start + width * (np.arange(-1, blocks)[:, None] + 0.5) + (width / 2 + overlap) * np.cos(angles)
basis = np.cos(np.outer(angles, np.arange(n))) * (2 / n)
basis[:, 0] /= 2
chunks = []
first = 0
for batch in np.array_split(grid, 10):
    lon = sample(batch.ravel(), first)
    first += len(batch)
    arcs = lon.reshape(32, -1, n)
    arcs[:10] = np.unwrap(arcs[:10], period=360)
    chunks.append(arcs @ basis)
    print(len(chunks), flush=True)
coeff = np.concatenate(chunks, axis=1)
coeff[:10, :, 0] %= 360
# Per-degree precision preserves small derivatives without overflowing the
# large constant terms. Store the coarse distance origin separately in AU.
scale = np.full((32, n), 3600.0 * 200)
scale[:10] = 3600 * 1500
scale[:10, 2:] = 3600 * 2500
scale[31] = 3600 * 15000
scale[20:30] = 1e8
scale[20:30, 0] = 4e7
scale[21] = 1e10
scale[30] = 3600 * 100
# Reserve extra precision for derivatives near candidate reversals. Only
# the unquantized DE440s fit selects intervals, independently of references.
rates = np.polynomial.chebyshev.chebder(coeff[:10], axis=2)
test = np.polynomial.chebyshev.chebval(np.linspace(-1, 1, 9), rates.transpose(2, 0, 1))
precise = (test.min(axis=2) < .005) & (test.max(axis=2) > -.005)
scaled = coeff * scale[:, None, :]
scaled[:10, :, 1:] *= np.where(precise, 16, 1)[:, :, None]


def encode(scaled, filename):
    assert np.max(np.abs(scaled)) < 2**31 - 1
    packed = np.rint(scaled).astype('<i4')
    # Select a reversible predictor for each plane by mean log residual.
    # Wrap int32 differences in the same way as the JS decoder.
    orders = np.zeros((scaled.shape[0], n), dtype=int)
    best = np.log1p(np.abs(packed.astype(float))).mean(axis=1)
    delta = packed
    for order in range(1, 5):
        delta = np.diff(delta, axis=1, prepend=np.zeros_like(delta[:, :1]))
        cost = np.log1p(np.abs(delta.astype(float))).mean(axis=1)
        better = cost < best
        orders[better] = order
        best[better] = cost[better]
        packed = np.where(better[:, None, :], delta, packed)

    # Store byte planes separately to group similar residuals.
    (cache / filename).write_bytes(packed.transpose(2, 0, 1).copy().view('u1').reshape(n, scaled.shape[0], -1, 4).transpose(0,1,3,2).tobytes())

    return orders.tolist()


orders = encode(scaled, "series.bin")
metadata = dict(overlap=overlap, start=start, end=end, width=width, n=n, blocks=blocks + 1, scale=scale.tolist(), names=names)
metadata['precise'] = np.flatnonzero(precise).tolist()
metadata['orders'] = orders
metadata['special'] = special
metadata['centers'] = json.loads((cache / 'centers.json').read_text())
metadata['leaps'] = ts.leap_dates.tolist()
history = np.arange(start, 2441317.5 + 1)
offsets = ts.ut1_jd(history).delta_t
modern = (history >= 2437665.5) & (history < 2441317.5)
y, m, d, _ = erfa.jd2cal(history[modern], 0.)
offsets[modern] = 32.184 + erfa.dat(y, m, d, 0.)
metadata['historical'] = offsets[::30].round(4).tolist() + [42.184]
(cache / 'series.json').write_text(json.dumps(metadata))

# One holdout per interval, both range endpoints and exact interval boundaries.
rng = np.random.default_rng(440)
random = start + width * (np.arange(blocks) + rng.random(blocks))
days = np.r_[random[random < end], start + width * np.arange(blocks), end]
all_values = sample(days)
lon = (all_values[:10] + all_values[31]) % 360
np.column_stack((days, lon.T)).astype('<f8').tofile(cache / 'holdout.bin')


# Optional geometric heliocentric XYZ in the true ecliptic of date.
# Earth first, then Mercury through Pluto. No apparent light-time or aberration.
def orbits(days):
    times = ts.tt_jd(days)
    sun = eph[10].at(times).xyz.au
    _, deps = erfa.nut80(days, 0.)
    rotation = erfa.rx(erfa.obl80(days, 0.) + deps, erfa.pnm80(days, 0.))
    xyz = []
    for target in [399, *targets[2:]]:
        position = eph[target].at(times).xyz.au - sun
        adjust(target, times.tdb, position)
        xyz.extend(np.einsum('nij,jn->in', rotation, position))
    return np.array(xyz)


xyz = orbits(grid.ravel()).reshape(27, -1, n) @ basis
units = np.full((27, n), 1e9)
units[:, 0] = 4e7
orbit_meta = dict(scale=units.tolist(), orders=encode(xyz * units[:, None, :], 'orbits.bin'))
(cache / 'orbits.json').write_text(json.dumps(orbit_meta))
