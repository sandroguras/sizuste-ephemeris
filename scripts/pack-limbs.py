"""Pack uniform Horizons apparent directions near every possible solar or lunar eclipse."""
import json
from pathlib import Path
import numpy as np
import erfa

def vectors(body):
    rows=np.concatenate([np.array(json.loads(path.read_text())) for path in
                         sorted(Path('.cache').glob(f'limb-{body}-*.json'))])
    assert np.array_equal(rows[:,0],np.arange(2415010.625,2488446,.5))
    return erfa.s2c(*np.radians(rows[:,1:3]).T)*rows[:,3,None]

sun,moon=vectors(10),vectors(301)
for name,axis in [('limbs',sun),('lunar',-sun)]:
    gap=np.degrees(erfa.sepp(axis,moon))
    # Even at 16 degrees/day, the nearest node is at most 4 degrees
    # from conjunction. Include parallax and both apparent radii.
    peaks=np.where((gap[1:-1]<6)&(gap[1:-1]<gap[:-2])&(gap[1:-1]<=gap[2:]))[0]+1
    records=[]
    for i in peaks:
        if i<8 or i+8>=len(gap):
            continue
        # Quadratic minimum of squared separation. A wide margin around
        # the two limb radii plus lunar parallax keeps grazing events.
        a,b,c=gap[i-1:i+2]**2
        if b-(c-a)**2/(8*(a-2*b+c))>2.2**2:
            continue
        records.append(np.r_[2415010.625+i/2,sun[i-8:i+9].flatten(),moon[i-8:i+9].flatten()])
    np.array(records,dtype='<f8').tofile(f'data/{name}.bin')
    print(len(records))
