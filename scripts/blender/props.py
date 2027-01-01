"""
The smaller buildings of the hex map.

  blender -b --factory-startup -P props.py -- <bridge|tower|crystals|ruin|shrine> <out folder>
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm, mix, rgb, smoothstep  # noqa: E402

name, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
kit.start(2)
WALL, TRIM, PAVE, GLOW, GOLD, DARK, ROCK = range(7)
b = kit.Build()
rng = np.random.default_rng(sum(map(ord, name)))


def crystal(x, y, z, r, h, pitch=0.0, roll=0.0, n=6, mat=GLOW, tip=0.28):
    b.push((x, y, z), rng.uniform(0, 1))
    b.lean(pitch, roll)
    b.lathe((0, 0, 0), [(r * 0.72, -0.06), (r, h * 0.18), (r * 0.86, h * (1 - tip)), (0.004, h)], n, mat, smooth=False, top=False)
    b.pop()


def rubble(count, r0, r1, size):
    for _ in range(count):
        a, r = rng.uniform(0, 6.28), rng.uniform(r0, r1)
        s = size * rng.uniform(0.5, 1.2)
        b.push((math.cos(a) * r, math.sin(a) * r, -0.02), rng.uniform(0, 3))
        b.lean(rng.normal() * 0.2, rng.normal() * 0.2)
        b.box((0, 0, 0), (s, s * rng.uniform(0.6, 1), s * rng.uniform(0.5, 0.9)), TRIM, taper=0.88)
        b.pop()


if name == 'bridge':
    # Spans along x. The deck rises over a round arch.
    L, W, RISE, END = 1.28, 0.42, 0.34, 0.05
    deck = lambda x: END + (RISE - END) * (1 - (x / L) ** 2) ** 1.0
    xs = np.linspace(-L, L, 19)
    under = [(0.7 * math.cos(a), -0.42 + 0.62 * math.sin(a)) for a in np.linspace(0, math.pi, 15)]
    outline = [(x, deck(x)) for x in xs] + [(L, -0.5), (0.7, -0.5)] + under + [(-0.7, -0.5), (-L, -0.5)]
    b.prism(outline[::-1], -W, W, WALL, back=True)
    # Ring of arch stones, proud of the wall.
    for i in range(11):
        a0, a1 = math.pi * i / 11 + 0.02, math.pi * (i + 1) / 11 - 0.02
        q = [(r * math.cos(a), -0.42 + (r - 0.08) * math.sin(a)) for r, a in ((0.71, a0), (0.86, a0), (0.86, a1), (0.71, a1))]
        for s in (-1, 1):
            y0, y1 = sorted((s * (W - 0.01), s * (W + 0.03)))
            b.prism(q, y0, y1, TRIM, back=True)
    for x0, x1 in zip(xs, xs[1:]):
        # Paving, and a parapet each side that follows the curve.
        z0, z1 = deck(x0), deck(x1)
        b.prism([(x0, z0), (x1, z1), (x1, z1 + 0.025), (x0, z0 + 0.025)], -W * 0.9, W * 0.9, PAVE, back=True)
        for s in (-1, 1):
            y0, y1 = sorted((s * (W + 0.02), s * (W - 0.09)))
            b.prism([(x0, z0 - 0.03), (x1, z1 - 0.03), (x1, z1 + 0.13), (x0, z0 + 0.13)], y0, y1, WALL, back=True)
            y0, y1 = sorted((s * (W + 0.045), s * (W - 0.115)))
            b.prism([(x0, z0 + 0.13), (x1, z1 + 0.13), (x1, z1 + 0.165), (x0, z0 + 0.165)], y0, y1, TRIM, back=True)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.push((sx * L, sy * (W - 0.03), -0.2))
            b.box((0, 0, 0), (0.2, 0.2, 0.52), WALL)
            b.box((0, 0, 0.52), (0.25, 0.25, 0.05), TRIM, bottom=True)
            b.box((0, 0, 0.57), (0.19, 0.19, 0.07), TRIM, taper=0.3)
            b.pop()
elif name == 'tower':
    # A stepped round platform with a ring of stubs, and the crystal held in a stone clasp.
    n = 16
    b.lathe((0, 0, 0), [(1.18, -0.1), (1.18, 0.09), (1.13, 0.12), (0.98, 0.12), (0.98, 0.22), (0.94, 0.25), (0.8, 0.25)], n, TRIM, smooth=False, top=False)
    b.lathe((0, 0, 0), [(0.8, 0.25), (0.8, 0.4), (0.77, 0.43), (0.5, 0.43)], n, WALL, smooth=False, top=False)
    b.lathe((0, 0, 0), [(0.52, 0.43), (0.46, 0.5), (0.4, 0.74), (0.46, 0.8), (0.46, 0.86), (0.36, 0.9)], 12, WALL, smooth=False)
    for i in range(8):
        a = i / 8 * math.tau + 0.2
        b.push((math.cos(a) * 1.06, math.sin(a) * 1.06, 0.1), a)
        h = 0.26 if i % 2 else 0.16
        b.box((0, 0, 0), (0.17, 0.2, h), WALL, taper=0.92)
        b.box((0, 0, h), (0.2, 0.23, 0.04), TRIM, bottom=True)
        b.pop()
        b.push((math.cos(a + 0.39) * 0.68, math.sin(a + 0.39) * 0.68, 0.42), a + 0.39)
        b.box((0, 0, 0), (0.12, 0.16, 0.34), TRIM, taper=0.72)
        b.pop()
        b.prism([(-0.05, 0.52), (0.05, 0.52), (0.05, 0.66), (0, 0.72), (-0.05, 0.66)], -0.455, -0.4, GLOW) if i == 0 else None
    for i in range(4):
        a = i / 4 * math.tau + math.pi / 4
        b.push((math.cos(a) * 0.26, math.sin(a) * 0.26, 0.86), a)
        b.lean(0, -0.12)
        b.box((0, 0, 0), (0.1, 0.13, 0.42), TRIM, taper=0.4)
        b.pop()
    b.lathe((0, 0, 0.86), [(0.2, 0.0), (0.25, 0.22), (0.235, 1.25), (0.21, 1.42)], 6, GLOW, smooth=False, top=False)
    b.lathe((0, 0, 0.86), [(0.25, 1.32), (0.285, 1.36), (0.285, 1.46), (0.2, 1.52)], 6, TRIM, smooth=False)
    for i in range(6):
        a = i / 6 * math.tau
        b.push((math.cos(a) * 0.2, math.sin(a) * 0.2, 2.34), a)
        b.lean(0, -0.25)
        b.box((0, 0, 0), (0.05, 0.08, 0.22), TRIM, taper=0.25)
        b.pop()
    b.lathe((0, 0, 2.32), [(0.13, 0.0), (0.17, 0.12), (0.004, 0.72)], 6, GLOW, smooth=False, top=False)
elif name == 'crystals':
    b.lathe((0, 0, 0), [(0.5, -0.08), (0.44, 0.06), (0.26, 0.14)], 11, ROCK, smooth=False, ripple=lambda a, k: 1 + 0.16 * math.sin(a * 3 + 1) + 0.1 * math.sin(a * 5))
    crystal(0, 0.02, 0.05, 0.13, 0.86)
    for i in range(6):
        a = i / 6 * math.tau + rng.uniform(-0.2, 0.2)
        r = 0.2
        h = rng.uniform(0.42, 0.66)
        crystal(math.cos(a) * r, math.sin(a) * r, 0.05, rng.uniform(0.07, 0.1), h, -math.sin(a) * 0.42, math.cos(a) * 0.42)
    for i in range(7):
        a = i / 7 * math.tau + 0.4
        crystal(math.cos(a) * 0.36, math.sin(a) * 0.36, 0.0, 0.05, rng.uniform(0.18, 0.32), -math.sin(a) * 0.62, math.cos(a) * 0.62)
elif name == 'ruin':
    # The broken stump of a square tower with its gate still standing.
    for side, tops in enumerate(([0.86, 0.98, 1.02, 0.74], [0.62, 0.42, 0.3, 0.2], [0.22, 0.5, 0.72, 0.9], [0.96, 0.8, 0.86, 1.0])):
        b.push(turn=side * math.pi / 2)
        for i, h in enumerate(tops):
            x = -0.36 + i * 0.24
            z = 0.0
            if side == 0 and i in (1, 2):
                z = 0.52
            b.box((x, -0.42, z), (0.245, 0.17, h - z), WALL, bottom=z > 0)
            b.box((x, -0.42, h), (0.13, 0.15, 0.08), WALL)
        b.pop()
    b.prism([(-0.25, 0.42), (-0.12, 0.56), (0.12, 0.56), (0.25, 0.42), (0.25, 0.62), (0.0, 0.7), (-0.25, 0.62)], -0.54, -0.46, TRIM, back=True)
    for s in (-1, 1):
        b.box((s * 0.29, -0.5, 0), (0.11, 0.1, 0.46), TRIM)
        b.box((s * 0.5, -0.5, 0), (0.22, 0.22, 0.5 + 0.1 * s), WALL, taper=0.86)
    b.add([(-0.4, -0.4, 0.02), (0.4, -0.4, 0.02), (0.4, 0.4, 0.02), (-0.4, 0.4, 0.02)], [(0, 1, 2, 3)], PAVE)
    b.lathe((0, 0.02, 0.0), [(0.14, 0.0), (0.18, 0.12), (0.13, 0.13), (0.02, 0.1)], 10, GLOW, smooth=False, top=False)
    rubble(15, 0.55, 0.85, 0.16)
elif name == 'shrine':
    b.lathe((0, 0, 0), [(0.56, -0.08), (0.56, 0.07), (0.52, 0.1), (0.42, 0.1), (0.42, 0.19), (0.38, 0.22)], 10, TRIM, smooth=False)
    b.lathe((0, 0, 0.2), [(0.26, 0.0), (0.2, 0.08), (0.3, 0.2), (0.34, 0.27), (0.29, 0.28), (0.2, 0.24)], 12, GOLD, smooth=False, top=False)
    b.lathe((0, 0, 0.2), [(0.28, 0.25), (0.001, 0.27)], 12, GLOW, smooth=False, top=False)
    for i in range(5):
        a = i / 5 * math.tau
        b.push((math.cos(a) * 0.46, math.sin(a) * 0.46, 0.08), a)
        b.box((0, 0, 0), (0.1, 0.13, 0.2), WALL, taper=0.86)
        b.box((0, 0, 0.2), (0.12, 0.15, 0.03), TRIM, bottom=True)
        b.pop()
    crystal(0, 0, 0.42, 0.07, 0.62)
    for i in range(5):
        a = i / 5 * math.tau + 0.4
        crystal(math.cos(a) * 0.1, math.sin(a) * 0.1, 0.42, 0.045, rng.uniform(0.28, 0.42), -math.sin(a) * 0.4, math.cos(a) * 0.4)

SIZE = {'bridge': 512, 'tower': 1024, 'crystals': 256, 'ruin': 512, 'shrine': 512}[name]
ob = b.object(name)
kit.unwrap(ob, 0.004)
maps = kit.bakes(ob, SIZE, samples=24, edge=0.018)
paint = kit.Paint(maps)
low = {'bridge': -0.45}.get(name, 0.0)
paint.stone(WALL, base='#a59a88', dark='#706759', row=0.085, width=0.16, base_z=low)
paint.stone(TRIM, base='#b8ab95', dark='#8b7f6d', light='#d8cab0', row=0.13, width=0.24, moss=0.4, base_z=low)
paint.stone(PAVE, base='#ab9c86', dark='#7c6e5c', light='#c0b196', row=0.12, width=0.15, moss=0.2, base_z=-9)
paint.stone(ROCK, base='#6f6a68', dark='#4a4648', light='#a59c90', row=0.3, width=0.4, moss=0.5)
paint.plain(GOLD, '#c08a35', 0.35, wear='#ffe0a0', vary=0.7)
paint.plain(DARK, '#2a2622')

# Crystal: deep inside, bright along its edges and towards the tip.
sel = np.flatnonzero(maps['id'] == GLOW)
if len(sel):
    p = maps['p'][sel]
    deep, mid, pale = {'shrine': ('#a85a08', '#ffac35', '#fff0c0'), 'ruin': ('#b04a08', '#ff8a2a', '#ffd9a0')}.get(name, ('#1546c8', '#3f8dff', '#d8f1ff'))
    vein = fbm(p * np.array([[9, 9, 3]]), 4, 5)
    k = np.clip(vein * 0.9 - 0.1 + maps['edge'][sel] * 0.75, 0, 1)
    col = mix(rgb(deep)[None], rgb(mid)[None], smoothstep(0.1, 0.55, k))
    col = mix(col, rgb(pale)[None], smoothstep(0.55, 1.0, k))
    paint.colour[sel] = col
    paint.blue[sel] = 0.35 + 0.65 * k
    paint.rough[sel] = 0.18
    paint.height[sel] = 0

if name in ('shrine', 'ruin'):
    paint.firelight([(0, 0, 0.75, 0.9), (0, -0.3, 0.3, 0.6)] if name == 'shrine' else [(0, 0, 0.3, 1.0), (0, -0.7, 0.25, 0.7)], 0.3)
paint.finish(out, name, shelter=0.7, ao_power=1.0)
kit.look(ob, out, name, pitch=36, yaw=28, width=600, height=560)
kit.export([ob], out, name)
