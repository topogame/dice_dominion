"""
A stone-thrower on four wheels for the squads of the hex map.

  blender -b --factory-startup -P siege.py -- siege <out folder>

Faces -Y. Parts: 1 the wheels, 5 the throwing arm, which lies cocked to the
rear, 6 to 7 loose cloth, 8 the stone in its cup; the axles are those of ENGINE in materials.ts.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm  # noqa: E402

_, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
kit.start(2)
WOOD, DARK, IRON, ROPE, CLOTH, GOLD, STONE = range(7)
b = kit.Build()
TAU = math.tau
WHEEL = 0.15


def beam(a, c, w, mat=WOOD):
    """A squared timber from a to c."""
    a, c = np.array(a, float), np.array(c, float)
    d = (c - a) / np.linalg.norm(c - a)
    up = np.array([0, 0, 1.0]) if abs(d[2]) < 0.9 else np.array([0, 1.0, 0])
    x = np.cross(d, up)
    x /= np.linalg.norm(x)
    z = np.cross(x, d)
    q = [tuple(p + (sx * x + sz * z) * w / 2) for p in (a, c) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    b.add(q, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0), (4, 5, 6, 7)], mat)


# ── Frame ──
for s in (-1, 1):
    beam((s * 0.2, -0.5, 0.2), (s * 0.2, 0.52, 0.2), 0.075)
    beam((s * 0.2, -0.1, 0.22), (s * 0.2, -0.16, 0.66), 0.07)
    beam((s * 0.2, -0.46, 0.22), (s * 0.2, -0.17, 0.58), 0.045, DARK)
    beam((s * 0.2, 0.3, 0.22), (s * 0.2, -0.12, 0.54), 0.045, DARK)
    for y in (-0.46, 0.48):
        b.lathe((s * 0.2, y, 0.16), [(0.05, 0.0), (0.05, 0.085)], 4, IRON, turn=math.pi / 4)
for y in (-0.44, 0.0, 0.46):
    beam((-0.24, y, 0.2), (0.24, y, 0.2), 0.065)
# The padded bar the arm strikes.
b.limb([(-0.27, -0.16, 0.66), (0.27, -0.16, 0.66)], [0.045, 0.045], WOOD, 8)
b.limb([(-0.13, -0.15, 0.66), (0.13, -0.15, 0.66)], [0.065, 0.065], ROPE, 10)
# The twisted skein that throws it.
b.limb([(-0.235, 0.05, 0.27), (0.235, 0.05, 0.27)], [0.062, 0.062], ROPE, 10)
for s in (-1, 1):
    b.limb([(s * 0.235, 0.05, 0.27), (s * 0.285, 0.05, 0.27)], [0.08, 0.075], IRON, 12)
# Cloth in the kingdom's colour hung along both sides and over the front.
for s in (-1, 1):
    b.part = lambda x, y, z: 6 + max(0.0, min(0.35, (0.22 - z) * 2.2))
    b.loft([[(s * (0.245 + 0.01 * math.sin(y * 30 + k)), y, z) for y in np.linspace(-0.3, 0.34, 9)] for k, z in enumerate((0.24, 0.17, 0.1))], CLOTH, closed=False)
    b.part = 0
    beam((s * 0.246, -0.31, 0.245), (s * 0.246, 0.35, 0.245), 0.02, GOLD)
b.loft([[(x, -0.545 - 0.012 * math.cos(x * 20 + k), z - (0.06 * (1 - abs(x) / 0.17) if k == 2 else 0)) for x in np.linspace(-0.17, 0.17, 7)] for k, z in enumerate((0.27, 0.19, 0.12))], CLOTH, closed=False)
beam((-0.19, -0.54, 0.275), (0.19, -0.54, 0.275), 0.022, GOLD)

# ── Wheels ──
b.part = 1
for s in (-1, 1):
    for y in (-0.33, 0.33):
        b.push((s * 0.3, y, WHEEL))
        b.lean(0, math.pi / 2)
        b.lathe((0, 0, -0.03), [(0.118, 0.0), (WHEEL, 0.0), (WHEEL, 0.06), (0.118, 0.06), (0.118, 0.0)], 16, IRON, smooth=False, top=False)
        b.lathe((0, 0, -0.024), [(0.0, 0.0), (0.122, 0.0), (0.122, 0.048), (0.0, 0.048)], 16, DARK, smooth=False, top=False)
        b.lathe((0, 0, -0.045), [(0.04, 0.0), (0.04, 0.09), (0.0, 0.1)], 8, IRON, top=False)
        for i in range(3):
            a = i / 3 * math.pi
            beam((math.cos(a) * 0.12, math.sin(a) * 0.12, 0), (-math.cos(a) * 0.12, -math.sin(a) * 0.12, 0), 0.058, WOOD)
        b.pop()

# ── The arm, lying back ──
b.part = 5
tip = (0, 0.64, 0.33)
beam((0, 0.02, 0.27), (0, 0.52, 0.315), 0.055)
for y in (0.16, 0.3, 0.44):
    b.limb([(0, y - 0.02, 0.28 + y * 0.09), (0, y + 0.02, 0.28 + y * 0.09)], [0.043, 0.043], ROPE, 8)
b.lathe((0, 0.62, 0.285), [(0.03, 0.0), (0.085, 0.02), (0.115, 0.065), (0.1, 0.065), (0.07, 0.035), (0.0, 0.025)], 12, IRON, top=False)
# The stone, which leaves with the throw.
b.part = 8
b.lathe((0, 0.62, 0.3), [(0.05, 0.02), (0.088, 0.06), (0.092, 0.1), (0.07, 0.15), (0.03, 0.172)], 9, STONE, smooth=False, ripple=lambda a, k: 1 + 0.07 * math.sin(a * 3 + k * 5))
b.part = 0

ob = b.object('siege')
kit.unwrap(ob, 0.004, 60)
maps = kit.bakes(ob, 512, samples=24, edge=0.01)
p = kit.Paint(maps)
pos = maps['p']
p.plain(WOOD, '#7a5531', 0.82, vary=0.6, scale=9, wear='#b98f5c')
p.plain(DARK, '#4f3722', 0.85, vary=0.6, scale=9, wear='#8c6a44')
p.plain(IRON, '#5b616b', 0.42, vary=0.6, scale=20, wear='#c3c9d2', blue=0.85)
p.plain(ROPE, '#a98d5e', 0.95, vary=0.6, scale=40, wear='#d2b885', relief=0.01)
p.plain(GOLD, '#d9a441', 0.3, vary=0.4, wear='#fff0c0', blue=0.9)
p.plain(STONE, '#7d7a74', 0.9, vary=0.7, scale=12, wear='#aaa69c')
sel = np.flatnonzero(maps['id'] == ROPE)
p.colour[sel] *= (0.72 + 0.4 * (np.sin((pos[sel, 0] * 260 + pos[sel, 2] * 160 + pos[sel, 1] * 120)) > 0))[:, None]
sel = np.flatnonzero(maps['id'] == CLOTH)
q = pos[sel]
weave = fbm(q * 70, 2, 3)
fold = fbm(q * np.array([[16, 16, 4]]), 3, 9)
p.colour[sel] = ((0.55 + 0.55 * fold + 0.25 * weave) + maps['edge'][sel] * 0.4)[:, None] * 0.62
p.team[sel] = 1
p.rough[sel] = 0.85
p.finish(out, 'siege', shelter=0.75, metal=True)
kit.look(ob, out, 'siege', pitch=30, yaw=40, width=700, height=700)
kit.export([ob], out, 'siege')
print('done siege')
