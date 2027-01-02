# SPDX-License-Identifier: GPL-3.0-only
"""Build the Phase 54 Jupiter center and system track. Needs NumPy.

    node scripts/grid50.mjs 5 7               fetches the JPL grids, if missing
    python3 scripts/jupiter54.py pack [DEST]  updates only body 5 in orbits.json and orbits.bin
    python3 scripts/jupiter54.py search       repeats the line search and compares its rates
                                              with jupiter54-rates.json, a few minutes

DEST defaults to data. Nothing here reads a comparison fixture. The center is a sum of 72 lines
fitted to the two-hour offsets from the barycenter. The track is a Chebyshev fit to daily states,
stored as the difference from Uranus, with raw JPL data on both sides. Velocity counts as a
displacement over one day. Units are km, km/day and TDB days from J2000.
"""
import json
import os
import sys
from pathlib import Path
os.environ.setdefault('OPENBLAS_NUM_THREADS', '3')
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '3')
import numpy as np  # noqa: E402  after the thread limits

lab, frozen = Path('.cache/lab'), Path(__file__).with_name('jupiter54-rates.json')
origin, days, parts = 2415003.5, 73440, 12
width, degree, tau = 168, 11, 1
eps = np.deg2rad(84381.448/3600)
C, S = np.cos(eps), np.sin(eps)
R = np.array([[1, 0, 0], [0, C, S], [0, -S, C]])


# ---- Training grids ----

def load(name):
    return np.fromfile(lab/(name+'.bin'), '<f8').reshape(-1, 7)


def ecliptic(a):
    return np.hstack((a[:, 0:3]@R.T, a[:, 3:]@R.T*86400))


def center():
    """Two-hour offsets of Jupiter from its barycenter. The repeated part ends are dropped."""
    grids = [load(f'center50-5-{i}') for i in range(parts)]
    t, y = [g[:, 0] for g in grids], [ecliptic(g[:, 1:]) for g in grids]
    t = np.concatenate([x[:-1] for x in t]+[t[-1][-1:]])
    y = np.concatenate([x[:-1] for x in y]+[y[-1][-1:]])
    assert len(t) == days*12+1 and np.max(abs(t-origin-np.arange(len(t))/12)) < 2e-8
    return origin-2451545+np.arange(len(t))/12, y


def jupiter(offset):
    planet = load('planet50-5')
    assert np.max(abs(planet[:, 0]-origin-np.arange(days+1))) < 2e-8
    return ecliptic(planet[:, 1:])-offset[::12]


def uranus():
    planet = load('planet50-7')
    offset = np.vstack([load(f'center50-7-{i}')[:-1:12] for i in range(parts)]+[load('center50-7-11')[-1:]])
    assert np.max(abs(planet[:, 0]-offset[:, 0])) < 2e-8 and len(planet) == days+1
    return ecliptic(planet[:, 1:]-offset[:, 1:])


# ---- Center ----

def model(t, mean, terms, chunk=4096):
    terms = np.asarray(terms)
    w, a, b = terms[:, 0], terms[:, 1:4], terms[:, 4:7]
    out = np.empty((len(t), 6))
    for i in range(0, len(t), chunk):
        x = np.outer(t[i:i+chunk], w)
        c, s = np.cos(x), np.sin(x)
        out[i:i+chunk, :3] = np.asarray(mean)+c@a+s@b
        out[i:i+chunk, 3:] = (c*w)@b-(s*w)@a
    return out


def report(label, r):
    text = []
    for k, scale, unit in ((0, 1e3, 'm'), (3, 1e6/86400, 'mm/s')):
        e = np.sort(np.linalg.norm(r[:, k:k+3], axis=1))*scale
        text.append(unit+' '+' '.join(f'{e[min(len(e)-1, int(q*len(e)))]:.4f}' for q in (.5, .95, 1)))
    print(label, '|', ' | '.join(text), flush=True)


class Fit:
    """Least squares in the mean and amplitudes, with optional frequency steps."""

    def __init__(self, t, y):
        self.t, self.T = t, np.ptp(t)/2
        self.y = np.column_stack([np.concatenate((y[:, d], tau*y[:, d+3])) for d in range(3)])

    def design(self, w):
        x = np.outer(self.t, w)
        c, s = np.cos(x), np.sin(x)
        n, m = len(self.t), len(w)
        A = np.empty((2*n, 2*m+1))
        A[:n, 0], A[n:, 0] = 1, 0
        A[:n, 1:m+1], A[:n, m+1:] = c, s
        A[n:, 1:m+1], A[n:, m+1:] = -tau*w*s, tau*w*c
        return A

    def solve(self, w, ridge=1e-13):
        A = self.design(w)
        G = A.T@A
        scale = 1/np.sqrt(np.diag(G))
        H = G*scale[:, None]*scale
        H[np.diag_indices_from(H)] += ridge
        inv = np.linalg.inv(np.linalg.cholesky(H))
        P = scale[:, None]*(inv.T@inv)*scale
        x = P@(A.T@self.y)
        r = self.y-A@x
        x += P@(A.T@r)
        r = self.y-A@x
        return A, P, x, r, float(np.sum(r*r))

    def step(self, w, A, P, x, r, damp):
        """One damped Gauss-Newton step in every frequency, amplitudes eliminated."""
        n, m = len(self.t), len(w)
        c, s = A[:n, 1:m+1], A[:n, m+1:]
        u = self.t/self.T
        K, g = np.zeros((m, m)), np.zeros(m)
        for d in range(3):
            a, b = x[1:m+1, d], x[m+1:, d]
            turn = b*c-a*s
            J = np.vstack((u[:, None]*turn, tau*(turn/self.T-u[:, None]*w*(a*c+b*s))))
            X = A.T@J
            K += J.T@J-X.T@(P@X)
            g += J.T@r[:, d]
        scale = 1/np.sqrt(np.maximum(np.diag(K), 1e-300))
        H = K*scale[:, None]*scale
        H[np.diag_indices_from(H)] += damp
        return scale*np.linalg.solve(H, scale*g)/self.T

    def refine(self, w, count):
        state = self.solve(w)
        damp, limit = 1e-3, .6/self.T
        for _ in range(count):
            for _ in range(8):
                trial = w+np.clip(self.step(w, *state[:4], damp), -limit, limit)
                try:
                    new = self.solve(trial)
                except np.linalg.LinAlgError:
                    new = None
                if new and new[4] < state[4]:
                    break
                damp *= 10
            else:
                break
            gain = 1-new[4]/state[4]
            w, state, damp = trial, new, max(damp/10, 1e-7)
            if gain < 1e-5:
                break
        return w, state

    def prune(self, w, state, count):
        """Drop the line whose removal costs least, refine the others and repeat."""
        while len(w) > count:
            _, P, x, *_ = state
            m = len(w)
            pairs = [[1+k, 1+m+k] for k in range(m)]
            cost = [np.sum(x[i]*np.linalg.solve(P[np.ix_(i, i)], x[i])) for i in pairs]
            w, state = self.refine(np.delete(w, np.argsort(cost)[:1]), 1)
        return w, state

    @staticmethod
    def pack(w, x):
        m = len(w)
        return x[0], np.column_stack((w, x[1:m+1], x[m+1:]))


def final_center(rates, t, y):
    """Amplitudes at the rounded rates, from one grid row in eleven. Stored to 0.1 mm."""
    rows = np.arange(3, len(t), 11)
    w = np.array([float(f'{x:.13f}') for x in rates])
    fit = Fit(t[rows], y[rows])
    mean, terms = fit.pack(w, fit.solve(w)[2])
    mean, terms = np.round(mean, 7), np.column_stack((w, np.round(terms[:, 1:], 7)))
    report(f'center, {len(w)} terms', model(t, mean, terms)-y)
    return dict(mean=mean.tolist(), terms=terms.tolist())


# ---- Search for the rates ----

def peaks(r, count, step, apart):
    """Strongest distinct residual lines, in rad/day, from an evenly spaced grid."""
    n = len(r)
    N = 1 << int(np.ceil(np.log2(2*n)))
    window = np.hanning(n)[:, None]
    power = np.sum(abs(np.fft.rfft(r[:, :3]*window, N, axis=0))**2, axis=1)
    power += tau**2*np.sum(abs(np.fft.rfft(r[:, 3:]*window, N, axis=0))**2, axis=1)
    unit = 2*np.pi/(N*step)
    gap = int(np.ceil(apart/unit))
    out = []
    for _ in range(count):
        k = int(np.argmax(power))
        out.append(max(k, 1)*unit)
        power[max(0, k-gap):k+gap+1] = 0
    return np.array(out)


def separate(w, gap=8e-6):
    """Keep neighboring lines apart, so that amplitudes cannot grow and cancel."""
    order = np.argsort(w)
    w = w.copy()
    for a, b in zip(order, order[1:]):
        if w[b]-w[a] < gap:
            mid = (w[a]+w[b])/2
            w[a], w[b] = mid-gap/2, mid+gap/2
    return w


def search(t, y, found=132, count=72):
    """Collect lines from the residual spectrum, prune, then swap weak lines for stronger ones."""
    rows = np.sort(np.random.default_rng(54).choice(len(t), 30000, replace=False))
    fit, w = Fit(t[rows], y[rows]), np.array([])
    r = y-y.mean(0)*[1, 1, 1, 0, 0, 0]
    while len(w) < found:
        w = np.append(w, peaks(r, min(6, found-len(w)), t[1]-t[0], 2.5*2*np.pi/np.ptp(t)))
        w, state = fit.refine(w, 3)
        r = y-model(t, *fit.pack(w, state[2]))
    report(f'{len(w)} lines', r)
    order = np.random.default_rng(5454).permutation(len(t))
    rows, unseen = np.sort(order[:16000]), np.sort(order[-120000:])
    fit = Fit(t[rows], y[rows])
    w, state = fit.refine(separate(w), 2)
    w, state = fit.prune(w, state, count)
    w, state = fit.refine(separate(w), 6)
    extra = peaks(y-model(t, *fit.pack(w, state[2])), 24, t[1]-t[0], 2e-4)
    other, changed = fit.refine(separate(np.append(w, extra)), 3)
    other, changed = fit.prune(other, changed, count)
    other, changed = fit.refine(separate(other), 8)
    if changed[4] < state[4]*(1-1e-4):
        w, state = other, changed
    mean, terms = fit.pack(w, state[2])
    report('unseen training rows', y[unseen]-model(t[unseen], mean, terms))
    # Largest amplitudes last, so that the evaluator adds the small ones first.
    return terms[np.argsort(np.linalg.norm(terms[:, 1:], axis=1)), 0]


# ---- Track ----

def segments(data, first):
    """Chebyshev coefficients as axis, block, degree, from weighted least squares."""
    assert 73416 % width == 0
    blocks, radius = 73416//width, width/2+1
    out = np.empty((3, blocks, degree))
    # Every block has the same sample positions, so one pseudo-inverse serves them all.
    middle = first-origin+.5*width
    day = np.arange(np.ceil(middle-radius), np.floor(middle+radius)+1).astype(int)
    x = (day-middle)/radius
    T = np.polynomial.chebyshev.chebvander(x, degree-1)
    D = np.polynomial.chebyshev.chebvander(x, degree-2)@np.polynomial.chebyshev.chebder(np.eye(degree))/radius
    g = np.sqrt(1/np.sqrt(1.03-x*x))[:, None]
    inverse = np.linalg.pinv(np.vstack((g*T, g*D)))
    for b in range(blocks):
        rows = data[day+b*width]
        out[:, b] = (inverse@np.vstack((g*rows[:, :3], g*rows[:, 3:]))).T
    return out


def encode(coeff):
    """Signed little-endian byte planes by degree, at 0.1 mm resolution."""
    _, blocks, n = coeff.shape
    q = np.rint(coeff.reshape(3*blocks, n)*1e7).astype('<i8')
    sizes, planes = [], []
    for k in range(n):
        size, peak = 1, int(abs(q[:, k]).max())
        while peak >= 2**(8*size-1):
            size += 1
        sizes.append(size)
        planes.append(q[:, k].copy().view('u1').reshape(-1, 8)[:, :size].T.tobytes())
    return sizes, b''.join(planes)


def pack(dest):
    """Replace Jupiter. Every other track and center keeps its bytes, only offsets move."""
    meta = json.loads((dest/'orbits.json').read_text())
    old = (dest/'orbits.bin').read_bytes()
    t, y = center()
    meta['centers']['5'] = final_center(json.loads(frozen.read_text()), t, y)
    coeff = segments(jupiter(y)-uranus(), meta['start'])
    sizes, data = encode(coeff)
    order = sorted(meta['tracks'], key=lambda k: meta['tracks'][k]['offset'])
    ends = [meta['tracks'][k]['offset'] for k in order[1:]]+[meta['nutationOffset']]
    chunks, at = [], 0
    for k, stop in zip(order, ends):
        part = old[meta['tracks'][k]['offset']:stop]
        if k == '5':
            part = data
            meta['tracks'][k] = dict(width=width, n=degree, blocks=coeff.shape[1], sizes=sizes, offset=at, relativeTo=7)
        meta['tracks'][k]['offset'] = at
        chunks.append(part)
        at += len(part)
    chunks.append(old[meta['nutationOffset']:])
    meta['nutationOffset'] = at
    (dest/'orbits.bin').write_bytes(b''.join(chunks))
    (dest/'orbits.json').write_text(json.dumps(meta, separators=(',', ':'), allow_nan=False)+'\n')


if __name__ == '__main__':
    if sys.argv[1:] == ['search']:
        rates = [float(f'{x:.13f}') for x in search(*center())]
        same = rates == json.loads(frozen.read_text())
        print('same rates as jupiter54-rates.json' if same else json.dumps(rates, indent=0))
        sys.exit(not same)
    elif sys.argv[1:2] == ['pack'] and len(sys.argv) < 4:
        pack(Path(sys.argv[2] if len(sys.argv) > 2 else 'data'))
    else:
        sys.exit(__doc__)
