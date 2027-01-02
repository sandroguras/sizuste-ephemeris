"""Build fixed J2000 ecliptic states from DE440s. Input files from the planetary lab."""
import sys,json
import numpy as np
import erfa
from pathlib import Path
from skyfield.api import load,load_file

base=Path(sys.argv[1])
dest=Path(sys.argv[2])
dest.mkdir(parents=True,exist_ok=True)
ts=load.timescale(builtin=True)
de=load_file(str(base/'de440s.bsp'))
rotation=erfa.rx(erfa.obl80(2451545.,0.),erfa.ir())
start=2415019.5
end=2488435.5
meta=dict(frame='J2000',start=start,tracks={},centers={})
# A local fit to velocity also resolves frequencies above the daily Nyquist
# limit. Use the measured velocity to choose the alias for each component.
def center(i,count):
    data=np.fromfile(base/f'center{i}.bin','<f8').reshape(-1,7)
    t=data[:,0]-2451545
    p=data[:,1:4]@rotation.T
    v=data[:,4:]@rotation.T*86400
    w=np.hanning(len(t))
    w*=2/w.sum()
    terms=[]
    # Resolve the slowly varying Triton sidebands jointly over the full span.
    if i==8:
        freqs=1.06914+np.arange(-7,8)*2*np.pi/(1.5*len(t))
        phase=t[:,None]*freqs
        cs,sn=np.cos(phase),np.sin(phase)
        a,b=np.split(np.linalg.lstsq(np.hstack([cs,sn]),p,rcond=None)[0],2)
        p-=cs@a+sn@b
        v-=(cs*freqs)@b-(sn*freqs)@a
        terms.extend([[f,*x,*y] for f,x,y in zip(freqs,a,b)])
    for _ in range(count):
        z=w[:,None]*v
        fft=np.fft.rfft(z,axis=0)
        peak=np.argmax(np.sum(abs(fft)**2,axis=1)[2:])+2
        omega=initial=2*np.pi*peak/len(t)
        for _ in range(4):
            ph=np.exp(-1j*omega*t)
            f=ph@z
            df=(-1j*t*ph)@z
            ddf=(-(t*t)*ph)@z
            step=np.vdot(f,df).real/(np.vdot(df,df)+np.vdot(f,ddf)).real
            omega=np.clip(omega-np.clip(step,-2/len(t),2/len(t)),initial-np.pi/len(t),initial+np.pi/len(t))
        ph=np.exp(-1j*omega*t)*w
        a,b=ph@p,ph@v
        true=np.vdot(a,b).imag/np.vdot(a,a).real
        alias=round((true-omega)/(2*np.pi))
        omega+=2*np.pi*alias
        a*=(-1)**alias
        wave=np.exp(1j*omega*t)[:,None]*a
        p-=wave.real
        v-=(1j*omega*wave).real
        terms.append([omega,*a.real,*(-a.imag)])
    print(i,'rms km/day',np.sqrt(np.mean(v*v)),flush=True)
    return dict(mean=p.mean(axis=0).tolist(),terms=terms)

from tracks45 import systems, pack
outer = systems(base, Path('.cache/lab'))
with (dest/'orbits.bin').open('wb') as out:
    for body,width,n in [(14,18,20),(2,20,22),(3,44,15),(4,48,16),(5,96,14),(6,96,14),(7,96,14),(8,96,14),(9,96,14)]:
        if body in outer:
            pack(out, meta, rotation, body, outer[body])
            continue
        target={2:199,3:299,14:399}.get(body,body)
        blocks=int(np.ceil((end-start)/width))
        # Split Julian dates avoid rounding sub-day Chebyshev node times.
        theta=np.pi*(np.arange(n)+.5)/n
        grid=start+width*(np.arange(blocks)[:,None]+.5)
        offset=(width/2+1)*np.cos(theta)
        t=ts.tdb_jd(np.broadcast_to(grid,(blocks,n)).ravel(),np.tile(offset,blocks))
        xyz=de[target].at(t).xyz.km-de[10].at(t).xyz.km
        basis=np.cos(np.outer(theta,np.arange(n)))*(2/n)
        basis[:,0]*=.5
        coeff=(rotation@xyz).reshape(3,blocks,n)@basis
        # Signed little-endian byte planes by order, at 0.1 mm resolution.
        packed=np.rint(coeff*1e7).astype('<i8')
        sizes=[]
        pos=out.tell()
        for k in range(n):
            plane=packed[:,:,k].copy()
            count=(int(np.max(abs(plane))).bit_length()+8)//8
            sizes.append(count)
            out.write(plane.view('u1').reshape(-1,8)[:,:count].T.copy().tobytes())
        meta['tracks'][body]=dict(width=width,n=n,blocks=blocks,sizes=sizes,offset=pos)
        print(body,out.tell()-pos,flush=True)
    # Daily IAU 1980 longitude nutation for the public moving-frame API.
    meta['nutationOffset']=out.tell()
    days=np.arange(2415012.5,2488443.5)
    dp=erfa.nut80(days,0.)[0]
    out.write(np.rint(np.degrees(dp)*3600*1e6).astype('<i4').tobytes())
for i,n in [(5,72),(6,72),(7,42),(8,60),(9,42)]:
    meta['centers'][i]=center(i,n)
    if i == 7:
        from uranus46 import refine
        prior = json.loads(Path("tests/fixtures/uranus45.json").read_text())
        meta['centers'][i] = refine(prior, rotation, Path(".cache/lab"))
    if i == 8:
        from outer45 import refit
        meta['centers'][i] = refit(meta['centers'][i], np.fromfile(base/f'center{i}.bin', '<f8').reshape(-1, 7), rotation, i, Path(".cache/lab"))
    if i in (5, 6, 9):
        from saturn43 import refit
        meta['centers'][i] = refit(meta['centers'][i], np.fromfile(base/f'center{i}.bin', '<f8').reshape(-1, 7), rotation, i)
(dest/'orbits.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
