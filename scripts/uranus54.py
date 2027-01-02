# SPDX-License-Identifier: GPL-3.0-only
"""Build the Phase 54 Uranus center. Needs NumPy.

    node scripts/grid50.mjs 7                 fetches the JPL grid, if missing
    python3 scripts/uranus54.py pack [DEST]   updates only center 7 in orbits.json
    python3 scripts/uranus54.py trial         compares sizes and velocity weights on held-out blocks

DEST defaults to data. Nothing here reads a comparison fixture. The center is a mean, 150 lines and
three four-day waveforms, fitted to the two-hour offsets from the barycenter. The search starts from
the line rates of 0.50.0 in uranus54-start.json. Velocity counts as a displacement over TAU days.
Units are km, km/day and TDB days from J2000.
"""
import json
import os
import sys
import time
from pathlib import Path
# The thread count can change the last digits of a sum, so it is fixed.
os.environ.setdefault('OPENBLAS_NUM_THREADS', '6')
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '6')
import numpy as np  # noqa: E402  after the thread limits

lab, start = Path('.cache/lab'), Path(__file__).with_name('uranus54-start.json')
origin, days, parts = 2415003.5, 73440, 12
# The choice made from the trial: lines kept and days of velocity weight.
size, weight = 150, 1
# Coefficients per axis and start of the first four-day block, as in the engine.
degree, first = 16, -36538.5
mmps = 1e6/86400
eps = np.deg2rad(84381.448/3600)
C, S = np.cos(eps), np.sin(eps)
R = np.array([[1, 0, 0], [0, C, S], [0, -S, C]])
clock = time.time()


def grid():
    """Two-hour offsets of Uranus from its barycenter. The repeated part ends are dropped."""
    out = []
    for p in range(parts):
        g = np.fromfile(lab/f'center50-7-{p}.bin', '<f8').reshape(-1, 7)[:-1]
        assert len(g) == days and abs(g[0, 0]-origin-p*days/12) < 2e-8
        out.append(np.hstack((g[:, 1:4]@R.T, g[:, 4:]@R.T*86400)))
    y = np.vstack(out)
    return origin-2451545+np.arange(len(y))/12, y


# ---- Model ----

def basis():
    """Chebyshev values and daily derivatives at the 48 grid times of a block."""
    x = np.arange(48)/24-1
    T = np.polynomial.chebyshev.chebvander(x, degree-1)
    D = np.polynomial.chebyshev.chebvander(x, degree-2)@np.polynomial.chebyshev.chebder(np.eye(degree))/2
    return T, D


T0, D0 = basis()


def phase(t):
    """Start of the four-day block and the grid position inside it."""
    k = np.rint((t-first)*12).astype(int)
    b = k//48
    return first+4*b, k-48*b


def lines(t, terms, chunk=8192):
    terms = np.asarray(terms)
    w, a, b = terms[:, 0], terms[:, 1:4], terms[:, 4:7]
    out = np.empty((len(t), 6))
    for i in range(0, len(t), chunk):
        x = np.outer(t[i:i+chunk], w)
        c, s = np.cos(x), np.sin(x)
        out[i:i+chunk, :3] = c@a+s@b
        out[i:i+chunk, 3:] = (c*w)@b-(s*w)@a
    return out


def waveform(t, block):
    at, k = phase(t)
    q = np.array(block['coeff']).reshape(6, degree)
    c, s = np.cos(at*block['rate'])[:, None], np.sin(at*block['rate'])[:, None]
    return np.hstack((c*(T0@q[:3].T)[k]+s*(T0@q[3:].T)[k], c*(D0@q[:3].T)[k]+s*(D0@q[3:].T)[k]))


def evaluate(t, m):
    out = lines(t, m['terms'])+np.r_[m['mean'], 0, 0, 0]
    for block in m['blocks']:
        out += waveform(t, block)
    return out


def report(label, r):
    text = []
    for k, scale, unit in ((0, 1e3, 'm'), (3, mmps, 'mm/s')):
        e = np.sort(np.linalg.norm(r[:, k:k+3], axis=1))*scale
        text.append(unit+' '+' '.join(f'{e[min(len(e)-1, int(q*len(e)))]:.4f}' for q in (.5, .95, .999, 1)))
    print(label, '|', ' | '.join(text), flush=True)


# ---- Fit ----

def joined(rate):
    """Orthonormal basis of the 32 cosine and sine coefficients whose value and slope join."""
    c, s = np.cos(4*rate), np.sin(4*rate)
    sign = (-1.)**np.arange(degree)
    rows = []
    for right, left in ((np.ones(degree), sign), (np.arange(degree)**2., np.arange(degree)**2*-sign)):
        rows += [np.r_[right-c*left, -s*left], np.r_[s*left, right-c*left]]
    rows = np.array(rows)
    rows /= np.linalg.norm(rows, axis=1)[:, None]
    return np.linalg.svd(rows)[2][4:].T


def design(t, w, rates, bases):
    """Position rows and velocity rows. The columns are 1, cosines, sines and joined waveforms."""
    at, k = phase(t)
    x = np.outer(t, w)
    c, s = np.cos(x), np.sin(x)
    P, V = [np.ones((len(t), 1)), c, s], [np.zeros((len(t), 1)), -w*s, w*c]
    for rate, N in zip(rates, bases):
        a, b = np.cos(at*rate)[:, None], np.sin(at*rate)[:, None]
        P.append(a*(T0@N[:degree])[k]+b*(T0@N[degree:])[k])
        V.append(a*(D0@N[:degree])[k]+b*(D0@N[degree:])[k])
    return np.hstack(P), np.hstack(V)


def normal(t, y, w, rates, bases, chunk=12000):
    """Normal equations, separately for position and velocity."""
    m = 1+2*len(w)+sum(N.shape[1] for N in bases)
    G, B = np.zeros((2, m, m)), np.zeros((2, m, 3))
    for i in range(0, len(t), chunk):
        for j, M in enumerate(design(t[i:i+chunk], w, rates, bases)):
            G[j] += M.T@M
            B[j] += M.T@y[i:i+chunk, 3*j:3*j+3]
    return G, B


def solve(G, B, ridge=1e-12):
    d = 1/np.sqrt(np.diag(G))
    H = G*d[:, None]*d
    H[np.diag_indices_from(H)] += ridge
    L = np.linalg.inv(np.linalg.cholesky(H))
    inv = d[:, None]*(L.T@L)*d
    x = inv@B
    return x+inv@(B-G@x), inv


def unpack(x, w, rates, bases):
    n = len(w)
    at, blocks = 2*n+1, []
    for rate, N in zip(rates, bases):
        q = N@x[at:at+N.shape[1]]
        blocks.append(dict(rate=float(rate), coeff=np.vstack((q[:degree].T, q[degree:].T)).ravel()))
        at += N.shape[1]
    return dict(mean=x[0], terms=np.column_stack((w, x[1:n+1], x[n+1:2*n+1])), blocks=blocks)


def refine(t, r, m, rates):
    """One Gauss-Newton step for each waveform rate, from the residual."""
    at, _ = phase(t)
    out = []
    for rate, b in zip(rates, m['blocks']):
        q = np.array(b['coeff']).reshape(2, -1)
        turn = waveform(t, dict(rate=rate, coeff=np.r_[q[1], -q[0]]))
        J = at[:, None]*turn
        # Solve for the phase too, so that it cannot leak into the rate.
        a = np.array([[np.sum(J*J), np.sum(J*turn)], [np.sum(J*turn), np.sum(turn*turn)]])
        out.append(rate+np.linalg.solve(a, [np.sum(J*r), np.sum(turn*r)])[0])
    return np.array(out)


def peaks(r, count, tau):
    """Strongest distinct residual lines, in rad/day."""
    N = 1 << 21
    h = np.hanning(len(r))[:, None]
    F = np.fft.rfft(r*np.r_[1, 1, 1, tau, tau, tau]*h, N, axis=0)
    power = (abs(F)**2).sum(1)
    unit, out = 2*np.pi*12/N, []
    for _ in range(count):
        j = max(1, int(power[1:-1].argmax())+1)
        a, b, c = np.log(power[j-1:j+2]+1e-300)
        d = a-2*b+c
        out.append((j+(np.clip(.5*(a-c)/d, -.5, .5) if d < 0 else 0))*unit)
        power[max(0, j-6):j+7] = 0
    return np.array(out)


def aliased(w, rates):
    """Lines that a waveform already contains, as rates equal modulo a turn per four days."""
    d = np.array([[abs((4*(v-q*rate)+np.pi) % (2*np.pi)-np.pi) for rate in rates for q in (1, -1)] for v in w])
    return d.min(1) < 2e-4


def candidates(t, y, keep, extra=72, tau=2):
    """Rates of too many lines and of the three waveforms. Rows outside keep have no influence."""
    old = json.loads(start.read_text())
    w, rates = np.array(old['lines']), np.array(old['waveforms'])
    w = w[~aliased(w, rates)]
    rows = np.sort(np.random.default_rng(54).choice(np.flatnonzero(keep), 90000, replace=False))

    def fit():
        bases = [joined(v) for v in rates]
        G, B = normal(t[rows], y[rows], w, rates, bases)
        m = unpack(solve(G[0]+tau**2*G[1], B[0]+tau**2*B[1])[0], w, rates, bases)
        return m, y-evaluate(t, m)
    for _ in range(3):
        m, r = fit()
        rates = refine(t[rows], r[rows], m, rates)
    m, r = fit()
    while extra > 0:
        new = peaks(np.where(keep[:, None], r, 0), min(12, extra), tau)
        w = np.r_[w, new[~aliased(new, rates)]]
        extra -= len(new)
        m, r = fit()
    print(f'{len(w)} candidate lines, {time.time()-clock:.0f} s', flush=True)
    return w, rates


def prune(G, B, w, sizes, tau):
    """Drop the cheapest line repeatedly. Yields the solution at each requested size."""
    G, B, at = G[0]+tau**2*G[1], B[0]+tau**2*B[1], np.arange(len(w))
    n0, m0 = len(w), len(G)
    while True:
        idx = np.r_[0, 1+at, 1+n0+at, np.arange(1+2*n0, m0)]
        x, inv = solve(G[np.ix_(idx, idx)], B[idx])
        if len(at) in sizes:
            yield w[at], x
        if len(at) <= min(sizes):
            return
        n = len(at)
        a, b = 1+np.arange(n), 1+n+np.arange(n)
        A, D, E = inv[a, a], inv[a, b], inv[b, b]
        u, v = x[a], x[b]
        cost = ((E[:, None]*u*u-2*D[:, None]*u*v+A[:, None]*v*v)/(A*E-D*D)[:, None]).sum(1)
        at = np.delete(at, cost.argmin())


def rounded(m):
    """Stored precision: 0.1 mm for lines and 0.01 mm for waveforms."""
    terms = np.column_stack((np.round(m['terms'][:, 0], 13), np.round(m['terms'][:, 1:], 7)))
    return dict(mean=np.round(m['mean'], 7), terms=terms,
                blocks=[dict(rate=b['rate'], coeff=np.round(b['coeff'], 8)) for b in m['blocks']])


def models(t, y, keep, sizes, taus):
    w, rates = candidates(t, y, keep)
    bases = [joined(v) for v in rates]
    G, B = normal(t[keep], y[keep], w, rates, bases)
    for tau in taus:
        for v, x in prune(G, B, w, sizes, tau):
            yield tau, rounded(unpack(x, v, rates, bases))


def trial():
    """Fit two thirds of the grid and score the rest, in alternating blocks of 200 days."""
    t, y = grid()
    held = (np.arange(len(t))//2400) % 3 == 1
    for tau, m in models(t, y, ~held, (90, 105, 120, 135, 150), (1, 2, 4)):
        report(f"held out, weight {tau}, {len(m['terms'])} lines", y[held]-evaluate(t[held], m))


def pack(dest):
    """Replace the Uranus center. Everything else in orbits.json keeps its text."""
    t, y = grid()
    (_, m), = models(t, y, np.ones(len(t), bool), (size,), (weight,))
    report(f'center, {size} lines', y-evaluate(t, m))
    # Largest amplitudes last, so that the evaluator adds the small ones first.
    terms = m['terms'][np.argsort(np.linalg.norm(m['terms'][:, 1:], axis=1))]
    block, *blocks = [dict(rate=b['rate'], coeff=b['coeff'].tolist()) for b in m['blocks']]
    meta = json.loads((dest/'orbits.json').read_text())
    meta['centers']['7'] = dict(mean=m['mean'].tolist(), terms=terms.tolist(), block=block, blocks=blocks)
    (dest/'orbits.json').write_text(json.dumps(meta, separators=(',', ':'), allow_nan=False)+'\n')


if __name__ == '__main__':
    if sys.argv[1:] == ['trial']:
        trial()
    elif sys.argv[1:2] == ['pack'] and len(sys.argv) < 4:
        pack(Path(sys.argv[2] if len(sys.argv) > 2 else 'data'))
    else:
        sys.exit(__doc__)
    print(f'{time.time()-clock:.0f} s')
