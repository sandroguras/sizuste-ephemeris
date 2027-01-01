"""Reference events using only cached JPL Horizons directions. Requires NumPy."""
import json
from pathlib import Path
import numpy as np

start, end = 2458849.5, 2462502.5
tables = [np.array(json.loads(Path(f'.cache/events/{i}.json').read_text())) for i in range(10)]
radii = [0, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]
for table in tables:
    for col in (1,5):
        table[:,col] = np.unwrap(table[:,col],period=360)

def sample(i, times, cols):
    table = tables[i]
    x = (times-table[0,0])/(table[1,0]-table[0,0])
    base = np.floor(x).astype(int)-4
    assert np.all(base >= 0) and np.all(base+9 < len(table))
    dx = x-base
    result = np.zeros((len(cols),len(x)))
    for k in range(10):
        w = np.ones(len(x))
        for j in range(10):
            if k != j:
                w *= (dx-j)/(k-j)
        result += table[base+k][:,cols].T*w
    return result

def vec(i,t):
    ra,dec,r = sample(i,t,[1,2,3])
    a,b = np.radians([ra,dec])
    return (149597870.7*r*np.array([np.cos(a)*np.cos(b),np.sin(a)*np.cos(b),np.sin(b)])).T

def shadow(i,t):
    m = vec(1,t)
    u = m-vec(i,t)
    length = np.linalg.norm(u,axis=1)
    u /= length[:,None]
    axial = -(m*u).sum(axis=1)
    off = m+axial[:,None]*u
    d = np.linalg.norm(off,axis=1)
    # Ellipsoid support along the impact parameter.
    earth = 6378.137*np.sqrt(1-(1-(1-1/298.257223563)**2)*(off[:,2]/d)**2)
    return d**2,d-earth-radii[1]-(radii[1]+radii[i])*axial/length

def phase(a,b,t):
    return (sample(a,t,[5])[0]-sample(b,t,[5])[0]+180)%360-180

result = dict(conjunctions=[], occultations=[])
grid = np.arange(start-1,end+1.01,.25)
lons = [sample(i,grid,[5])[0] for i in range(10)]
for a in range(10):
    for b in range(a+1,10):
        diff = (lons[a]-lons[b]+180)%360-180
        hits = (diff[:-1]*diff[1:]<=0)&(abs(np.diff(diff))<90)
        t = grid[:-1][hits]+.125
        for _ in range(5):
            t -= phase(a,b,t)*.002/(phase(a,b,t+.001)-phase(a,b,t-.001))
        assert np.all(abs(phase(a,b,t))<1e-6)
        result['conjunctions'].extend([a,b,float(x)] for x in t if start<=x<end)
        if a != 1:
            continue
        for h in [.03,.003,.0003,.00005]:
            l,m,r = [shadow(b,t+dt)[0] for dt in (-h,0,h)]
            t += h*(l-r)/(2*(l+r-2*m))
        gap = shadow(b,t)[1]
        hits = (t >= start) & (t < end) & (gap < 0)
        peaks = t[hits]
        contacts = []
        for sign in (-1, 1):
            inside, outside = peaks, peaks + sign * .35
            assert np.all(shadow(b, outside)[1] > 0)
            for _ in range(26):
                x = (inside + outside) / 2
                mask = shadow(b, x)[1] < 0
                inside = np.where(mask, x, inside)
                outside = np.where(mask, outside, x)
            contacts.append((inside+outside)/2)
        result['occultations'].extend([b, float(x), round(float(g), 3), float(l), float(r)]
                                       for x,g,l,r in zip(peaks,gap[hits],*contacts))
        print(b,'nearest boundary km',np.min(abs(gap)))
print({key:len(rows) for key,rows in result.items()})
Path('.cache/events/coarse.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
