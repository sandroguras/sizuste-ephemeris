"""Phase 18. Horizons apparent Sun, ERFA rotations and optical refraction."""
import json
from pathlib import Path
import numpy as np
import erfa

def save(name, rows):
    Path('tests/fixtures/'+name+'.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')

data = np.array(json.loads(Path('.cache/events/0.json').read_text()))
times = []
for tt, ra, *_ in data[25:-25:7]:
    ut = tt - 69.184/86400
    gast = np.degrees(erfa.gst06a(ut, 0., tt, 0.)) % 360
    eq = ((gast-ra-360*(ut%1)+180)%360-180)*240
    times.append([ut, gast, eq])
save('solar-time',times)
rotations = []
for i in range(720):
    a, b = np.radians([(i*71.3)%360, (i*37.1)%179-89.5])
    eps = np.radians((-1)**i * (23.3+i/3600))
    da, db = np.radians([(i%29)-14, (i%7)-3])
    r, dr = 0.1+(i%31), (i%9)*.001
    pv = erfa.rxpv(erfa.rx(eps,erfa.ir()),erfa.s2pv(a,b,r,da,db,dr))
    x,y,r1,dx,dy,dr1 = erfa.pv2s(pv)
    meridian, lat = np.radians([(i*111)%360,(i*39)%177-88])
    az, alt = erfa.hd2ae(meridian-a,b,lat)
    rotations.append([[np.degrees(a),np.degrees(b),r,np.degrees(da),np.degrees(db),dr],
                      np.degrees(eps), [np.degrees(x)%360,np.degrees(y),r1,np.degrees(dx),np.degrees(dy),dr1],
                      np.degrees(meridian),np.degrees(lat),np.degrees(az),np.degrees(alt)])
save('rotations',rotations)
refraction=[]
for p,t,h in [(1013.25,15,0),(800,0,1900),(970,28,350)]:
    a,b = erfa.refco(p,t,0.,.57)
    for angle in range(15,90):
        z = np.tan(np.radians(90-angle))
        refraction.append([p,t,h,angle,np.degrees(z*(a+b*z*z))])
save('refraction',refraction)

# Independently bracket ecliptic crossings on the Horizons grid, then
# bisect a ten-point polynomial. Start well away from each crossing.
crossings=[]
for name,body,col in [('sun',0,5),('moon',1,5),('node',1,6)]:
    table=np.array(json.loads(Path(f'.cache/events/{body}.json').read_text()))
    ts=table[:,0]
    v=table[:,col] if col==6 else np.unwrap(table[:,col],period=360)
    step=ts[1]-ts[0]
    hits=np.where(np.diff(np.sign(v) if col==6 else np.floor(v/30))!=0)[0]
    for j in hits:
        if ts[j]<2458852 or ts[j]>2462500:continue
        goal=0 if col==6 else 30*np.floor(v[j+1]/30)
        grid=np.arange(-4,6)
        coeff=np.polynomial.polynomial.polyfit(grid,v[j+grid]-goal,9)
        lo,hi=0.,1.
        for _ in range(42):
            mid=(lo+hi)/2
            if np.polynomial.polynomial.polyval(mid,coeff)*coeff[0]>0:lo=mid
            else:hi=mid
        crossings.append([name,ts[j]-1.25,goal%360,ts[j]+step*mid])
save('crossings',crossings)
# Quantities 2 and 20, apparent equatorial directions and range.
radii=[0,1737.4,2439.7,6051.8,3389.5,69911,58232,25362,24622,1188.3]
def vector(row):
    ra,dec=np.radians(row[1:3])
    return row[3]*np.array([np.cos(ra)*np.cos(dec),np.sin(ra)*np.cos(dec),np.sin(dec)])
def separation(a,b):
    return np.arctan2(np.linalg.norm(np.cross(a,b)),np.dot(a,b))
disk=[]
for i in range(1,10):
    table=np.array(json.loads(Path(f'.cache/events/{i}.json').read_text()))
    for sun in data[30:-30:73]:
        planet=table[np.searchsorted(table[:,0],sun[0])]
        assert planet[0]==sun[0]
        s,p=vector(sun),vector(planet)
        disk.append([sun[0],i,np.degrees(separation(s,p)),np.degrees(separation(s-p,-p)),
                     np.degrees(2*np.arcsin(radii[i]/(planet[3]*149597870.7)))])
save('disks',disk)

# Range-rate zeroes of the Moon. The polynomial is in quarter days.
moon=np.array(json.loads(Path('.cache/events/1.json').read_text()))
rate=moon[:,4]
apsides=[]
for j in np.flatnonzero(rate[:-1]*rate[1:]<0):
    if not 2458852<moon[j,0]<2462500:continue
    grid=np.arange(-4,6)
    poly=np.polynomial.Polynomial.fit(grid,rate[j+grid],9)
    root,=[z.real for z in poly.roots() if abs(z.imag)<1e-8 and 0<z.real<1]
    apsides.append([moon[j,0]-2,moon[j,0]+.25*root,'perigee' if rate[j]<0 else 'apogee'])
save('apsides',apsides)
