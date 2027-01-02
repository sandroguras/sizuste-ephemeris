# SPDX-License-Identifier: GPL-3.0-only
"""Fetch only the required segments and dates of public JPL kernels with HTTP range requests.

Output goes to .cache/history53/kernels, one excerpt per source. Existing files are kept.
benchmarks/kernels53.json records the sources and hashes.
"""
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.cache/history53/kernels'
SAT = 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/satellites/'
PLANETS = 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/spk/planets/'
# name: (URL, first date, last date, targets)
SOURCES = {
    'de441-moon': (PLANETS + 'de441_part-1.bsp', '1599/11/01', '1801/07/01', '3,301,399'),
    'jup365': (SAT + 'jup365.bsp', '1600/01/10', '1801/07/01', '5,599'),
    'sat441xl': (SAT + 'sat441xl_part-1.bsp', '1599/11/01', '1801/07/01', '699'),
    'sat441': (SAT + 'sat441.bsp', '1750/01/02', '1801/07/01', '6,699'),
    'ura184': (SAT + 'ura184_part-3.bsp', '1600/01/05', '1801/07/01', '7,799'),
    'ura111xl': (SAT + 'ura111xl-799.bsp', '1599/11/01', '1801/07/01', '799'),
    'nep104': (SAT + 'nep104.bsp', '1600/01/05', '1801/07/01', '8,899'),
    'nep098': (SAT + 'nep098_part-1.bsp', '1800/01/02', '2000/01/01', '8,899'),
    'nep097xl': (SAT + 'nep097xl-899.bsp', '1599/11/01', '1801/07/01', '899'),
    'plu060': (SAT + 'plu060.bsp', '1800/01/03', '1900/01/01', '9,901,999'),
}

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    wanted = sys.argv[1:]  # With names, fetch only those and leave kernels53.json alone.
    for name, (url, start, end, targets) in SOURCES.items():
        if wanted and name not in wanted:
            continue
        path = OUT / (name + '.bsp')
        if not path.exists():
            part = path.with_suffix('.part')
            subprocess.run([sys.executable, '-m', 'jplephem', 'excerpt', '--targets', targets, start, end, url,
                            str(part)], check=True)
            part.rename(path)
        manifest[name] = dict(url=url, start=start, end=end, targets=targets, bytes=path.stat().st_size,
                              sha256=sha256(path.read_bytes()).hexdigest())
        print(name, manifest[name]['bytes'], flush=True)
    if not wanted:
        (ROOT / 'benchmarks/kernels53.json').write_text(json.dumps(manifest, indent=2) + '\n')
