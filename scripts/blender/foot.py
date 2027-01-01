"""
Soldiers on foot for the squads of the hex map: archers, guards behind tall
shields, and barbarians.

  blender -b --factory-startup -P foot.py -- <archer|guard|raider> <out folder>

They face -Y. Moving parts are numbered as FOOT in materials.ts expects: 1 and
2 the legs, 3 the right arm with its weapon, 4 the left arm, 6 to 7 loose cloth.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm, rgb  # noqa: E402

who, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
kit.start(2)
SKIN, CLOTH, STEEL, GOLD, LEATHER, WOOD, CAPE, FUR, LINEN = range(9)
b = kit.Build()
TAU = math.tau


def ring(rx, ry, z, y=0.0, n=10, x=0.0):
    return [(x + math.cos(a) * rx, y + math.sin(a) * ry, z) for a in np.arange(n) / n * TAU]


def legs(mat, boot, wide=0.06, thick=1.0):
    for s, part in ((-1, 1), (1, 2)):
        b.part = part
        b.limb([(s * 0.05, 0.0, 0.29), (s * wide, -0.02, 0.16), (s * (wide + 0.004), 0.01, 0.06)], [0.055 * thick, 0.042 * thick, 0.033 * thick], mat, 7)
        b.limb([(s * (wide + 0.004), 0.012, 0.1), (s * (wide + 0.004), 0.005, 0.02)], [0.04 * thick, 0.038 * thick], boot, 7)
        b.box((s * (wide + 0.006), -0.022, 0.0), (0.06 * thick, 0.11, 0.035), boot, taper=0.8)
    b.part = 0


def skirt(low, half, top=0.35, flare=1.0):
    """Cloth from the belt down, in folds that swing a little."""
    rows = []
    for k, z in enumerate(np.linspace(top, low, 4)):
        t = k / 3
        rows.append([(math.cos(a) * (0.085 + half * t * flare) * (1 + 0.07 * t * math.sin(a * 7)), math.sin(a) * (0.066 + half * 0.8 * t * flare) * (1 + 0.07 * t * math.sin(a * 7 + 1)), z) for a in np.arange(18) / 18 * TAU])
    b.part = lambda x, y, z: 6 + max(0.0, min(0.6, (top - z) / (top - low) * 0.6))
    b.loft(rows, CLOTH, caps=False)
    b.part = 0


def cloak(width, low, mat=CAPE, top=0.53, back=0.05):
    rows = []
    for k, z in enumerate(np.linspace(top, low, 6)):
        t = k / 5
        w = 0.1 + (width - 0.1) * t ** 0.7
        rows.append([(math.sin(a) * w, back + 0.04 + 0.08 * t + 0.018 * math.sin(a * 6) * t - 0.07 * (1 - math.cos(a)) * 0.9, z) for a in np.linspace(-1.35, 1.35, 11)])
    b.part = lambda x, y, z: 6 + max(0.0, min(0.99, (top - z) / (top - low)))
    b.loft(rows, mat, closed=False)
    b.part = 0


def archer():
    legs(LINEN, LEATHER)
    b.loft([ring(0.078, 0.06, 0.27), ring(0.07, 0.054, 0.35), ring(0.088, 0.064, 0.46), ring(0.08, 0.055, 0.52), ring(0.036, 0.034, 0.55)], LEATHER)
    skirt(0.17, 0.06)
    b.loft([ring(0.084, 0.067, 0.34), ring(0.086, 0.069, 0.358), ring(0.082, 0.066, 0.375)], GOLD, caps=False)
    # Cloth over chest and shoulders, and the hood.
    b.loft([ring(0.118, 0.09, 0.455), ring(0.112, 0.084, 0.5), ring(0.07, 0.06, 0.545), ring(0.05, 0.05, 0.57)], CLOTH, caps=False)
    b.lathe((0, -0.012, 0.555), [(0.04, 0.0), (0.045, 0.04), (0.038, 0.085), (0.012, 0.11)], 10, SKIN)
    hood = []
    for z, r, y, gap in ((0.545, 0.062, 0.0, 0.55), (0.59, 0.066, 0.004, 0.75), (0.635, 0.064, 0.01, 0.7), (0.672, 0.05, 0.02, 0.45), (0.695, 0.022, 0.04, 0.1)):
        hood.append([(math.sin(a) * r, y + math.cos(a) * r * 1.02, z) for a in np.linspace(-math.pi + gap, math.pi - gap, 13)])
    b.loft(hood, CLOTH, closed=False)
    cloak(0.16, 0.15)
    # Quiver across the back.
    b.push((0.06, 0.1, 0.4), 0)
    b.lean(-0.15, -0.5)
    b.lathe((0, 0, -0.14), [(0.026, 0), (0.034, 0.03), (0.036, 0.23), (0.04, 0.24)], 8, LEATHER)
    for i in range(5):
        a = i / 5 * TAU
        b.limb([(math.cos(a) * 0.016, math.sin(a) * 0.016, 0.1), (math.cos(a) * 0.022, math.sin(a) * 0.022, 0.16)], [0.004, 0.004], WOOD, 4)
        b.box((math.cos(a) * 0.022, math.sin(a) * 0.022, 0.15), (0.016, 0.006, 0.035), LINEN)
    b.pop()
    # Left arm holds the bow out in front; the right draws the string.
    b.part = 4
    b.limb([(-0.095, -0.005, 0.5), (-0.1, -0.11, 0.49), (-0.085, -0.215, 0.5)], [0.033, 0.026, 0.021], LINEN, 7)
    b.limb([(-0.098, -0.12, 0.49), (-0.088, -0.2, 0.498)], [0.031, 0.027], LEATHER, 7)
    b.lathe((-0.085, -0.222, 0.482), [(0.02, 0), (0.023, 0.018), (0.016, 0.036)], 7, SKIN)
    curve = [(-0.085, -0.222 + 0.15 * (abs(t) ** 2.1) - 0.035 * max(0, abs(t) - 0.86) / 0.14, 0.5 + t * 0.34) for t in np.linspace(-1, 1, 15)]
    b.limb(curve, [0.006 + 0.009 * (1 - abs(t) ** 2) for t in np.linspace(-1, 1, 15)], WOOD, 6)
    b.limb([(-0.085, -0.222, 0.455), (-0.085, -0.222, 0.545)], [0.018, 0.018], LEATHER, 6)
    b.limb([curve[0], (-0.02, -0.04, 0.503), curve[-1]], [0.0025] * 3, LINEN, 4)
    b.limb([(-0.02, -0.04, 0.503), (-0.092, -0.3, 0.5)], [0.0045, 0.0045], WOOD, 5)
    b.lathe((-0.0925, -0.3, 0.494), [(0.011, 0), (0.002, 0.012)], 4, STEEL)
    b.limb([(0.095, 0.0, 0.5), (0.13, 0.035, 0.49), (0.0, -0.035, 0.503)], [0.033, 0.027, 0.02], LINEN, 7)
    b.lathe((-0.012, -0.038, 0.487), [(0.017, 0), (0.021, 0.016), (0.014, 0.032)], 7, SKIN)
    b.part = 0


def guard():
    legs(STEEL, STEEL, 0.064, 1.15)
    b.loft([ring(0.088, 0.07, 0.27), ring(0.08, 0.064, 0.35), ring(0.106, 0.08, 0.47), ring(0.096, 0.07, 0.535), ring(0.04, 0.04, 0.565)], STEEL)
    skirt(0.14, 0.07, 0.36)
    b.loft([ring(0.092, 0.075, 0.345), ring(0.095, 0.078, 0.365), ring(0.09, 0.073, 0.385)], GOLD, caps=False)
    # Tabard over the plate.
    for y0, sign in ((-1, -1), (1, 1)):
        b.loft([[(x * w, sign * (0.083 * math.cos(x * 0.9) + d), z) for x in np.linspace(-1, 1, 7)] for w, d, z in ((0.07, -0.012, 0.535), (0.075, 0.004, 0.46), (0.066, -0.01, 0.38))], CLOTH, closed=False)
    for s in (-1, 1):
        b.lathe((s * 0.118, 0, 0.47), [(0.06, 0.0), (0.056, 0.035), (0.035, 0.062), (0.005, 0.072)], 10, STEEL)
        b.lathe((s * 0.118, 0, 0.47), [(0.064, 0.0), (0.063, 0.012)], 10, GOLD, top=False)
    # A great helm with a brass cross and a crest in the kingdom's colour.
    b.lathe((0, -0.004, 0.555), [(0.048, 0.0), (0.06, 0.02), (0.062, 0.09), (0.05, 0.128), (0.005, 0.145)], 12, STEEL)
    b.lathe((0, -0.004, 0.555), [(0.065, 0.066), (0.066, 0.08)], 12, GOLD, top=False)
    b.box((0, -0.066, 0.57), (0.011, 0.01, 0.1), GOLD)
    b.box((0, -0.0665, 0.607), (0.08, 0.008, 0.011), LEATHER, bottom=True)
    b.part = lambda x, y, z: 6 + max(0.0, min(0.4, y * 3))
    b.loft([[(-0.009, y, z0), (0.009, y, z0), (0.011, y, z1), (-0.011, y, z1)] for y, z0, z1 in ((-0.055, 0.66, 0.72), (0.0, 0.695, 0.775), (0.055, 0.67, 0.765), (0.1, 0.61, 0.7), (0.12, 0.56, 0.62))], CAPE)
    b.part = 0
    cloak(0.17, 0.1, CAPE, 0.53, 0.07)
    # Spear in the right hand.
    b.part = 3
    b.limb([(0.12, 0.0, 0.49), (0.165, -0.02, 0.38), (0.15, -0.12, 0.37)], [0.036, 0.031, 0.026], STEEL, 7)
    b.lathe((0.15, -0.13, 0.35), [(0.022, 0), (0.026, 0.02), (0.02, 0.042)], 7, STEEL)
    b.limb([(0.15, -0.13, 0.02), (0.15, -0.13, 1.02)], [0.011, 0.01], WOOD, 6)
    b.loft([[(0.15 - w, -0.13, z), (0.15, -0.13 - w * 0.35, z), (0.15 + w, -0.13, z), (0.15, -0.13 + w * 0.35, z)] for w, z in ((0.012, 1.0), (0.034, 1.05), (0.026, 1.11), (0.002, 1.2))], STEEL, smooth=False)
    b.lathe((0.15, -0.13, 0.965), [(0.018, 0), (0.02, 0.02), (0.014, 0.04)], 7, GOLD)
    # The tall shield covers him from chin to shin.
    b.part = 4
    b.limb([(-0.12, 0.0, 0.49), (-0.155, -0.05, 0.39), (-0.09, -0.13, 0.36)], [0.036, 0.031, 0.026], STEEL, 7)

    def shield(scale, y, mat, grow=1.0):
        rows = []
        for z in np.linspace(0.06, 0.53, 7):
            t = (z - 0.06) / 0.47
            w = 0.135 * scale * (0.86 + 0.14 * min(1, t * 3)) * (1 - 0.1 * max(0, t - 0.85) / 0.15)
            zz = 0.295 + (z - 0.295) * (1 - (1 - scale) * 0.55)
            rows.append([(-0.055 + x * w, y + 0.045 * x * x * grow, zz) for x in np.linspace(-1, 1, 9)])
        b.loft(rows, mat, closed=False)
        return rows
    front = shield(1.0, -0.175, GOLD)
    rear = shield(1.0, -0.158, WOOD)
    edge = lambda q: [q[0][i] for i in range(9)] + [q[k][8] for k in range(1, 7)] + [q[6][i] for i in range(7, -1, -1)] + [q[k][0] for k in range(5, 0, -1)]
    b.loft([edge(front), edge(rear)], GOLD, caps=False)
    shield(0.86, -0.181, CLOTH)
    b.lathe((-0.055, -0.18, 0.275), [(0.0, 0.0)] * 2, 4, GOLD)
    b.push((-0.055, -0.176, 0.31))
    b.lean(math.pi / 2, 0)
    b.lathe((0, 0, 0), [(0.042, 0.0), (0.038, 0.018), (0.02, 0.034), (0.002, 0.04)], 10, GOLD)
    b.pop()
    b.box((-0.055, -0.186, 0.1), (0.014, 0.008, 0.39), GOLD)
    b.part = 0


def raider():
    legs(LEATHER, FUR, 0.072, 1.2)
    b.loft([ring(0.092, 0.074, 0.27), ring(0.092, 0.074, 0.36), ring(0.118, 0.086, 0.48), ring(0.108, 0.074, 0.55), ring(0.046, 0.046, 0.59)], SKIN)
    skirt(0.17, 0.065, 0.35)
    b.loft([ring(0.1, 0.083, 0.325), ring(0.106, 0.088, 0.35), ring(0.1, 0.083, 0.38)], LEATHER, caps=False)
    b.lathe((0, -0.086, 0.335), [(0.0, 0.0)] * 2, 4, GOLD)
    b.box((0, -0.088, 0.332), (0.042, 0.014, 0.042), GOLD, taper=0.9)
    # Straps across the chest, and a mantle of fur.
    b.limb([(-0.09, -0.062, 0.53), (0.0, -0.092, 0.46), (0.085, -0.062, 0.38)], [0.014, 0.014, 0.014], LEATHER, 5, 0.5)
    b.loft([[(math.cos(a) * r * (1 + 0.06 * math.sin(a * 9 + k)), math.sin(a) * r * 0.82 * (1 + 0.06 * math.sin(a * 9 + k)), z) for a in np.arange(20) / 20 * TAU] for k, (r, z) in enumerate(((0.115, 0.49), (0.16, 0.505), (0.165, 0.54), (0.13, 0.585), (0.06, 0.61)))], FUR, caps=False)
    # Head, beard, and a helmet with great horns.
    b.lathe((0, -0.02, 0.585), [(0.042, 0.0), (0.05, 0.04), (0.046, 0.08), (0.02, 0.11)], 10, SKIN)
    b.loft([ring(0.04, 0.028, 0.63, -0.045, 8), ring(0.045, 0.032, 0.605, -0.055, 8), ring(0.032, 0.025, 0.56, -0.066, 8), ring(0.006, 0.006, 0.51, -0.072, 8)], FUR)
    b.lathe((0, -0.015, 0.64), [(0.057, 0.0), (0.057, 0.02), (0.05, 0.05), (0.03, 0.075), (0.003, 0.088)], 11, STEEL)
    b.lathe((0, -0.015, 0.64), [(0.061, 0.0), (0.062, 0.015)], 11, GOLD, top=False)
    b.box((0, -0.075, 0.6), (0.014, 0.01, 0.055), STEEL)
    for s in (-1, 1):
        b.limb([(s * 0.05, -0.012, 0.665), (s * 0.1, -0.014, 0.675), (s * 0.145, -0.03, 0.715), (s * 0.15, -0.06, 0.785)], [0.022, 0.02, 0.014, 0.002], LINEN, 7)
    # A round shield on the back, in their colour.
    b.push((0.0, 0.125, 0.43))
    b.lean(-math.pi / 2, 0)
    b.lathe((0, 0, 0), [(0.14, 0.0), (0.145, 0.016), (0.128, 0.022)], 16, GOLD, top=False)
    b.lathe((0, 0, 0), [(0.13, 0.012), (0.06, 0.03), (0.035, 0.036)], 16, CLOTH)
    b.lathe((0, 0, 0), [(0.036, 0.034), (0.03, 0.055), (0.004, 0.066)], 10, GOLD)
    b.pop()
    # Left arm out for balance.
    b.part = 4
    b.limb([(-0.13, 0.0, 0.52), (-0.19, -0.03, 0.42), (-0.17, -0.13, 0.4)], [0.044, 0.036, 0.026], SKIN, 8)
    b.limb([(-0.187, -0.05, 0.416), (-0.173, -0.115, 0.402)], [0.038, 0.032], LEATHER, 8)
    b.lathe((-0.168, -0.14, 0.382), [(0.022, 0), (0.028, 0.02), (0.02, 0.042)], 7, SKIN)
    # The axe, raised over the right shoulder.
    b.part = 3
    b.limb([(0.13, 0.0, 0.52), (0.2, -0.02, 0.5), (0.2, -0.05, 0.62)], [0.044, 0.036, 0.027], SKIN, 8)
    b.limb([(0.2, -0.025, 0.52), (0.2, -0.045, 0.595)], [0.038, 0.032], LEATHER, 8)
    b.lathe((0.2, -0.052, 0.615), [(0.022, 0), (0.028, 0.02), (0.02, 0.042)], 7, SKIN)
    b.push((0.2, -0.052, 0.637))
    b.lean(0.35, 0.0)
    b.limb([(0, 0, -0.16), (0, 0, 0.38)], [0.013, 0.012], WOOD, 6)
    for s in (-1, 1):
        blade = [(0.0, 0.25), (s * 0.05, 0.235), (s * 0.13, 0.175), (s * 0.155, 0.26), (s * 0.13, 0.345), (s * 0.05, 0.3), (0.0, 0.285)]
        pts = [(0.0, y, z) for y, z in blade]
        thick = [0.016, 0.014, 0.003, 0.002, 0.003, 0.014, 0.016]
        b.add([(t, y, z) for (_, y, z), t in zip(pts, thick)] + [(-t, y, z) for (_, y, z), t in zip(pts, thick)], [tuple(range(7)), tuple(range(13, 6, -1))] + [(i, i + 7, (i + 1) % 7 + 7, (i + 1) % 7) for i in range(7)], STEEL)
    b.lathe((0, 0, 0.24), [(0.02, 0), (0.021, 0.055)], 7, GOLD)
    b.pop()
    b.part = 0


{'archer': archer, 'guard': guard, 'raider': raider}[who]()
ob = b.object(who)
kit.unwrap(ob, 0.004, 60)
maps = kit.bakes(ob, 512, samples=24, edge=0.008)
p = kit.Paint(maps)
pos = maps['p']
p.plain(SKIN, '#b98562', 0.7, vary=0.35, scale=16, wear='#dca684')
p.plain(LEATHER, '#3d2818', 0.8, vary=0.6, wear='#7d5634')
p.plain(WOOD, '#6d4a2a', 0.8, vary=0.5, wear='#b08a58')
p.plain(STEEL, '#9aa2ae', 0.32, vary=0.5, scale=22, wear='#f2f4f8', blue=0.9)
p.plain(GOLD, '#d9a441', 0.3, vary=0.4, wear='#fff0c0', blue=0.9)
p.plain(LINEN, '#b7a683' if who != 'raider' else '#cdbb95', 0.85, vary=0.4, scale=30)
p.plain(FUR, '#6a4c33', 0.95, vary=0.9, scale=46, wear='#a98259', relief=0.012)
for mat, tone in ((CLOTH, 1.0), (CAPE, 0.78)):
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
p.finish(out, who, shelter=0.75, metal=True)
kit.look(ob, out, who, pitch=28, yaw=32, width=700, height=700)
kit.export([ob], out, who)
print('done', who)
