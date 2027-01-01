"""Generate optional star data and independent validation fixtures. See data/STARS.md."""
import csv
import json
from pathlib import Path
import sys
import numpy as np
import erfa
from skyfield.api import load, load_file

stars = {}
with open(sys.argv[1]) as f:
    for row in csv.DictReader(f):
        if row['id']=='0' or not row['mag'] or not (row['proper'] or float(row['mag'])<=3.5):
            continue
        d = float(row['dist'])
        key = 'HYG'+row['id']
        stars[key] = dict(name=row['proper'] or row['bf'].strip() or key, mag=float(row['mag']),
                          ra=float(np.degrees(float(row['rarad']))), dec=float(np.degrees(float(row['decrad']))),
                          pmRa=float(row['pmra'] or 0), pmDec=float(row['pmdec'] or 0),
                          parallax=1000/d if 0<d<100000 else 0, radialVelocity=float(row['rv'] or 0))
print('catalog',len(stars),flush=True)
def save(file,obj):
    Path(file).write_text(json.dumps(obj,separators=(',',':'),allow_nan=False)+'\n')
save('data/stars.json',stars)
ts=load.timescale(builtin=True)
de=load_file(sys.argv[2])
# Transform the star to the lunar model's frame only for shadow geometry.
eop=np.array([(float(line[7:15])+2400000.5,float(line[97:106])/1000,float(line[116:125])/1000)
              for line in Path(sys.argv[3]).read_text().splitlines() if line[97:106].strip()])
eop[:,1]=np.convolve(np.pad(eop[:,1],3,mode='edge'),np.ones(7)/7,mode='valid')
with open('data/stellar.bin','wb') as f:
    for block in np.array_split(np.arange(2415012.5,2488443.5),20):
        t=ts.tt_jd(block)
        earth=de[399].at(t)
        sun=de[10].at(t)
        rot=erfa.pnm06a(block,0.)
        skew=(rot-np.swapaxes(rot,1,2))/2
        eps=erfa.obl06(block,0.)+erfa.nut06a(block,0.)[1]
        eps80=erfa.obl80(block,0.)+erfa.nut80(block,0.)[1]
        dx,dy=[np.radians(np.interp(block,eop[:,0],eop[:,i])/3600) for i in (1,2)]
        lunar=erfa.rx(-eps80-dy,erfa.rz(-dx,erfa.rx(eps80,erfa.pnm80(block,0.))))
        delta=lunar@np.swapaxes(rot,1,2)
        values=np.column_stack([earth.xyz.au.T*1e9,earth.velocity.au_per_d.T/173.1446326846693*1e13,
                                (earth.xyz.au-sun.xyz.au).T*1e9,
                                skew[:,2,1]*5e10,skew[:,0,2]*5e10,skew[:,1,0]*5e10,eps*4e9,delta[:,2,1]*1e13,delta[:,0,2]*1e13,delta[:,1,0]*1e13])
        assert np.max(abs(values))<2**31
        f.write(np.rint(values).astype('<i4').tobytes())

targets=['Aldebaran','Regulus','Spica','Antares','Vega','Sirius','Proxima Centauri',"Barnard's Star",'Polaris','Altair','Arcturus','Capella','Fomalhaut','Betelgeuse','Rigel','Deneb']
catalog={r['name']:r for r in stars.values()}
def apparent(name,times,motion=True):
    row=catalog[name]
    ra,dec=np.radians([row['ra'],row['dec']])
    factor=np.radians(1/3600000) if motion else 0
    a,b,eo=erfa.atci13(ra,dec,row['pmRa']*factor/np.cos(dec),row['pmDec']*factor,
                      row['parallax']/1000,row['radialVelocity'] if motion else 0,times,0.)
    return (a-eo)%(2*np.pi),b
dates=2451545+np.arange(-99,100,9)*365.25+0.1234
samples=[]
for name in targets:
    a,b=apparent(name,dates)
    c,d=apparent(name,dates,False)
    samples.extend([name,float(t),*map(float,np.degrees([x,y,u,v]))] for t,x,y,u,v in zip(dates,a,b,c,d))
save('tests/fixtures/stellar.json',samples)
# Independent greatest global stellar occultations from apparent DE440s Moon and ERFA star directions.
def geometry(name,days):
    t=ts.tt_jd(days)
    moon=de[399].at(t).observe(de[301]).apparent().xyz.km.T
    a,b=apparent(name,days)
    direction=np.column_stack([np.cos(b)*np.cos(a),np.cos(b)*np.sin(a),np.sin(b)])
    m=np.einsum('ijk,ik->ij',erfa.pnm06a(days,0.),moon)
    dot=(m*direction).sum(axis=1)
    off=m-direction*dot[:,None]
    d2=(off*off).sum(axis=1)
    radius=6378.137*np.sqrt(1-(1-(1-1/298.257223563)**2)*off[:,2]**2/d2)
    return d2,np.sqrt(d2)-radius-1737.4,dot
occ=[]
for name in targets[:4]:
    grid=np.arange(2451544.5-1,2462502.5+2,1.)
    dist,_,front=geometry(name,grid)
    peaks=grid[1:-1][(dist[1:-1]<dist[:-2])&(dist[1:-1]<dist[2:])&(front[1:-1]>0)]
    for h in [.5,.1,.01,.001,.0001]:
        l,m,r=[geometry(name,peaks+x)[0] for x in (-h,0,h)]
        peaks+=h*(l-r)/(2*(l+r-2*m))
    margin=geometry(name,peaks)[1]
    print(name,'nearest edge (km)',np.min(abs(margin)),flush=True)
    occ.extend([name,float(x)] for x,g in zip(peaks,margin) if g<0 and 2451544.5<=x<2462502.5)
save('tests/fixtures/stellar-occultations.json',occ)
print('reference',len(samples),len(occ))
