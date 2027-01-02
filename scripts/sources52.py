# SPDX-License-Identifier: GPL-3.0-only
"""Print size, MD5 and SHA-256 of files, and the observed Delta T table bundled with Skyfield.

python -I scripts/sources52.py [file ...]
"""
import hashlib
import sys
from pathlib import Path

import numpy as np
import skyfield

for name in sys.argv[1:]:
    data = Path(name).read_bytes()
    print(Path(name).name, len(data), hashlib.md5(data).hexdigest(), hashlib.sha256(data).hexdigest())

table = Path(skyfield.__file__).parent / 'data' / 'historic_deltat.npy'
print('skyfield', skyfield.__version__)
print(table.name, hashlib.sha256(table.read_bytes()).hexdigest())
historic = np.load(table)
print('historic', historic.shape, historic[:, 0], historic[:, -1])
