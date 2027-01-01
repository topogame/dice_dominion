"""
The dragon that burns its way across the steppe.

  blender -b --factory-startup -P dragon.py -- dragon <out folder>

Flies towards -Y. Parts, for DRAGON in Hazards.tsx: 10 to 11 the left wing
(how far out), 12 to 13 the right one, 14 to 15 the tail, 16 the lower jaw.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm, mix, rgb, smoothstep, worley  # noqa: E402

_, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
kit.start(2)
SCALE, BELLY, SKIN, HORN, MOUTH, EYE = range(6)
b = kit.Build()
TAU = math.tau


def oval(y, z, rx, rz, n=12):
    return [(math.cos(a) * rx, y, z + math.sin(a) * rz * (1.0 if math.sin(a) > 0 else 0.9)) for a in np.arange(n) / n * TAU]


# ── Body, neck and tail: one long skin from head to tip ──
spine = [(-1.62, 0.34, 0.075, 0.075), (-1.48, 0.33, 0.085, 0.095), (-1.25, 0.25, 0.1, 0.125), (-1.0, 0.12, 0.13, 0.155), (-0.75, 0.02, 0.19, 0.2), (-0.45, 0.0, 0.27, 0.27), (-0.1, 0.0, 0.29, 0.28), (0.25, 0.01, 0.23, 0.22), (0.55, 0.03, 0.16, 0.16), (0.9, 0.04, 0.11, 0.115), (1.3, 0.05, 0.08, 0.082), (1.75, 0.06, 0.052, 0.055), (2.2, 0.08, 0.03, 0.032), (2.55, 0.1, 0.01, 0.01)]
b.part = lambda x, y, z: 14 + max(0.0, min(0.99, (y - 0.4) / 2.2)) if y > 0.4 else 0
b.loft([oval(*s) for s in spine], SCALE)
# The spade at the end of the tail.
b.loft([[(-w, y, 0.1), (0, y, 0.1 + 0.012), (w, y, 0.1), (0, y, 0.1 - 0.012)] for y, w in ((2.4, 0.01), (2.52, 0.13), (2.66, 0.08), (2.86, 0.004))], HORN, smooth=False)
# Spines along the back.
for i in range(26):
    y = -1.4 + i * 0.145
    z = np.interp(y, [s[0] for s in spine], [s[1] + s[3] for s in spine])
    h = 0.12 * math.sin(min(1, (i + 2) / 9) * math.pi / 2) * (1 - max(0, i - 12) / 17)
    b.loft([[(-0.012, y - 0.035, z - 0.02), (0.012, y - 0.035, z - 0.02), (0.012, y + 0.06, z - 0.02), (-0.012, y + 0.06, z - 0.02)], [(-0.002, y + 0.05, z + h), (0.002, y + 0.05, z + h), (0.002, y + 0.07, z + h), (-0.002, y + 0.07, z + h)]], HORN, smooth=False)
b.part = 0
# Belly plates.
b.loft([[(math.sin(a) * rx * 0.72, y, z - math.cos(a) * rz * 0.95 - 0.006) for a in np.linspace(-0.85, 0.85, 7)] for y, z, rx, rz in spine[1:10]], BELLY, closed=False)

# ── Head ──
b.loft([oval(-1.56, 0.35, 0.09, 0.085, 10), oval(-1.7, 0.375, 0.1, 0.08, 10), oval(-1.84, 0.355, 0.07, 0.055, 10), oval(-1.98, 0.34, 0.052, 0.04, 10), oval(-2.05, 0.335, 0.03, 0.024, 10)], SCALE)
b.part = 16
b.loft([oval(-1.62, 0.28, 0.072, 0.03, 8), oval(-1.8, 0.265, 0.056, 0.026, 8), oval(-1.97, 0.262, 0.034, 0.018, 8)], SCALE)
b.box((0, -1.82, 0.285), (0.07, 0.24, 0.01), MOUTH)
for s in (-1, 1):
    for y in (-1.95, -1.88, -1.81):
        b.limb([(s * 0.032, y, 0.28), (s * 0.032, y, 0.312)], [0.007, 0.001], HORN, 4)
b.part = 0
b.box((0, -1.84, 0.3), (0.075, 0.26, 0.01), MOUTH, bottom=True)
for s in (-1, 1):
    for y in (-1.99, -1.92, -1.85, -1.78):
        b.limb([(s * 0.04, y, 0.318), (s * 0.04, y, 0.278)], [0.008, 0.001], HORN, 4)
    b.limb([(s * 0.06, -1.6, 0.42), (s * 0.1, -1.46, 0.5), (s * 0.12, -1.28, 0.53), (s * 0.11, -1.12, 0.5)], [0.03, 0.026, 0.016, 0.002], HORN, 7)
    b.limb([(s * 0.085, -1.62, 0.34), (s * 0.15, -1.5, 0.33), (s * 0.19, -1.36, 0.35)], [0.02, 0.014, 0.002], HORN, 6)
    b.lathe((s * 0.075, -1.74, 0.385), [(0.0, -0.016), (0.016, 0.0), (0.0, 0.016)], 7, EYE, top=False)
    # Legs tucked under, claws trailing.
    b.limb([(s * 0.17, 0.2, -0.08), (s * 0.27, 0.42, -0.2), (s * 0.24, 0.68, -0.14), (s * 0.25, 0.86, -0.19)], [0.12, 0.075, 0.045, 0.035], SCALE, 8)
    b.limb([(s * 0.18, -0.55, -0.1), (s * 0.27, -0.4, -0.24), (s * 0.25, -0.24, -0.2)], [0.075, 0.05, 0.03], SCALE, 8)
    for a in (-0.3, 0.0, 0.3):
        b.limb([(s * 0.25, 0.85, -0.19), (s * 0.25 + math.sin(a) * 0.1, 0.97, -0.22), (s * 0.25 + math.sin(a) * 0.14, 1.04, -0.27)], [0.018, 0.013, 0.002], HORN, 5)
        b.limb([(s * 0.25, -0.25, -0.2), (s * 0.25 + math.sin(a) * 0.08, -0.15, -0.23), (s * 0.25 + math.sin(a) * 0.1, -0.1, -0.27)], [0.014, 0.01, 0.002], HORN, 5)

# ── Wings: an arm, four fingers, and skin stretched between them ──
for s, base in ((-1, 10), (1, 12)):
    b.part = lambda x, y, z: base + max(0.0, min(0.99, (abs(x) - 0.16) / 2.3))
    shoulder, elbow, wrist = (s * 0.18, -0.42, 0.16), (s * 0.72, -0.2, 0.3), (s * 1.28, -0.62, 0.34)
    b.limb([shoulder, elbow, wrist], [0.075, 0.05, 0.036], SCALE, 8)
    tips = [(s * 2.45, -0.5, 0.16), (s * 2.3, 0.22, 0.12), (s * 1.75, 0.72, 0.1), (s * 1.05, 0.86, 0.1), (s * 0.22, 0.52, 0.06)]
    for q in tips[:4]:
        m = tuple((wrist[k] + q[k]) / 2 + (0.05 if k == 2 else 0) for k in range(3))
        b.limb([wrist, m, q], [0.026, 0.018, 0.004], HORN, 5)
    b.limb([wrist, (s * 1.3, -0.76, 0.36), (s * 1.34, -0.84, 0.32)], [0.02, 0.014, 0.002], HORN, 5)

    def sheet(root, a, c, sag):
        """Skin between two bones that meet at `root`; its free edge hangs in a curve."""
        rows = []
        for i in range(7):
            u = i / 6
            row = []
            for k in range(6):
                v = k / 5
                e = [a[j] + (c[j] - a[j]) * v for j in range(3)]
                pull = 1 - 0.24 * math.sin(v * math.pi) * u
                row.append(tuple(root[j] + (e[j] - root[j]) * u * pull - (sag * math.sin(v * math.pi) * u if j == 2 else 0) for j in range(3)))
            rows.append(row)
        b.loft(rows, SKIN, closed=False)
    for q, r in zip(tips[:3], tips[1:4]):
        sheet(wrist, q, r, 0.05)
    # Between the last finger, the elbow and the flank.
    rows = []
    for i in range(7):
        u = i / 6
        top = [(1 - u) * wrist[j] + u * shoulder[j] for j in range(3)] if u > 0.5 else None
        edge = elbow if u < 0.5 else shoulder
        k = u * 2 if u < 0.5 else (u - 0.5) * 2
        start = wrist if u < 0.5 else elbow
        top = [start[j] + (edge[j] - start[j]) * k for j in range(3)]
        low = [tips[3][j] + (tips[4][j] - tips[3][j]) * u for j in range(3)]
        low[1] -= 0.16 * math.sin(u * math.pi)
        rows.append([tuple(top[j] + (low[j] - top[j]) * v - (0.05 * math.sin(v * math.pi) if j == 2 else 0) for j in range(3)) for v in np.linspace(0, 1, 6)])
    b.loft(rows, SKIN, closed=False)
b.part = 0

ob = b.object('dragon')
kit.unwrap(ob, 0.003, 66)
maps = kit.bakes(ob, 1024, samples=20, edge=0.02, ground=False)
p = kit.Paint(maps)
pos = maps['p']
p.plain(HORN, '#3a2b25', 0.55, vary=0.5, scale=12, wear='#8d7460')
p.plain(MOUTH, '#a3241a', 0.6, vary=0.3)
p.plain(EYE, '#ffb52e', 0.3, vary=0.1)
p.blue[np.flatnonzero(maps['id'] == EYE)] = 1
sel = np.flatnonzero(maps['id'] == SCALE)
q = pos[sel]
near, second, _, cell = worley(q * np.array([[17, 11, 17]]), 5)
big = fbm(q * 3, 3, 4)
tone = mix(rgb('#3d0f0d')[None], rgb('#8e2a18')[None], np.clip(big * 1.2 - 0.1, 0, 1))
up = np.clip(maps['n'][sel][:, 2], 0, 1)
p.colour[sel] = tone * (0.5 + 0.9 * smoothstep(0.0, 0.3, second - near) * (0.7 + 0.5 * cell))[:, None] * (1 - 0.35 * up)[:, None] + maps['edge'][sel][:, None] * 0.08
p.rough[sel] = 0.5
p.height[sel] = smoothstep(0.0, 0.3, second - near) * 0.014
p.plain(BELLY, '#a3703a', 0.6, vary=0.5, scale=8, wear='#d9a760')
sel = np.flatnonzero(maps['id'] == BELLY)
p.colour[sel] *= (0.7 + 0.45 * np.abs(np.sin(pos[sel, 1] * 22)))[:, None]
sel = np.flatnonzero(maps['id'] == SKIN)
q = pos[sel]
vein = np.abs(fbm(q * 5, 4, 8) - 0.5) * 2
p.colour[sel] = mix(rgb('#c2431c')[None], rgb('#4a1310')[None], np.clip(0.35 + 0.9 * (1 - smoothstep(0.0, 0.25, vein)) * 0.5 + 0.35 * np.abs(q[:, 1]), 0, 1))
p.rough[sel] = 0.75
p.height[sel] = (1 - smoothstep(0.0, 0.2, vein)) * 0.012
p.finish(out, 'dragon', shelter=0.55)
kit.look(ob, out, 'dragon', pitch=42, yaw=35, width=900, height=700)
kit.export([ob], out, 'dragon')
print('done dragon')
