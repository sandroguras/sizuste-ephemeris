# SPDX-License-Identifier: GPL-3.0-only
"""Global lunar occultations from independently sampled Horizons apparent vectors."""
import json
import sys
from pathlib import Path
import numpy as np
from skyfield.api import load

ts = load.timescale(builtin=True)
radii = [0, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]
a = 6378.137
b = a*(1-1/298.257223563)
weights = np.array([1., 1., (a/b)**2])


def dot(x, y):
    return (x*y).sum(axis=1)


def source(path, body):
    data = np.asarray(json.loads(Path(path, f'{body}.json').read_text()))
    t, ra, dec, distance = data[:, :4].T
    step = t[1]-t[0]
    assert np.all(np.diff(t) == step)
    ra, dec = np.radians(ra), np.radians(dec)
    xyz = (149597870.7*distance*np.array([np.cos(dec)*np.cos(ra),
                                         np.cos(dec)*np.sin(ra), np.sin(dec)])).T

    def sample(jd):
        pos = (jd-t[0])/step
        base = np.floor(pos).astype(int)-4
        assert min(base) >= 0 and max(base)+9 < len(t)
        u = pos-base
        result = np.zeros((len(pos), 3))
        for j in range(10):
            w = np.ones_like(pos)
            for k in range(10):
                if j != k:
                    w *= (u-k)/(j-k)
            result += xyz[base+j]*w[:, None]
        return result
    return sample


def axis(t):
    m = moon(t)
    u = m-planet(t)
    length = np.linalg.norm(u, axis=1)
    n = u/length[:, None]
    s = -dot(n, m)
    return m+s[:, None]*n, n, s, (radii[1]+radii[body])/length


def gap(t):
    # Maximize the separating plane clearance over tangent planes to the outer cone.
    p, n, s, sine = axis(t)
    d = np.linalg.norm(p, axis=1)
    e = p/d[:, None]
    z, w = e[:, 2], np.cross(n, e)[:, 2]
    cosine = np.sqrt(1-sine**2)

    def at(angle):
        nz = (z*np.cos(angle)+w*np.sin(angle))*cosine+n[:, 2]*sine
        return d*cosine*np.cos(angle)-s*sine-radii[1]-np.sqrt(a*a+(b*b-a*a)*nz**2)

    angle = np.zeros_like(d)
    for h in (.02, .001, .0001):
        left, mid, right = at(angle-h), at(angle), at(angle+h)
        angle += h*(left-right)/(2*(left+right-2*mid))
    return at(angle)


def centers(t):
    p, n, _, _ = axis(t)
    A, B, C = dot(n*weights, n), dot(n*weights, p), dot(p*weights, p)-a*a
    disc = B**2-A*C
    x, y, z = (p+n*((-B-np.sqrt(np.maximum(0, disc)))/A)[:, None]).T
    lat = np.degrees(np.arctan2(z*weights[2], np.hypot(x, y)))
    lon = (np.degrees(np.arctan2(y, x))-ts.tt_jd(t).gast*15+180)%360-180
    return [[float(u), float(v)] if det >= 0 else None for u,v,det in zip(lat,lon,disc)]


result = []
for path, start, end in [('.cache/events2010', 2455197.5, 2458849.5),
                         ('.cache/events', 2458849.5, 2462502.5)]:
    moon = source(path, 1)
    for body in range(2, 10):
        planet = source(path, body)
        # Scan six-hourly axis distance minima independently of longitude crossings.
        grid = np.arange(start-1, end+1, .25)
        p, n, s, _ = axis(grid)
        d = dot(p,p)
        t = grid[1:-1][(d[1:-1]<d[:-2]) & (d[1:-1]<=d[2:]) & (s[1:-1]>0)]
        for h in (.05, .005, .0005, .00005):
            v = axis(np.concatenate([t-h,t,t+h]))[0]
            l,m,r = dot(v,v).reshape(3,-1)
            t += h*(l-r)/(2*(l+r-2*m))
        t = t[(t>=start)&(t<end)&(gap(t)<0)]
        if not len(t):
            continue
        inside = np.tile(t, 2)
        outside = inside+np.repeat([-.35,.35],len(t))
        assert (gap(outside)>0).all()
        for _ in range(33):
            trial = (inside+outside)/2
            hit = gap(trial)<0
            inside = np.where(hit,trial,inside)
            outside = np.where(hit,outside,trial)
        for peak, (begin, finish), center in zip(t,inside.reshape(2,-1).T,centers(t)):
            result.append([body, float(peak), float(begin), float(finish), center])
print(len(result),sum(r[4] is not None for r in result))
Path('tests/fixtures/global41.json').write_text(json.dumps(result,allow_nan=False,indent=2)+'\n')

# Optional post-build test. Reproject each returned geographic limit with
# Horizons directions and a separate WGS84 observer, then measure disk gap.
if '--limits' in sys.argv:
    import subprocess

    probe = """
    import {occultationWhereTT} from './index.mjs';
    import rows from './tests/fixtures/global41.json' with {type:'json'};
    console.log(JSON.stringify(rows.map(([id,t])=>occultationWhereTT(t,id).boundary)));
    """
    limits = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', probe]))
    assert len(limits) == len(result)
    errors = []
    for path, early in [('.cache/events2010', True), ('.cache/events', False)]:
        moon = source(path, 1)
        for body in range(2, 10):
            planet = source(path, body)
            points = [(row[1], pt['lat'], pt['lon']) for row, rays in zip(result, limits)
                      if row[0] == body and (row[1] < 2458849.5) == early for pt in rays if pt]
            if not points:
                continue
            t, lat, lon = np.array(points).T
            unique, indices = np.unique(t, return_inverse=True)
            phi = np.radians(lat)
            theta = np.radians(lon+15*ts.tt_jd(unique).gast[indices])
            N = a/np.hypot(np.cos(phi), b/a*np.sin(phi))
            observer = np.array([N*np.cos(phi)*np.cos(theta), N*np.cos(phi)*np.sin(theta),
                                 N*(b/a)**2*np.sin(phi)]).T
            m, p = moon(unique)[indices]-observer, planet(unique)[indices]-observer
            separation = np.arctan2(np.linalg.norm(np.cross(m, p), axis=1), dot(m, p))
            edge = np.arcsin(radii[1]/np.linalg.norm(m, axis=1))+np.arcsin(radii[body]/np.linalg.norm(p, axis=1))
            errors.extend(np.abs(np.degrees(separation-edge)*3600))
    assert len(errors)>10000 and max(errors)<1
    report = dict(count=len(errors), units='arcseconds', median=float(np.median(errors)),
                  p95=float(np.percentile(errors, 95)), maximum=float(max(errors)))
    print(report)
    Path('benchmarks/limits41.json').write_text(json.dumps(report, indent=2)+'\n')
