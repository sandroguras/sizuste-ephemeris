"""Reference geometry from Horizons quantities 2/20/31 and geometric vectors."""
import json
from pathlib import Path
import numpy as np
import erfa
from skyfield.api import load

def save(name,rows):
    Path('tests/fixtures/'+name+'.json').write_text(json.dumps(rows,separators=(',',':'),allow_nan=False)+'\n')

deg=np.degrees
rad=np.radians
ts=load.timescale(builtin=True)
tables=[np.array(json.loads(Path(f'.cache/events/{i}.json').read_text())) for i in range(10)]
sectors=[]
for i,data in enumerate(tables):
    for j,row in enumerate(data[40:-40:100 if i!=1 else 200]):
        t,ra,dec,_,_,lon,_=row
        ut=t-69.184/86400
        lat=(j*13+i*23)%121-60
        east=(j*37+i*11)%359-179
        theta=erfa.gst06a(ut,0.,t,0.)+rad(east)
        eps=erfa.obl06(t,0.)+erfa.nut06a(t,0.)[1]
        for method in (0,1):
            a,b=rad(ra),rad(dec)
            if method:
                a,b=erfa.c2s(erfa.rxp(erfa.rx(-eps,erfa.ir()),erfa.s2c(rad(lon),0.)))
            length=np.arccos(-np.tan(rad(lat))*np.tan(b))
            h=(theta-a+length)%(2*np.pi)
            result=np.interp(h,[0.,2*length,2*np.pi],[1.,19.,37.])
            sectors.append([ut,i,lat,east,method,result])
save('sectors',sectors)

# Project equator partitions onto the ecliptic; solve SR quartic by
# polynomial roots, independently of the runtime's bisection.
houses=[]
for jd,lat,lon,tt,_,rows in json.loads(Path('tests/fixtures/house-geometry.json').read_text()):
    eps=erfa.obl06(tt,0.)+erfa.nut06a(tt,0.)[1]
    asc=rad(rows['equal'][0])
    a=erfa.c2s(erfa.rxp(erfa.rx(-eps,erfa.ir()),erfa.s2c(asc,0.)))[0]
    eq=a+np.arange(12)*np.pi/6
    carter=deg(np.arctan2(np.sin(eq),np.cos(eps)*np.cos(eq)))%360
    sd=np.array(rows['porphyry'])
    sr=sd.copy()
    for j in (0,3,6,9):
        span=(sd[(j+3)%12]-sd[j])%360
        q=min(span,180-span)
        r,=[x.real for x in np.roots([q,2*q,0,-2*(180-q),q-180]) if abs(x.imag)<1e-9 and x.real>0]
        for cusps,weights in [(sd,[max(30+(span-90)/4,0),max(0,30+(span-90)/2),max(30+(span-90)/4,0)]),
                              (sr,[r,1,r] if span<=90 else [1,r,1])]:
            cusps[j+1:j+3]=(cusps[j]+np.cumsum(weights[:2])*span/sum(weights))%360
    houses.append([jd,lat,lon,carter.tolist(),sd.tolist(),sr.tolist()])
save('partitions',houses)

# J2000 geometric vectors with no derivative of the moving frame.
def orbit_reference(prefix,step,name):
    elements=[]
    mass=[22031.868551,324858.592,42828.375816,126712764.1,37940584.8418,5794556.4,6836527.10058,975.5,398600.435507]
    for i,(id,target) in enumerate(zip([2,3,4,5,6,7,8,9,14],[199,299,499,599,699,799,899,999,399])):
        rows=np.loadtxt(f'.cache/lab/{prefix}-{target}.txt',delimiter=',',usecols=[0,2,3,4,5,6,7])
        mu=(132712440041.279419+mass[i])*86400**2/149597870.7**3
        matrix=erfa.rx(erfa.obl80(2451545.,0.),erfa.ir())
        for row in rows[::step]:
            t=float(ts.tdb_jd(row[0]).tt)
            r=matrix@row[1:4]
            v=matrix@row[4:]
            h=np.cross(r,v)
            energy=v@v/2-mu/np.linalg.norm(r)
            a=-mu/(2*energy)
            e=np.sqrt(1+2*energy*(h@h)/mu**2)
            inc=deg(np.arccos(h[2]/np.linalg.norm(h)))
            elements.append([t,id,a,e,inc])
    save(name,elements)
orbit_reference('orbit',4,'elements')
orbit_reference('offgrid',1,'offgrid')

# Interpolate geocentric apparent equatorial vectors. Subtract a WGS84
# observer at ERFA apparent sidereal time before measuring the two limbs.
for table in tables:
    table[:,1]=np.unwrap(table[:,1],period=360)
def vector(i,tt):
    data=tables[i]
    step=data[1,0]-data[0,0]
    x=(tt-data[0,0])/step
    j=x.astype(int)-4
    result=np.zeros((len(tt),3))
    for k in range(10):
        w=np.ones_like(x)
        for m in range(10):
            if m!=k:w*=(x-j-m)/(k-m)
        result+=data[j+k,1:4]*w[:,None]
    return erfa.s2c(rad(result[:,0]),rad(result[:,1]))*result[:,2,None]*149597870.7
def contacts(seed,lat,lon):
    def gaps(ut):
        tt=ut+69.184/86400
        theta=erfa.gst06a(ut,0.,tt,0.)+rad(lon)
        site=erfa.gd2gc(1,theta,rad(lat),0.)/1000
        s,m=vector(0,tt)-site,vector(1,tt)-site
        rs=np.arcsin(695700/np.linalg.norm(s,axis=1))
        rm=np.arcsin(1737.4/np.linalg.norm(m,axis=1))
        sep=erfa.sepp(s,m)
        return [sep-rs-rm,sep-abs(rs-rm)]
    grid=np.linspace(seed-.35,seed+.35,2201)
    roots=[]
    for k,v in enumerate(gaps(grid)):
        idx=np.flatnonzero(v[:-1]*v[1:]<0)
        if len(idx)==0:continue
        assert len(idx)==2
        lo,hi=grid[idx],grid[idx+1]
        for _ in range(22):
            mid=(lo+hi)/2
            before=gaps(mid)[k]*v[idx]>0
            lo,hi=np.where(before,mid,lo),np.where(before,hi,mid)
        roots.extend(((lo+hi)/2).tolist())
    return sorted(roots)
cases=[]
for seed,sites in [(2460409.25,[(32.78,-96.8),(41.5,-81.69),(45.5,-73.57),(40.71,-74.01),(19.43,-99.13),(30.27,-97.74),(34.05,-118.24),(36.17,-115.14)]),
                   (2460232.25,[(35.08,-106.65),(29.42,-98.49),(45.52,-122.68),(37.77,-122.42),(14.63,-90.51),(20.97,-89.62)]),
                   (2459877.92,[(41.72,44.79),(28.61,77.21),(52.52,13.4),(41.,29.)])]:
    for lat,lon in sites:
        roots=contacts(seed,lat,lon)
        assert len(roots) in (2,4),(seed,lat,roots)
        cases.append([seed,lat,lon,roots])
save('local-solar',cases)
