"""Optional daily IAU 2006/2000A orientation corrections. Angles stored as 0.1 microarcsecond ticks."""
import numpy as np
import erfa
from pathlib import Path
with Path('data/orientation.bin').open('wb') as out:
    for t in np.array_split(np.arange(2415012.5,2488443.5),20):
        a,b=erfa.nut06a(t,0.)
        eq=erfa.ee06a(t,0.)
        values=np.rint(np.degrees(np.column_stack([a,b,eq]))*3600*1e7)
        assert abs(values).max()<2**31
        out.write(values.astype('<i4').tobytes())
