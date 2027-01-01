"""
Makes the seamless ground pictures of the hex map.

  blender -b --factory-startup -P tiles.py -- <grass|dirt|rock> <out folder>

grass is a real patch of blades, clover and small flowers photographed from
above; dirt and rock are painted. Each comes with its surface directions.
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from noise import fbm, mix, rgb, smoothstep, value, worley  # noqa: E402

kind, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
scene = kit.start(3)
rng = np.random.default_rng(9)


def flat(n):
    y, x = np.mgrid[0:n, 0:n]
    return np.stack([(x.ravel() + 0.5) / n, (y.ravel() + 0.5) / n, np.full(n * n, 0.5 / 4)], 1)


def relief(height, n, strength):
    h = height.reshape(n, n)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * n / 2 * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * n / 2 * strength
    nor = np.stack([-gx, -gy, np.ones_like(gx)], 2)
    return nor / np.linalg.norm(nor, axis=2, keepdims=True) * 0.5 + 0.5


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


if kind == 'grass':
    # Blades leaning every way, thicker in tufts, wrapped round the edges of the patch.
    N = 30000
    root = rng.uniform(0, 1, (N, 2))
    where = np.concatenate([root, np.full((N, 1), 0.125)], 1)
    tuft = fbm(where * 8, 3, 2, 8)
    warm = fbm(where * 4, 3, 7, 4)
    length = 0.016 + 0.03 * tuft * rng.uniform(0.5, 1.4, N)
    yaw = rng.uniform(0, 6.28, N) + fbm(where * 4, 2, 11, 4) * 9
    lean = rng.uniform(0.35, 1.15, N)
    tone = np.clip(tuft * 0.75 + rng.uniform(-0.1, 0.45, N), 0, 1)
    colour = mix(rgb('#1d2f0c')[None], rgb('#5f7426')[None], tone)
    colour = mix(colour, rgb('#8d8436')[None], smoothstep(0.5, 0.8, warm) * 0.55 * rng.uniform(0, 1, N))
    colour = mix(colour, rgb('#33501c')[None], smoothstep(0.5, 0.25, warm) * 0.6)
    colour *= rng.uniform(0.75, 1.2, (N, 1))
    d = np.stack([np.cos(yaw), np.sin(yaw)], 1)
    side = np.stack([-d[:, 1], d[:, 0]], 1)
    V, F, C = [], [], []
    base = 0
    rows = ((0, 0.0011, 0.0), (0.4, 0.0015, 0.62), (0.78, 0.0011, 0.95), (1.0, 0.0002, 1.0))
    copies = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
    for dx, dy in copies:
        r = root + (dx, dy)
        keep = (r > -0.06).all(1) & (r < 1.06).all(1)
        r = r[keep]
        m = len(r)
        block = np.empty((m, 8, 3))
        for k, (along, w, up) in enumerate(rows):
            reach = (length * np.sin(lean))[keep] * along ** 1.4
            z = (length * np.cos(lean))[keep] * up
            for s in (0, 1):
                xy = r + d[keep] * reach[:, None] + side[keep] * (w * (s * 2 - 1))
                block[:, k * 2 + s] = np.concatenate([xy, z[:, None]], 1)
        V.append(block.reshape(-1, 3))
        idx = base + np.arange(m)[:, None] * 8
        F.append(np.concatenate([np.concatenate([idx + k * 2, idx + k * 2 + 1, idx + k * 2 + 3, idx + k * 2 + 2], 1) for k in range(3)]))
        C.append(np.repeat(colour[keep] * 1.0, 8, 0) * np.tile(np.repeat([0.45, 0.8, 1.05, 1.25], 2), m)[:, None])
        base += m * 8
    V, F, C = np.concatenate(V), np.concatenate(F), np.concatenate(C)
    mesh = bpy.data.meshes.new('grass')
    mesh.vertices.add(len(V))
    mesh.vertices.foreach_set('co', V.ravel())
    mesh.loops.add(len(F) * 4)
    mesh.loops.foreach_set('vertex_index', F.ravel().astype(np.int32))
    mesh.polygons.add(len(F))
    mesh.polygons.foreach_set('loop_start', np.arange(0, len(F) * 4, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    layer = mesh.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', np.concatenate([np.clip(C, 0, 1), np.ones((len(C), 1))], 1).ravel())
    ob = bpy.data.objects.new('grass', mesh)
    scene.collection.objects.link(ob)
    bpy.ops.mesh.primitive_plane_add(size=3, location=(0.5, 0.5, 0))
    soil = bpy.context.object

    def material(normal):
        mat = bpy.data.materials.new('m')
        mat.use_nodes = True
        tree = mat.node_tree
        target = tree.nodes['Material Output'].inputs['Surface']
        if normal:
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            m = tree.nodes.new('ShaderNodeVectorMath')
            m.operation = 'MULTIPLY_ADD'
            m.inputs[1].default_value = (0.5,) * 3
            m.inputs[2].default_value = (0.5,) * 3
            emit = tree.nodes.new('ShaderNodeEmission')
            tree.links.new(geo.outputs['Normal'], m.inputs[0])
            tree.links.new(m.outputs[0], emit.inputs['Color'])
            tree.links.new(emit.outputs[0], target)
        else:
            attr = tree.nodes.new('ShaderNodeAttribute')
            attr.attribute_name = 'paint'
            dif = tree.nodes.new('ShaderNodeBsdfDiffuse')
            tree.links.new(attr.outputs['Color'], dif.inputs['Color'])
            tree.links.new(dif.outputs[0], target)
        return mat

    earth = bpy.data.materials.new('earth')
    earth.use_nodes = True
    earth.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.022, 0.028, 0.008, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 1
    cam.location = (0.5, 0.5, 2)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 1.25
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x = scene.render.resolution_y = 1024
    for normal in (False, True):
        ob.data.materials.clear()
        ob.data.materials.append(material(normal))
        soil.data.materials.clear()
        soil.data.materials.append(material(True) if normal else earth)
        scene.cycles.samples = 8 if normal else 40
        # Directions are numbers, not colours: write them as they are.
        scene.view_settings.view_transform = 'Raw' if normal else 'Standard'
        scene.render.filepath = os.path.join(out, 'grass_normal.png' if normal else 'grass_color.png')
        bpy.ops.render.render(write_still=True)
elif kind == 'dirt':
    n = 512
    p = flat(n)
    lumps = fbm(p * 4, 6, 3, 4)
    f1, f2, _, cell = worley(p * np.array([[26, 26, 26]]), 5, 26)
    g1, g2, _, cell2 = worley(p * np.array([[11, 11, 11]]) + 0.0, 8, 11)
    pebble = smoothstep(0.36, 0.2, f1) * (cell > 0.52)
    stone = smoothstep(0.34, 0.24, g1) * (cell2 > 0.72)
    fine = fbm(p * 32, 4, 9, 32)
    c = mix(rgb('#5b4934')[None], rgb('#8c7656')[None], smoothstep(0.3, 0.7, lumps)) * (0.7 + 0.6 * fine)[:, None]
    c = mix(c, rgb('#a3947b')[None] * (0.6 + 0.7 * cell)[:, None], pebble * 0.8)
    c = mix(c, rgb('#8d8577')[None] * (0.6 + 0.6 * cell2)[:, None], stone * 0.85)
    kit.save(out, 'dirt_color', srgb(c).reshape(n, n, 3))
    kit.save(out, 'dirt_normal', relief(lumps * 0.02 + fine * 0.004 + pebble * 0.006 + stone * 0.012, n, 1.6))
else:
    # Upright rock face: joints that run down, ledges across, pale worn edges.
    n = 512
    p = flat(n)
    warp = np.stack([fbm(p * 4 + 0.0, 4, 20 + k, 4) for k in range(3)], 1) - 0.5
    q = p + warp * 0.16
    f1, f2, way, cell = worley(q * np.array([[7, 7, 7]]), 5, 7)
    joint = 1 - smoothstep(0.0, 0.09, f2 - f1)
    grain = fbm(p * 8, 6, 9, 8)
    big = fbm(p * 2, 4, 14, 2)
    h = (cell - 0.5) * 0.03 + (way * np.array([[0.05, 0.04, 0]])).sum(1) - joint * 0.02 + grain * 0.03
    hh = h.reshape(n, n)
    blur = hh.copy()
    for _ in range(10):
        blur = (blur + np.roll(blur, 1, 0) + np.roll(blur, -1, 0) + np.roll(blur, 1, 1) + np.roll(blur, -1, 1)) / 5
    lift = (hh - blur).ravel()
    lift /= lift.std()
    c = mix(rgb('#57504c')[None], rgb('#857869')[None], smoothstep(0.3, 0.7, big)) * (0.7 + 0.35 * cell + 0.35 * grain)[:, None]
    c = mix(c, rgb('#b3a68f')[None], smoothstep(0.6, 2.2, lift) * 0.55)
    c = mix(c, rgb('#231f22')[None], np.clip(smoothstep(0.5, 2.2, -lift) * 0.6 + joint * 0.3, 0, 0.85))
    kit.save(out, 'rock_color', srgb(c).reshape(n, n, 3))
    kit.save(out, 'rock_normal', relief(h, n, 1.3))
print('done', kind, flush=True)
