"""
Builds one kingdom's castle and bakes its pictures.

  blender -b --factory-startup -P castle.py -- <blue|yellow|green|red> <out folder>

A walled court with torch posts and a stair, a tall keep with a pointed roof, a hall,
a gatehouse and slim turrets. The four kingdoms share the parts and differ in
how they are put together.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

team, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
kit.start()
WALL, TRIM, ROOF, GLOW, WOOD, GOLD, PAVE, DARK, EMBER = range(9)
b = kit.Build()
rng = np.random.default_rng({'blue': 1, 'yellow': 2, 'green': 3, 'red': 4}[team])


def arch(x, z, w, h, steps=5):
    """The outline of a pointed-arch opening standing on z."""
    pts = [(x - w / 2, z), (x + w / 2, z)]
    spring = z + h - w * 0.75
    for i in range(steps):
        a = i / steps
        pts.append((x + w / 2 * (1 - a ** 1.6), spring + w * 0.75 * math.sin(a * math.pi / 2)))
    pts.append((x, z + h))
    for i in reversed(range(steps)):
        a = i / steps
        pts.append((x - w / 2 * (1 - a ** 1.6), spring + w * 0.75 * math.sin(a * math.pi / 2)))
    return pts


def window(x, y, z, w=0.09, h=0.2, turn=0.0):
    """A lit window in a wall whose face stands at distance y in front of the axis, on the side `turn`."""
    b.push(turn=turn)
    b.prism(arch(x, z - 0.02, w + 0.055, h + 0.05), -y - 0.018, -y + 0.03, TRIM)
    b.prism(arch(x, z, w, h), -y - 0.022, -y + 0.02, GLOW)
    b.box((x, -y - 0.02, z - 0.045), (w + 0.1, 0.06, 0.028), TRIM, bottom=True)
    b.pop()


def crenels_square(half, z, merlon=0.1, height=0.1, thick=0.06, gap=0.09):
    """Battlements round a square top."""
    n = max(2, int(round((2 * half + gap) / (merlon + gap))))
    step = (2 * half - merlon) / (n - 1)
    for side in range(4):
        b.push(turn=side * math.pi / 2)
        for i in range(n - 1):
            b.box((-half + merlon / 2 + i * step, -half + thick / 2, z), (merlon, thick, height), WALL)
        b.pop()


def crenels_round(r, z, n, height=0.09, thick=0.055):
    for i in range(n):
        b.push(turn=i / n * math.tau)
        b.box((0, -r + thick / 2, z), (math.tau * r / n * 0.55, thick, height), WALL)
        b.pop()


def finial(z, s=1.0):
    b.lathe((0, 0, z), [(0.02 * s, -0.03), (0.022 * s, 0.04 * s), (0.045 * s, 0.075 * s), (0.02 * s, 0.11 * s), (0.012 * s, 0.2 * s), (0.0, 0.26 * s)], 8, GOLD, top=False)


def pyramid(half, z, height, n=4, flare=0.04, mat=ROOF):
    """A pointed roof with a slight flare at the eaves; n sides."""
    r = half / math.cos(math.pi / n)
    turn = math.pi / n
    b.lathe((0, 0, z), [(r * 0.96, -0.05), (r + flare, -0.03), (r + flare, 0.0)], n, TRIM, smooth=False, top=False, turn=turn)
    b.lathe((0, 0, z), [(r + flare, 0.0), (r * 0.72, height * 0.24), (r * 0.36, height * 0.62), (0.012, height)], n, mat, smooth=n > 8, top=False, turn=turn)
    finial(z + height - 0.02, 0.9)


def square_tower(x, y, half, height, roof, turn=0.0, battlements=True, sides=4, windows=2):
    b.push((x, y, 0), turn)
    b.box((0, 0, 0), (half * 2.16, half * 2.16, 0.16), TRIM, taper=0.95)
    b.box((0, 0, 0), (half * 2, half * 2, height), WALL)
    # Quoins: paler stones up the corners.
    for sx in (-1, 1):
        for sy in (-1, 1):
            for k in range(int(height / 0.2)):
                w = 0.1 if k % 2 else 0.07
                b.box((sx * (half - w / 2 + 0.012), sy * (half - 0.05 + 0.012), 0.02 + k * 0.2), (w, 0.1, 0.092), TRIM)
    if battlements:
        top = half * 1.2
        b.box((0, 0, height - 0.14), (half * 2, half * 2, 0.0), WALL)
        # A jutting gallery on little corbels.
        for side in range(4):
            b.push(turn=side * math.pi / 2)
            for i in range(4):
                b.box((-half * 0.84 + i * half * 0.56, -half - 0.03, height - 0.12), (0.055, 0.1, 0.13), TRIM, bottom=True)
            b.pop()
        b.box((0, 0, height), (top * 2, top * 2, 0.14), WALL, bottom=True)
        b.box((0, 0, height + 0.13), (top * 2.05, top * 2.05, 0.03), TRIM, bottom=True)
        crenels_square(top, height + 0.15)
        if roof:
            b.box((0, 0, height + 0.1), (half * 1.7, half * 1.7, 0.14), WALL)
            pyramid(half * 0.9, height + 0.26, roof, sides)
    elif roof:
        pyramid(half, height + 0.02, roof, sides)
    for side in (0, 1, 3):
        for k in range(windows):
            z = height * (0.78 - k * 0.36)
            window(0, half, z - 0.1, 0.1, 0.22, side * math.pi / 2)
    b.pop()


def round_tower(x, y, r, height, roof, n=14, windows=1):
    b.push((x, y, 0))
    b.lathe((0, 0, 0), [(r * 1.14, 0), (r * 1.02, 0.14), (r, height - 0.06), (r * 1.16, height), (r * 1.16, height + 0.05)], n, WALL)
    pyramid(r * 1.14, height + 0.06, roof, n, flare=0.03)
    for k in range(windows):
        for a in (-0.5, 0.5):
            window(0, r * 1.0, height * 0.66 - k * 0.5, 0.06, 0.15, a)
    b.pop()


def hall(x, y, w, d, wall, roof, turn=0.0, windows=3, door=False):
    """A gabled building; its gable end is at the front."""
    b.push((x, y, 0), turn)
    b.box((0, 0, 0), (w * 1.05, d * 1.05, 0.1), TRIM, taper=0.98)
    b.prism([(-w / 2, 0), (w / 2, 0), (w / 2, wall), (0, wall + roof), (-w / 2, wall)], -d / 2, d / 2, WALL, back=True)
    # Roof slabs, laid over the walls with an overhang.
    o = 0.06
    slope = math.hypot(w / 2, roof)
    nx, nz = roof / slope * 0.035, w / 2 / slope * 0.035
    ex, ez = w / 2 + o, wall - o * roof / (w / 2)
    for s in (-1, 1):
        q = [(0, -d / 2 - o, wall + roof + 0.02), (s * ex, -d / 2 - o, ez + 0.02), (s * ex, d / 2 + o, ez + 0.02), (0, d / 2 + o, wall + roof + 0.02)]
        t = [(px + s * nx, py, pz + nz) for px, py, pz in q]
        f = [(4, 5, 6, 7), (1, 0, 4, 5)[::-1] if s < 0 else (0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7), (2, 3, 7, 6)]
        if s > 0:
            b.add(q + t, [(4, 5, 6, 7)], ROOF)
            b.add(q + t, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)], TRIM)
        else:
            b.add(q + t, [(7, 6, 5, 4)], ROOF)
            b.add(q + t, [(4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2)], TRIM)
    b.box((0, 0, wall + roof + 0.03), (0.05, d + 2 * o, 0.045), GOLD, bottom=True)
    b.push((0, -d / 2 - o, wall + roof + 0.05))
    finial(0, 0.7)
    b.pop()
    for i in range(windows):
        at = -d / 2 + d * (i + 0.5) / windows
        for s in (1, 3):
            b.push(turn=s * math.pi / 2)
            b.prism(arch(at if s == 1 else -at, wall * 0.36, 0.13, 0.34), -w / 2 - 0.018, -w / 2 + 0.03, TRIM)
            b.prism(arch(at if s == 1 else -at, wall * 0.36 + 0.02, 0.085, 0.29), -w / 2 - 0.022, -w / 2 + 0.02, GLOW)
            b.pop()
    if door:
        b.prism(arch(0, 0.0, 0.44, 0.62), -d / 2 - 0.05, -d / 2 + 0.03, TRIM)
        b.prism(arch(0, 0.0, 0.34, 0.55), -d / 2 - 0.054, -d / 2 + 0.03, DARK)
        b.prism(arch(0, 0.0, 0.29, 0.5), -d / 2 - 0.058, -d / 2 + 0.03, WOOD)
        b.prism(arch(0, wall * 0.82, 0.16, 0.24), -d / 2 - 0.02, -d / 2 + 0.03, TRIM)
        b.prism(arch(0, wall * 0.82 + 0.02, 0.11, 0.19), -d / 2 - 0.024, -d / 2 + 0.03, GLOW)
    else:
        window(0, d / 2, wall * 0.75, 0.13, 0.32)
    b.pop()


posts = []


def post(x, y, r=0.17, h=0.62, torch=True):
    """A round bastion on the curtain wall, with a fire bowl on top."""
    b.push((x, y, 0))
    b.lathe((0, 0, 0), [(r * 1.32, 0), (r * 1.06, 0.2), (r, h - 0.1), (r * 1.18, h - 0.04), (r * 1.18, h + 0.05)], 14, WALL)
    if torch:
        b.lathe((0, 0, h + 0.05), [(r * 0.62, 0.0), (r * 0.8, 0.06), (r * 0.66, 0.065), (r * 0.5, 0.035)], 12, DARK, top=False)
        b.lathe((0, 0, h + 0.05), [(r * 0.6, 0.04), (0.001, 0.05)], 12, EMBER, top=False)
        posts.append((x, y, h + 0.1))
    else:
        crenels_round(r * 1.18, h + 0.05, 7)
    b.pop()


def curtain(points, h=0.44, thick=0.15):
    """The outer wall along a line of points, with battlements."""
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        dx, dy = x1 - x0, y1 - y0
        length = math.hypot(dx, dy)
        b.push(((x0 + x1) / 2, (y0 + y1) / 2, 0), math.atan2(dy, dx))
        b.box((0, 0, 0), (length, thick * 1.35, 0.13), TRIM, taper=0.97)
        b.box((0, 0, 0), (length, thick, h), WALL)
        b.box((0, 0, h - 0.02), (length, thick * 1.25, 0.035), TRIM, bottom=True)
        n = max(2, int(length / 0.19))
        for i in range(n):
            b.box((-length / 2 + (i + 0.5) * length / n, -thick * 0.42, h), (length / n * 0.56, thick * 0.42, 0.1), WALL)
        b.pop()


def stair(x, y, w, steps, rise, run, turn=0.0):
    b.push((x, y, 0), turn)
    for i in range(steps):
        b.box((0, -i * run, 0), (w, run, rise * (steps - i)), PAVE)
    for s in (-1, 1):
        b.prism([(-0.05, 0), (0.05, 0), (0.05, rise * steps + 0.08), (-0.05, rise * steps + 0.08)], 0, run, TRIM)
        b.box((s * (w / 2 + 0.05), -run * (steps - 1) / 2, 0), (0.1, run * steps, rise * steps * 0.72), TRIM, taper=0.92)
    b.pop()


# The court: a paved terrace inside a wall with six bastions. The front lies towards -Y.
TERRACE = 0.2
L = {'blue': 1, 'yellow': -1, 'green': 1, 'red': -1}[team]  # which side the tall keep leans to
court = [(-1.95, -0.55), (-1.75, 1.2), (-0.6, 1.62), (0.7, 1.6), (1.8, 1.15), (1.98, -0.5), (1.15, -1.28), (0.42, -1.5)]
left = [(-0.42, -1.5), (-1.15, -1.28), (-1.95, -0.55)]
full = court + left
b.add([(x * 0.99, y * 0.99, TERRACE) for x, y in full[:-1]][::-1], [tuple(range(len(full) - 1))[::-1]], PAVE)
curtain(court)
curtain(left)
for i, (x, y) in enumerate(court[1:-1]):
    post(x, y, 0.19, 0.66)
post(-1.95, -0.55, 0.19, 0.66)
post(-1.15, -1.28, 0.19, 0.66)
post(0.42, -1.52, 0.15, 0.56)
post(-0.42, -1.52, 0.15, 0.56)
stair(0, -1.44, 0.66, 5, TERRACE / 5 + 0.004, 0.105)

b.push((0, 0, TERRACE))
if team == 'blue':
    square_tower(0.12, 0.42, 0.46, 1.86, 1.0)
    hall(-0.8, 0.42, 0.86, 1.5, 0.78, 0.5, windows=4)
    hall(0.12, -0.36, 0.92, 0.9, 0.62, 0.46, windows=2, door=True)
    square_tower(-1.22, 0.98, 0.21, 1.42, 0.78, battlements=False, windows=1)
    square_tower(-0.52, -0.42, 0.2, 1.02, 0.52, battlements=False, windows=1)
    round_tower(0.98, 0.62, 0.21, 1.02, 0.56)
    round_tower(0.86, -0.32, 0.15, 0.66, 0.42, windows=1)
elif team == 'yellow':
    square_tower(-0.38, 0.4, 0.47, 1.72, 0.86, sides=8)
    square_tower(0.72, 0.42, 0.42, 1.14, 0.82, battlements=False, windows=1)
    hall(-0.2, -0.4, 0.96, 0.86, 0.66, 0.44, windows=2, door=True)
    hall(-1.12, 0.34, 0.68, 1.2, 0.66, 0.42, windows=3)
    square_tower(0.5, -0.34, 0.22, 0.98, 0.56, battlements=False, windows=1)
    round_tower(1.2, -0.14, 0.17, 0.7, 0.46)
    round_tower(-1.28, -0.4, 0.17, 0.72, 0.5)
elif team == 'green':
    square_tower(-0.42, 0.42, 0.46, 1.62, 1.05)
    hall(0.42, 0.3, 0.92, 1.24, 0.86, 0.56, windows=3)
    hall(0.1, -0.44, 0.86, 0.72, 0.6, 0.44, windows=2, door=True)
    round_tower(1.06, 0.86, 0.23, 1.34, 0.72)
    round_tower(1.2, -0.06, 0.18, 0.86, 0.5)
    square_tower(-0.6, -0.4, 0.2, 0.86, 0.5, battlements=False, windows=1)
    hall(-1.2, 0.2, 0.56, 1.0, 0.52, 0.36, windows=2)
else:
    square_tower(0.34, 0.44, 0.45, 1.78, 0.9, sides=8)
    hall(-0.42, 0.3, 0.9, 1.3, 0.84, 0.5, windows=3)
    hall(-0.1, -0.44, 0.9, 0.8, 0.64, 0.46, windows=2, door=True)
    round_tower(-1.1, 0.86, 0.22, 1.22, 0.66)
    square_tower(0.98, -0.24, 0.27, 0.92, 0.62, battlements=False, windows=1)
    square_tower(-0.66, -0.38, 0.19, 1.04, 0.56, battlements=False, windows=1)
    round_tower(1.24, 0.64, 0.17, 0.74, 0.46)
b.pop()

ob = b.object(f'castle_{team}')
kit.unwrap(ob, 0.002)
maps = kit.bakes(ob, 1024, samples=20, edge=0.022)
paint = kit.Paint(maps)
paint.stone(WALL, base='#a2967f', dark='#6f665a', light='#d2c4a8', base_z=0.0)
paint.stone(TRIM, base='#b5a88f', dark='#8a7e6c', light='#e2d5b8', row=0.14, width=0.3, moss=0.25)
paint.stone(PAVE, base='#8a7e70', dark='#5a5148', light='#b3a58e', row=0.13, width=0.16, moss=0.3)
paint.shingles(ROOF)
paint.planks(WOOD, 0.055, '#6b4526')
paint.plain(DARK, '#2a2622', 0.7)
paint.plain(GOLD, '#d8a544', 0.35, wear='#ffe3a0')
paint.glow(GLOW, mullion=0.055)
paint.glow(EMBER, '#ff8a2a', mullion=0)
# Fires on the bastions and lamps in the court, along the outer wall and by the gate.
lamps = [(x, y, z + 0.14, 0.75) for x, y, z in posts]
lamps += [(x * 0.66, y * 0.66, 0.42, 0.95) for x, y, _ in posts]
lamps += [(x * 1.16, y * 1.16, 0.3, 0.55) for x, y, _ in posts]
lamps += [(0.0, -1.12, 0.5, 1.0), (0.0, -1.9, 0.3, 0.6)]
paint.firelight(lamps)
paint.finish(out, f'castle_{team}', shelter=0.72, ao_power=1.05)
kit.look(ob, out, f'castle_{team}', pitch=36, yaw=25)
kit.export([ob], out, f'castle_{team}')
print('POSTS', team, [tuple(round(c, 3) for c in p) for p in posts], flush=True)
