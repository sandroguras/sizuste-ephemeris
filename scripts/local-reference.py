"""Geometric contacts at five sites, independent Horizons grid and ERFA stars."""
import json
from pathlib import Path
import numpy as np
import erfa
root=Path('tests/fixtures')
stars=json.loads(Path('data/stars.json').read_text())
catalog={r['name']:r for r in stars.values()}
def apparent(name,times,motion=True):
    row=catalog[name]
    ra,dec=np.radians([row['ra'],row['dec']])
    factor=np.radians(1/3600000) if motion else 0
    a,b,eo=erfa.atci13(ra,dec,row['pmRa']*factor/np.cos(dec),row['pmDec']*factor,
                      row['parallax']/1000,row['radialVelocity'] if motion else 0,times,0.)
    return (a-eo)%(2*np.pi),b
tables=[np.array(json.loads(Path(f'.cache/events/{i}.json').read_text())) for i in range(10)]
radii=[0,1737.4,2439.7,6051.8,3389.5,69911,58232,25362,24622,1188.3]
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
rad=np.radians
rows=[]
events=[r[:2] for r in json.loads((root/'events.json').read_text())['occultations']]
events.extend(r for r in json.loads((root/'stellar-occultations.json').read_text()) if 2458849.5<=r[1]<2462502.5)
for target in sorted(set(r[0] for r in events),key=str):
    seeds=np.array([t for k,t in events if k==target])-69.184/86400
    seed=np.repeat(seeds,5)
    lat,lon=rad(np.tile([[35,-90],[-34,151],[0,0],[64,-22],[28,77]],(len(seeds),1))).T
    def gap(ut,idx):
        tt=ut+69.184/86400
        theta=erfa.gst06a(ut,0.,tt,0.)+lon[idx]
        site=erfa.gd2gc(1,theta,lat[idx],0.)/1000
        m=vector(1,tt)-site
        r=np.arcsin(1737.4/np.linalg.norm(m,axis=1))
        if isinstance(target,str):
            p=erfa.s2c(*apparent(target,tt))
        else:
            p=vector(target,tt)-site
            r+=np.arcsin(radii[target]/np.linalg.norm(p,axis=1))
        return erfa.sepp(m,p)-r
    idx=np.arange(len(seed))
    a,b=seed-.18,seed+.18
    assert (gap(a,idx)>0).all() and (gap(b,idx)>0).all()
    for _ in range(32):
        u,v=(2*a+b)/3,(a+2*b)/3
        left=gap(u,idx)<gap(v,idx)
        a,b=np.where(left,a,u),np.where(left,v,b)
    peak=(a+b)/2
    hit=np.where(gap(peak,idx)<0)[0]
    contacts=[[] for _ in seed]
    if len(hit):
        for sign in [-1,1]:
            a,b=peak[hit],seed[hit]+sign*.18
            for _ in range(30):
                mid=(a+b)/2
                inside=gap(mid,hit)<0
                a,b=np.where(inside,mid,a),np.where(inside,b,mid)
            for i,t in zip(hit,(a+b)/2):
                contacts[i].append(t)
    rows.extend([target,t,round(x),round(y),c] for t,x,y,c in zip(seed,np.degrees(lat),np.degrees(lon),contacts))
(root/'local-occultations.json').write_text(json.dumps(rows,separators=(',',':'))+'\n')

# Rise/set sectors with fixed atmospheric offset and smooth apparent discs.
timed=[]
radii[0]=695700
for i in range(10):
    for j in range(12):
        t=2458860.125+j*299.37+i*1.72
        lat=(j*13+i*23)%111-55
        lon=(j*37+i*11)%359-179
        def heights(ut):
            tt=ut+69.184/86400
            theta=erfa.gst06a(ut,0.,tt,0.)+rad(lon)
            m=vector(i,tt)-erfa.gd2gc(1,theta,rad(lat),0.)/1000
            alt=90-np.degrees(erfa.sepp(m,erfa.s2c(theta,rad(lat))))
            edge=alt+np.degrees(np.arcsin(radii[i]/np.linalg.norm(m,axis=1)))
            return np.array([alt,alt+34/60,edge,edge+34/60])
        grid=t+np.arange(-120,121)/96
        h=heights(grid)
        for k,y in enumerate(h):
            idx=np.flatnonzero(y[1:]*y[:-1]<0)
            if not (np.any(idx<120) and np.any(idx>=120)):
                continue
            pair=np.array([idx[idx<120][-1],idx[idx>=120][0]])
            a,b=grid[pair],grid[pair+1]
            for _ in range(26):
                mid=(a+b)/2
                before=heights(mid)[k]*y[pair]>0
                a,b=np.where(before,mid,a),np.where(before,b,mid)
            start,end=(a+b)/2
            value=(1 if y[120]>0 else 19)+18*(t-start)/(end-start)
            timed.append([t,i,lat,lon,k+2,value])
(root/'timed-sectors.json').write_text(json.dumps(timed,separators=(',',':'))+'\n')
