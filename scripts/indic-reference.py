"""Independent ERFA reference angles and JPL Horizons solar/lunar events."""
import numpy as np
import erfa
import json
from pathlib import Path
deg=np.degrees
rad=np.radians
def save(name,rows):
    Path('tests/fixtures/'+name+'.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')
def pa(t):
    return deg(erfa.p06e(t,0.)[12])
def lahiri(t):
    ref=2435553.5
    return 23.25+.658/3600+pa(t)-pa(ref)+deg(erfa.nut06a(t,0.)[0]-erfa.nut06a(ref,0.)[0])
# Unit-vector plane intersections in true equatorial coordinates.
def reference(jd,lat,lon):
    y,m,d,f=erfa.jd2cal(jd,0.)
    tt=jd+(erfa.dat(y,m,d,f)+32.184)/86400
    a=(erfa.gst06a(jd,0.,tt,0.)+rad(lon))%(2*np.pi)
    e=erfa.obl06(tt,0.)+erfa.nut06a(tt,0.)[1]
    pole=np.array([0.,-np.sin(e),np.cos(e)])
    zenith=np.array([np.cos(a)*np.cos(rad(lat)),np.sin(a)*np.cos(rad(lat)),np.sin(rad(lat))])
    def lon_of(p):
        return deg(np.arctan2(p[1]*np.cos(e)+p[2]*np.sin(e),p[0]))%360
    def at_ra(x):
        return lon_of(np.cross([np.sin(x),-np.cos(x),0],-pole))
    mc=at_ra(a)
    rising=np.cross(pole,zenith)
    asc=lon_of(rising)
    ra=np.arctan2(rising[1],rising[0])
    length=(ra-a)%(2*np.pi)
    alpha=a+np.arange(3,15)*np.pi/6
    p=np.array([mc+(asc-mc)%360*i/3 if i<3 else asc+(180-(asc-mc)%360)*(i-3)/3 for i in range(6)])
    porphyry=np.roll(np.r_[p,p+180],9)%360
    alc=np.r_[np.linspace(a,a+length,4),np.linspace(a+length,a+np.pi,4)[1:3]]
    arcs=[at_ra(x) for x in alc]
    topo=[]
    for i in range(6):
        x=a+np.pi*i/6
        z=np.tan(rad(lat))*min(i,6-i)/3
        topo.append(lon_of(np.cross([np.sin(x),-np.cos(x),z],-pole)))
    def opposite(c):
        return np.roll(np.r_[c,np.array(c)+180],9)%360
    result={'equal':asc+30*np.arange(12),'whole-sign':30*(np.floor(asc/30)+np.arange(12)),
      'vehlow':asc-15+30*np.arange(12),'equal-mc':mc+90+30*np.arange(12),'aries':30*np.arange(12),
      'meridian':[at_ra(x) for x in alpha],'morinus':[lon_of([np.cos(x),np.sin(x),0]) for x in alpha],
      'porphyry':porphyry,'sripati':(porphyry-((porphyry-np.roll(porphyry,1))%360)/2),
      'alcabitius':opposite(arcs),'topocentric':opposite(topo)}
    return [jd,lat,lon,tt,lahiri(tt),{k:np.round(np.array(v)%360,10).tolist() for k,v in result.items()}]
save('house-geometry',[reference(2442000.125+i*257.1713,((i*47)%123)-61,((i*73)%358)-179) for i in range(72)])
# Ten-node interpolation of geocentric apparent longitude, quantity 31.
tables=[np.array(json.loads(Path(f'.cache/events/{i}.json').read_text())) for i in (0,1)]
for table in tables:
    table[:,5]=np.unwrap(table[:,5],period=360)
def lon(i,t):
    data=tables[i]
    x=(t-data[0,0])/(data[1,0]-data[0,0])
    k=x.astype(int)-4
    y=np.zeros_like(t)
    for a in range(10):
        w=np.ones_like(t)
        for b in range(10):
            if a!=b:w*=(x-k-b)/(a-b)
        y+=data[k+a,5]*w
    return y
def angles(t):
    s=lon(0,t)
    m=lon(1,t)
    l=lahiri(t)
    return [(m-s)/12,(m-s)/6,(m-l)*27/360,(m+s-2*l)*27/360]
start,end=2460310.5,2460676.5
grid=np.arange(start,end+.125,.25)
result={}
for i,name in enumerate(['tithi','karana','nakshatra','yoga']):
    x=angles(grid)[i]
    idx=np.where(np.diff(np.floor(x))>0)[0]
    target=np.floor(x[idx])+1
    t=grid[idx]+.125
    for _ in range(4):
        t-=(angles(t)[i]-target)*.002/(angles(t+.001)[i]-angles(t-.001)[i])
    assert np.max(np.abs(angles(t)[i]-target))<1e-7
    result[name]=t.tolist()
    print(name,len(t))
save('panchanga',result)
t=np.arange(2458849.625,2462502,7.3125)
save('sidereal',np.column_stack([t,lahiri(t),(lon(0,t)-lahiri(t))%360,(lon(1,t)-lahiri(t))%360]).tolist())
offsets=[]
for date in t[::5]:
    dp=deg(erfa.nut06a(date,0.)[0])
    values={'icrc':lahiri(date)-.658/3600}
    for name,epoch,base in [('fagan-bradley',2433282.42345905,24+2/60+31.36/3600),
                            ('krishnamurti',2415020.5,22.363889),
                            ('j2000',2451545.,0.),('b1950',2433282.42345905,0.)]:
        values[name]=(base+pa(date)-pa(epoch)+dp)%360
    offsets.append([date,values])
save('offsets',offsets)
