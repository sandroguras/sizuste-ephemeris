"""Separate close-in Horizons samples for testing the half-day interpolator."""
import json
from pathlib import Path
import numpy as np
import erfa

path=Path('tests/fixtures')
cases=json.loads((path/'local-solar.json').read_text())
times=sorted(t for *_,roots in cases for t in roots)
tables=[np.array(json.loads(Path(f'.cache/contact-{i}.json').read_text())) for i in range(2)]
for seed,lat,lon,roots in cases:
    for j,root in enumerate(roots):
        k=times.index(root)*2
        def gap(ut):
            tt=ut+69.184/86400
            theta=erfa.gst06a(ut,0.,tt,0.)+np.radians(lon)
            site=erfa.gd2gc(1,theta,np.radians(lat),0.)/1000
            def vector(data):
                a,b=data[k:k+2,:4]
                assert a[0]<tt<b[0]
                _,ra,dec,r=a+(b-a)*((tt-a[0])/(b[0]-a[0]))
                return erfa.s2c(*np.radians([ra,dec]))*r*149597870.7-site
            s,m=map(vector,tables)
            rs=np.arcsin(695700/np.linalg.norm(s))
            rm=np.arcsin(1737.4/np.linalg.norm(m))
            return erfa.sepp(s,m)-(rs+rm if j in (0,len(roots)-1) else abs(rs-rm))
        lo,hi=root-.2/86400,root+.2/86400
        sign=gap(lo)
        assert sign*gap(hi)<0
        for _ in range(16):
            mid=(lo+hi)/2
            if gap(mid)*sign>0:
                lo=mid
            else:
                hi=mid
        roots[j]=(lo+hi)/2
(path/'direct-solar.json').write_text(json.dumps(cases,separators=(',',':'))+'\n')
