"""Vectorised noise for the Blender scripts (numpy only)."""
import numpy as np

np.seterr(over='ignore')


def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 2147483629 + seed * 974711) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF).astype(np.float64) / 4294967295.0


def value(p, seed=0, period=0):
    """Smooth noise, 0..1, at the rows of p (n x 3). With a period it repeats, for tiles."""
    i = np.floor(p)
    f = p - i
    f = f * f * f * (f * (f * 6 - 15) + 10)
    ix, iy, iz = i[:, 0], i[:, 1], i[:, 2]
    wrap = (lambda a: a % period) if period else (lambda a: a)
    out = 0
    for dx in (0, 1):
        wx = f[:, 0] if dx else 1 - f[:, 0]
        for dy in (0, 1):
            wy = f[:, 1] if dy else 1 - f[:, 1]
            for dz in (0, 1):
                wz = f[:, 2] if dz else 1 - f[:, 2]
                out = out + wx * wy * wz * _hash(wrap(ix + dx), wrap(iy + dy), wrap(iz + dz), seed)
    return out


def fbm(p, octaves=4, seed=0, period=0):
    total, amp, norm = 0, 1.0, 0
    for o in range(octaves):
        total = total + amp * value(p * 2 ** o + (0 if period else o * 17.3), seed + o, period * 2 ** o)
        norm += amp
        amp *= 0.5
    return total / norm


def worley(p, seed=0, period=0):
    """Distances to the nearest two feature points, the way to the nearest, and a random number for its cell."""
    i = np.floor(p)
    n = len(p)
    f1 = np.full(n, 9.0)
    f2 = np.full(n, 9.0)
    way = np.zeros((n, 3))
    cell = np.zeros(n)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + (dx, dy, dz)
                q = c % period if period else c
                r = np.stack([_hash(q[:, 0], q[:, 1], q[:, 2], seed + k) for k in range(3)], 1)
                d = c + r - p
                m = np.sqrt((d * d).sum(1))
                near = m < f1
                f2 = np.where(near, f1, np.minimum(f2, m))
                way[near] = d[near]
                cell = np.where(near, _hash(q[:, 0], q[:, 1], q[:, 2], seed + 9), cell)
                f1 = np.where(near, m, f1)
    return f1, f2, way, cell


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t[:, None]


def rgb(hexa):
    """sRGB hex to linear."""
    c = np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
