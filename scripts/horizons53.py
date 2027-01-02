# SPDX-License-Identifier: GPL-3.0-only
"""Cached JPL Horizons client. Every response is stored with its full header under .cache/history53/horizons."""
from hashlib import sha256
import json
from pathlib import Path
import time
import urllib.error
import urllib.request

import numpy as np

CACHE = Path(__file__).resolve().parents[1] / '.cache/history53/horizons'
API = 'https://ssd.jpl.nasa.gov/api/horizons_file.api'
LIMIT = 3000


def _post(query):
    """Return the text of one batch request, from the cache when possible."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / (sha256(query.encode()).hexdigest()[:24] + '.txt')
    if path.exists():
        return path.read_text()
    edge = 'sizuste53boundary'
    body = (f'--{edge}\r\nContent-Disposition: form-data; name="format"\r\n\r\njson\r\n'
            f'--{edge}\r\nContent-Disposition: form-data; name="input"; filename="input.txt"\r\n'
            f'Content-Type: text/plain\r\n\r\n{query}\r\n--{edge}--\r\n').encode()
    for attempt in range(5):
        try:
            request = urllib.request.Request(API, body, {'Content-Type': f'multipart/form-data; boundary={edge}'})
            with urllib.request.urlopen(request, timeout=240) as response:
                result = json.loads(response.read())
            text = result.get('result') or ''
            if '$$SOE' not in text:
                raise ValueError(result.get('error') or text[:800])
            path.with_suffix('.tmp').write_text(text)
            path.with_suffix('.tmp').rename(path)
            return text
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            if attempt == 4:
                raise
            print('retry', error, flush=True)
            time.sleep(4 * (attempt + 1))


def _table(query, target, center, dates):
    text = _post(query)
    header, rest = text.split('$$SOE')
    names = [s for s in header.splitlines() if 'body name:' in s]
    if f'({target})' not in names[0] or f'({center})' not in names[1]:
        raise ValueError(names)
    rows = [[x.strip() for x in s.split(',')] for s in rest.split('$$EOE')[0].strip().splitlines()]
    if len(rows) != len(dates):
        raise ValueError(f'{len(rows)} rows, expected {len(dates)}')
    got = np.array([float(r[0]) for r in rows])
    np.testing.assert_allclose(got, dates, rtol=0, atol=1e-7)
    return names[0].split('{')[-1].strip(' }'), rows


def observer(target, dates, quantities='31', columns=2):
    """Geocentric observer table at TT dates. Returns the last numeric columns as an array."""
    dates = np.asarray(dates, float)
    if len(dates) > LIMIT:
        return np.vstack([observer(target, c, quantities, columns)
                          for c in np.array_split(dates, -(-len(dates) // LIMIT))])
    query = '\n'.join(['!$$SOF', f"COMMAND='{target}'", "OBJ_DATA='NO'", "EPHEM_TYPE='OBSERVER'",
                       "CENTER='500@399'", "TIME_TYPE='TT'", f"QUANTITIES='{quantities}'", "ANG_FORMAT='DEG'",
                       "EXTRA_PREC='YES'", "CSV_FORMAT='YES'", "CAL_FORMAT='JD'",
                       'TLIST=' + '\n'.join(f"'{d:.9f}'" for d in dates)]) + '\n'
    _, rows = _table(query, target, 399, dates)
    return np.array([[float(x) for x in r if x][-columns:] for r in rows])


def observer_range(target, first, count, days):
    """Longitudes on a uniform TT grid with a whole number of days per step."""
    dates = first + days * np.arange(count)
    query = '\n'.join(['!$$SOF', f"COMMAND='{target}'", "OBJ_DATA='NO'", "EPHEM_TYPE='OBSERVER'",
                       "CENTER='500@399'", "TIME_TYPE='TT'", "QUANTITIES='31'", "ANG_FORMAT='DEG'",
                       "EXTRA_PREC='YES'", "CSV_FORMAT='YES'", "CAL_FORMAT='JD'", f"START_TIME='JD{first}'",
                       f"STOP_TIME='JD{dates[-1] + .01}'", f"STEP_SIZE='{days} d'"]) + '\n'
    _, rows = _table(query, target, 399, dates)
    return dates, np.array([[float(x) for x in r if x][-2] for r in rows])
