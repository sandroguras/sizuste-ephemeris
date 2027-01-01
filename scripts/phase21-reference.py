"""Independent Horizons angular elements and DE440s lunar contacts in TT."""
import json
import sys
from pathlib import Path
import numpy as np
from skyfield.api import load, load_file

root=Path('tests/fixtures')
def save(name,data):
    (root/name).write_text(json.dumps(data,separators=(',',':'),allow_nan=False)+'\n')
ts=load.timescale(builtin=True)
angles=[]
for target,id in zip([199,299,399,499,599,699,799,899,999],[2,3,14,4,5,6,7,8,9]):
    data=np.loadtxt(f'.cache/lab/angles-{target}.txt',delimiter=',',usecols=[0,5,6,10,9,3,12,13,2,4])
    for row in data:
        angles.append([float(ts.tdb_jd(row[0]).tt),id,*row[1:]])
save('angles.json',angles)

kernel=load_file(sys.argv[1])
peak=np.array([x[3] for x in json.loads((root/'eclipses.json').read_text())['lunar']])
R=6378.137
radius=R*(1-0.5/298.257223563+1/85)
moon=R*.2725076
def gaps(days):
    earth=kernel['earth'].at(ts.tt_jd(days))
    s,m=[earth.observe(kernel[b]).apparent().xyz.km.T for b in ('sun','moon')]
    d=np.linalg.norm(s,axis=1)
    offset=np.linalg.norm(np.cross(s,m),axis=1)/d
    ratio=-np.sum(m*s,axis=1)/d**2
    assert np.all(ratio>0)
    p=offset-radius-ratio*(696000+radius)
    u=offset-radius+ratio*(696000-radius)
    return np.array([p-moon,u-moon,u+moon])
out=[dict(peak=t) for t in peak]
for k,mask in enumerate(gaps(peak)<0):
    for sign,label in [(-1,['p1','u1','u2'][k]),(1,['p4','u4','u3'][k])]:
        a=peak[mask]
        b=a+.22*sign
        assert np.all(gaps(b)[k]>0)
        for _ in range(30):
            mid=(a+b)/2
            inside=gaps(mid)[k]<0
            a,b=np.where(inside,mid,a),np.where(inside,b,mid)
        for i,t in zip(np.where(mask)[0],(a+b)/2):
            out[i][label]=t
save('lunar-contacts.json',out)

# Independent ERFA topocentric altitude, 2020–29 at fixed TT-UT of 69.184s.
import erfa
sites=[]
for row in out:
    if not 2458849.5<=row['peak']<2462502.5:
        continue
    for lat,lon in [(35,-90),(-34,151),(0,0),(64,-22),(28,77)]:
        for k,t in row.items():
            sites.append([row['peak'],lat,lon,k,t])
t,lat,lon=[np.array([r[j] for r in sites]) for j in (4,1,2)]
ut=t-69.184/86400
theta=erfa.gst06a(ut,0.,t,0.)+np.radians(lon)
phi=np.radians(lat)
epoch=ts.tt_jd(t)
m=kernel['earth'].at(epoch).observe(kernel['moon']).apparent().xyz.km.T
v=erfa.rxp(erfa.pnm06a(t,0.),m)-erfa.gd2gc(1,theta,phi,0.)/1000
alt=np.degrees(np.pi/2-erfa.sepp(v,erfa.s2c(theta,phi)))
edge=alt+np.degrees(np.arcsin(1737.4/np.linalg.norm(v,axis=1)))+34/60
save('lunar-sites.json',[r+[a,bool(e>=0)] for r,a,e in zip(sites,alt,edge)])
