"""
Draws the leaves the hex map's trees and bushes are made of.

  blender -b --factory-startup -P foliage.py -- <out folder>

Two pictures side by side: a spray of broad leaves and a pine branch, each
modelled leaf by leaf and photographed from the front in soft light. Writes
leaves_color.png and leaves_alpha.png; the game hangs them on cards.
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import rgb  # noqa: E402

out = sys.argv[sys.argv.index('--') + 1:][0]
os.makedirs(out, exist_ok=True)
scene = kit.start(2)
rng = np.random.default_rng(5)
V, F, C = [], [], []


def strip(points, widths, normal, colour):
    """A flat leaf along a line of points."""
    base = len(V)
    pts = [np.array(p, float) for p in points]
    for i, p in enumerate(pts):
        d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        side = np.cross(d, normal)
        side /= np.linalg.norm(side) + 1e-9
        for s in (-1, 1):
            V.append(tuple(p + side * widths[i] * s))
            C.append((*colour, 1))
    for i in range(len(pts) - 1):
        a = base + i * 2
        F.append((a, a + 1, a + 3, a + 2))


def shade(a, b, t):
    return rgb(a) * (1 - t) + rgb(b) * t


# Broad leaves: a rounded spray, denser in the middle, its leaves turned every way. (x 0..1, z 0..1)
for layer in range(3):
    for _ in range((210, 190, 120)[layer]):
        a, r = rng.uniform(0, 6.28), 0.44 * math.sqrt(rng.uniform(0, 1)) * (1 - layer * 0.12)
        r *= 0.86 + 0.14 * math.sin(a * 5 + 1) + 0.06 * math.sin(a * 9)
        c = np.array([0.5 + math.cos(a) * r, -layer * 0.05 - rng.uniform(0, 0.05), 0.5 + math.sin(a) * r])
        out_dir = np.array([math.cos(a), 0, math.sin(a)]) * 0.7 + rng.normal(size=3) * 0.55 + np.array([0, -0.2, 0.1])
        out_dir /= np.linalg.norm(out_dir)
        normal = np.array([0, -1, 0.35]) + rng.normal(size=3) * 0.5
        size = rng.uniform(0.045, 0.075)
        t = np.clip(rng.uniform(0, 0.7) + layer * 0.2 + (c[2] - 0.5) * 0.5, 0, 1)
        col = shade('#1f3512', '#6f8530', t) * rng.uniform(0.8, 1.2)
        if rng.uniform() < 0.05:
            col = shade('#6f8530', '#b08a35', 0.7)
        strip([c, c + out_dir * size * 0.35, c + out_dir * size * 0.7, c + out_dir * size], [size * 0.05, size * 0.3, size * 0.25, 0.001], normal, col)

# A pine branch pointing up: twigs both sides of a stem, bristling with needles. (x 1..2)
def needles(p0, p1, n, length, layer):
    p0, p1 = np.array(p0), np.array(p1)
    axis = (p1 - p0) / np.linalg.norm(p1 - p0)
    for i in range(n):
        k = rng.uniform(0, 1) ** 0.9
        q = p0 + (p1 - p0) * k
        spin = rng.uniform(0, 6.28)
        side = np.cross(axis, [math.cos(spin), math.sin(spin), 0.3])
        side /= np.linalg.norm(side)
        d = axis * 0.75 + side * rng.uniform(0.5, 0.85)
        d /= np.linalg.norm(d)
        col = shade('#14290f', '#587333', np.clip(rng.uniform(0, 0.75) + k * 0.25 + (0.15 if d[1] < 0 else 0), 0, 1))
        strip([q, q + d * length * 0.6, q + d * length], [0.0035, 0.003, 0.0006], np.array([0, -1, 0]) + rng.normal(size=3) * 0.3, col)


strip([(1.5, 0, 0.02), (1.5, 0, 0.5), (1.5, 0, 0.93)], [0.011, 0.008, 0.003], np.array([0, -1, 0]), rgb('#3a2a1c'))
for i in range(15):
    z = 0.08 + i * 0.056
    reach = 0.4 * (1 - (z / 1.02) ** 1.5) + 0.05
    for s in (-1, 1):
        zz = z + rng.uniform(-0.015, 0.015)
        tip = (1.5 + s * reach, rng.uniform(-0.05, 0.03), zz + reach * 0.55)
        strip([(1.5, 0, zz), tip], [0.004, 0.0015], np.array([0, -1, 0]), rgb('#3a2a1c'))
        needles((1.5, 0, zz), tip, int(60 + 150 * reach), 0.062, i)
needles((1.5, 0, 0.5), (1.5, 0, 0.97), 150, 0.06, 0)

mesh = bpy.data.meshes.new('leaves')
mesh.from_pydata(V, [], F)
layer = mesh.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT')
layer.data.foreach_set('color', np.clip(np.array(C), 0, 1).ravel())
ob = bpy.data.objects.new('leaves', mesh)
scene.collection.objects.link(ob)
mat = bpy.data.materials.new('leaf')
mat.use_nodes = True
tree = mat.node_tree
attr = tree.nodes.new('ShaderNodeAttribute')
attr.attribute_name = 'paint'
diffuse = tree.nodes.new('ShaderNodeBsdfDiffuse')
tree.links.new(attr.outputs['Color'], diffuse.inputs['Color'])
tree.links.new(diffuse.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
mesh.materials.append(mat)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2
cam.location = (1, -5, 0.5)
cam.rotation_euler = (math.pi / 2, 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 1.2
sun.rotation_euler = (math.radians(40), 0, math.radians(20))
scene.collection.objects.link(sun)
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.cycles.samples = 48
scene.render.resolution_x, scene.render.resolution_y = 1024, 512
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
path = os.path.join(out, 'leaves_raw.png')
scene.render.filepath = path
bpy.ops.render.render(write_still=True)

image = bpy.data.images.load(path)
image.colorspace_settings.name = 'Non-Color'
image.alpha_mode = 'STRAIGHT'
a = np.empty(1024 * 512 * 4, dtype=np.float32)
image.pixels.foreach_get(a)
a = a.reshape(512, 1024, 4)
alpha, colour = a[:, :, 3], a[:, :, :3].copy()
# Spread the leaf colours outwards, so nothing dark shows at their edges.
known = alpha > 0.5
for _ in range(48):
    total, weight = np.zeros_like(colour), np.zeros_like(alpha)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        k = np.roll(known, (dy, dx), (0, 1))
        total += np.roll(colour, (dy, dx), (0, 1)) * k[:, :, None]
        weight += k
    grow = ~known & (weight > 0)
    colour[grow] = total[grow] / weight[grow][:, None]
    known |= grow
colour[~known] = colour[alpha > 0.5].mean(0)
kit.save(out, 'leaves_color', colour)
kit.save(out, 'leaves_alpha', np.repeat(alpha[:, :, None], 3, 2))
print('done leaves', flush=True)
