"""
A mounted knight and a standard, for the squads of the hex map.

  blender -b --factory-startup -P rider.py -- <out folder>

Faces -Y. The horse wears a long cloth in the kingdom's colour, so a squad's
side reads at a glance even when it is a finger wide on the screen.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm, mix, rgb, smoothstep  # noqa: E402

out = sys.argv[sys.argv.index('--') + 1:][0]
os.makedirs(out, exist_ok=True)
kit.start(2)
HORSE, CLOTH, STEEL, GOLD, LEATHER, WOOD, CAPE = range(7)
b = kit.Build()


def oval(y, z, rx, rz, n=10, lean=0.0):
    return [(math.cos(a) * rx, y + math.sin(a) * rz * math.sin(lean), z + math.sin(a) * rz * math.cos(lean)) for a in np.arange(n) / n * math.tau]


# ── Horse ──
b.loft([oval(-0.27, 0.37, 0.05, 0.08), oval(-0.22, 0.37, 0.095, 0.115), oval(-0.05, 0.355, 0.1, 0.11), oval(0.14, 0.37, 0.105, 0.115), oval(0.25, 0.37, 0.08, 0.095), oval(0.3, 0.37, 0.03, 0.04)], HORSE)
# Neck and head, arched, looking ahead.
b.loft([oval(-0.18, 0.40, 0.075, 0.13, lean=-0.75), oval(-0.27, 0.52, 0.055, 0.1, lean=-0.55), oval(-0.335, 0.63, 0.042, 0.075, lean=-0.35), oval(-0.36, 0.69, 0.036, 0.055, lean=0.1)], HORSE)
b.loft([oval(-0.33, 0.70, 0.038, 0.05, lean=0.4), oval(-0.39, 0.675, 0.042, 0.05, lean=0.5), oval(-0.455, 0.615, 0.028, 0.034, lean=0.7), oval(-0.5, 0.572, 0.026, 0.028, lean=0.8)], CLOTH)
for s in (-1, 1):
    b.limb([(s * 0.024, -0.325, 0.735), (s * 0.03, -0.33, 0.79)], [0.014, 0.002], HORSE, 5)
# Mane.
b.loft([[(-0.012, -0.10, 0.52), (0.012, -0.10, 0.52), (0.0, -0.08, 0.57)], [(-0.012, -0.21, 0.63), (0.012, -0.21, 0.63), (0.0, -0.18, 0.69)], [(-0.01, -0.30, 0.73), (0.01, -0.30, 0.73), (0.0, -0.29, 0.79)]], LEATHER)
# Legs: one forefoot raised, as if about to go.
b.limb([(-0.06, -0.2, 0.34), (-0.065, -0.21, 0.19), (-0.065, -0.2, 0.06), (-0.065, -0.215, 0.0)], [0.045, 0.026, 0.02, 0.032], HORSE)
b.limb([(0.06, -0.2, 0.34), (0.065, -0.3, 0.24), (0.065, -0.27, 0.13), (0.065, -0.25, 0.09)], [0.045, 0.026, 0.02, 0.03], HORSE)
b.limb([(-0.065, 0.2, 0.34), (-0.068, 0.17, 0.2), (-0.068, 0.225, 0.08), (-0.068, 0.2, 0.0)], [0.055, 0.03, 0.02, 0.032], HORSE)
b.limb([(0.065, 0.2, 0.34), (0.068, 0.23, 0.2), (0.068, 0.29, 0.09), (0.068, 0.265, 0.0)], [0.055, 0.03, 0.02, 0.032], HORSE)
b.limb([(0, 0.29, 0.42), (0, 0.36, 0.38), (0.01, 0.38, 0.25), (0.0, 0.36, 0.13)], [0.02, 0.034, 0.03, 0.006], LEATHER, 6)


# Caparison: a cloth over back and flanks, rippling at the hem.
def drape(y, top, half, hem, wave):
    pts = []
    for i in range(13):
        k = i / 12 * 2 - 1
        a = abs(k)
        if a < 0.42:
            x, z = math.sin(a / 0.42 * math.pi / 2) * half, top - (1 - math.cos(a / 0.42 * math.pi / 2)) * half
        else:
            t = (a - 0.42) / 0.58
            x = half + t * 0.035 + math.sin(y * 34 + t * 2) * 0.012 * t * wave
            z = (top - half) + (hem - (top - half)) * t
        pts.append((math.copysign(x, k) if a else 0.0, y, z))
    return pts


b.loft([drape(-0.285, 0.475, 0.085, 0.2, 1), drape(-0.2, 0.495, 0.118, 0.13, 1), drape(-0.1, 0.485, 0.122, 0.15, 1), drape(0.0, 0.478, 0.12, 0.16, 1), drape(0.1, 0.485, 0.125, 0.14, 1), drape(0.2, 0.495, 0.128, 0.12, 1), drape(0.31, 0.45, 0.09, 0.17, 1)], CLOTH, closed=False)
# Cloth over the neck.
b.loft([[(math.sin(t) * 0.085, -0.17 - 0.04 * math.cos(t), 0.47 + 0.115 * math.cos(t)) for t in np.linspace(-2.2, 2.2, 9)], [(math.sin(t) * 0.066, -0.27 - 0.03 * math.cos(t), 0.565 + 0.09 * math.cos(t)) for t in np.linspace(-2.2, 2.2, 9)], [(math.sin(t) * 0.05, -0.335, 0.655 + 0.07 * math.cos(t)) for t in np.linspace(-2.2, 2.2, 9)]], CLOTH, closed=False)
b.box((0, 0.0, 0.478), (0.13, 0.2, 0.03), LEATHER)

# ── Rider ──
Y = 0.0
b.loft([oval2 for oval2 in [[(math.cos(a) * rx, Y + math.sin(a) * ry, z) for a in np.arange(10) / 10 * math.tau] for rx, ry, z in ((0.082, 0.07, 0.48), (0.07, 0.056, 0.56), (0.088, 0.066, 0.66), (0.08, 0.055, 0.715), (0.035, 0.035, 0.74))]], STEEL)
b.loft([[(math.cos(a) * rx, Y + math.sin(a) * ry, z) for a in np.arange(12) / 12 * math.tau] for rx, ry, z in ((0.13, 0.115, 0.42), (0.1, 0.085, 0.5), (0.075, 0.062, 0.565), (0.092, 0.07, 0.66), (0.075, 0.05, 0.7))], CLOTH, caps=False)
b.loft([[(math.cos(a) * r, Y + math.sin(a) * r * 0.85, z) for a in np.arange(10) / 10 * math.tau] for r, z in ((0.078, 0.545), (0.08, 0.56), (0.075, 0.575))], GOLD, caps=False)
# Helmet: a pointed bucket with a gilt band and an eye slit.
b.lathe((0, Y - 0.005, 0.735), [(0.046, 0.0), (0.054, 0.03), (0.055, 0.075), (0.04, 0.115), (0.004, 0.145)], 10, STEEL)
b.lathe((0, Y - 0.005, 0.735), [(0.057, 0.062), (0.058, 0.076)], 10, GOLD, top=False)
b.box((0, Y - 0.056, 0.782), (0.07, 0.012, 0.012), LEATHER, bottom=True)
b.limb([(0, Y + 0.01, 0.87), (0, Y + 0.045, 0.93), (0, Y + 0.1, 0.92), (0, Y + 0.135, 0.86)], [0.01, 0.026, 0.022, 0.003], CAPE, 6)
for s in (-1, 1):
    b.lathe((s * 0.098, Y, 0.655), [(0.045, 0.0), (0.04, 0.03), (0.015, 0.052)], 8, STEEL)
    b.limb([(s * 0.075, Y - 0.01, 0.5), (s * 0.145, Y - 0.07, 0.42), (s * 0.15, Y - 0.05, 0.27), (s * 0.15, Y - 0.1, 0.25)], [0.045, 0.036, 0.024, 0.02], STEEL)
# Right arm holds a lance upright; left arm carries the shield.
b.limb([(0.1, Y, 0.67), (0.145, Y - 0.02, 0.57), (0.15, Y - 0.11, 0.56)], [0.032, 0.026, 0.022], STEEL)
b.limb([(0.15, Y - 0.115, 0.3), (0.155, Y - 0.115, 0.7), (0.165, Y - 0.125, 1.18)], [0.011, 0.012, 0.007], WOOD, 6)
b.lathe((0.166, Y - 0.126, 1.17), [(0.006, 0.0), (0.02, 0.03), (0.003, 0.12)], 6, STEEL, top=False)
b.loft([[(0.166, Y - 0.12, 1.15), (0.166, Y - 0.12, 1.02)], [(0.17, Y - 0.03, 1.14), (0.172, Y - 0.03, 1.035)], [(0.158, Y + 0.06, 1.12), (0.16, Y + 0.06, 1.05)], [(0.168, Y + 0.15, 1.095), (0.168, Y + 0.15, 1.08)]], CLOTH, closed=False)
b.limb([(-0.1, Y, 0.67), (-0.15, Y - 0.03, 0.58), (-0.13, Y - 0.12, 0.56)], [0.032, 0.026, 0.022], STEEL)
# Heater shield, held to the front left.
b.push((-0.17, Y - 0.12, 0.56), -0.55)
shape = [(-0.085, 0.1), (-0.09, 0.0), (-0.06, -0.09), (0.0, -0.15), (0.06, -0.09), (0.09, 0.0), (0.085, 0.1), (0.0, 0.115)]
b.prism(shape, -0.02, 0.0, GOLD, back=True)
b.prism([(x * 0.82, z * 0.84) for x, z in shape], -0.026, -0.01, CLOTH)
b.prism([(-0.012, -0.08), (0.012, -0.08), (0.012, 0.075), (-0.012, 0.075)], -0.031, -0.02, GOLD)
b.prism([(-0.05, 0.02), (0.05, 0.02), (0.05, 0.044), (-0.05, 0.044)], -0.031, -0.02, GOLD)
b.pop()
# Cape, spread over the horse's rump.
b.loft([[(math.sin(t) * w, Y + d + 0.02 * math.cos(t * 3), z - 0.02 * abs(math.sin(t))) for t in np.linspace(-1.35, 1.35, 9)] for w, d, z in ((0.07, 0.045, 0.715), (0.1, 0.1, 0.63), (0.14, 0.18, 0.545), (0.165, 0.27, 0.49))], CAPE, closed=False)

rider = b.object('rider')
kit.unwrap(rider, 0.004, 60)

# ── Standard ──
s = kit.Build()
s.limb([(0, 0, 0), (0, 0, 0.9), (0, 0, 1.72)], [0.016, 0.015, 0.011], WOOD, 6)
s.lathe((0, 0, 1.72), [(0.01, 0.0), (0.026, 0.03), (0.003, 0.12)], 6, GOLD, top=False)
s.limb([(-0.2, -0.012, 1.63), (0.2, -0.012, 1.63)], [0.011, 0.011], GOLD, 6)
rows = [(1.62, 0.18), (1.48, 0.178), (1.34, 0.175), (1.2, 0.172), (1.1, 0.168)]
sheet = [[(x * w / 0.18, -0.026 - 0.018 * math.sin(k * 1.6 + x * 10), z - (0.09 * (1 - abs(x) / 0.18) if k == 4 else 0)) for x in np.linspace(-0.18, 0.18, 7)] for k, (z, w) in enumerate(rows)]
s.loft(sheet, CLOTH, closed=False)
standard = s.object('standard')
kit.unwrap(standard, 0.004, 60)


def paint_all(ob, name, size):
    maps = kit.bakes(ob, size, samples=24, edge=0.008)
    p = kit.Paint(maps)
    pos = maps['p']
    p.plain(HORSE, '#4a2f1e', 0.7, vary=0.5, scale=10, wear='#8a6243')
    p.plain(LEATHER, '#241712', 0.8, vary=0.6)
    p.plain(WOOD, '#6d4a2a', 0.8, vary=0.5, wear='#b08a58')
    p.plain(STEEL, '#9aa2ae', 0.32, vary=0.5, scale=22, wear='#f2f4f8', blue=0.9)
    p.plain(GOLD, '#d9a441', 0.3, vary=0.4, wear='#fff0c0', blue=0.9)
    for mat, tone in ((CLOTH, 1.0), (CAPE, 0.8)):
        sel = np.flatnonzero(maps['id'] == mat)
        if not len(sel):
            continue
        q = pos[sel]
        weave = fbm(q * 70, 2, 3)
        fold = fbm(q * np.array([[16, 16, 4]]), 3, 9)
        shade = tone * (0.55 + 0.55 * fold + 0.25 * weave) + maps['edge'][sel] * 0.4
        p.colour[sel] = shade[:, None] * np.array([[0.62, 0.62, 0.62]])
        p.team[sel] = 1
        p.rough[sel] = 0.85
        p.height[sel] = weave * 0.002
    # Gold hem on the horse's cloth.
    sel = np.flatnonzero(maps['id'] == CLOTH)
    if name == 'rider':
        z = pos[sel]
        hem = (z[:, 2] < 0.2) & (z[:, 2] > 0.165) & (np.abs(z[:, 0]) > 0.1)
    else:
        z = pos[sel]
        hem = np.abs(z[:, 0]) > 0.15
        # A gilt device in the middle: a fleur of three petals and a band.
        u, v = z[:, 0], z[:, 2] - 1.36
        petal = (np.abs(u) < 0.03 * np.clip(1.2 - np.abs(v - 0.03) * 12, 0, 1) + 0.004) & (np.abs(v) < 0.11)
        side = np.abs(np.hypot(np.abs(u) - 0.05, v - 0.015) - 0.032) < 0.012
        band = (np.abs(v + 0.03) < 0.011) & (np.abs(u) < 0.06)
        hem = hem | petal | (side & (v > -0.02)) | band
    hem = sel[hem]
    p.colour[hem] = rgb('#d9a441')
    p.team[hem] = 0
    p.blue[hem] = 0.6
    p.rough[hem] = 0.4
    p.finish(out, name, shelter=0.75, metal=True)


paint_all(rider, 'rider', 512)
kit.look(rider, out, 'rider', pitch=34, yaw=35, width=700, height=700)
import bpy  # noqa: E402
for o in list(bpy.data.objects):
    if o.type in ('CAMERA', 'LIGHT'):
        bpy.data.objects.remove(o)
rider.hide_render = True
paint_all(standard, 'standard', 256)
kit.export([rider], out, 'rider')
kit.export([standard], out, 'standard')
