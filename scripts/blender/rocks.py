"""
Sculpts the rocks of the night look and bakes them onto light models.

  blender -b --factory-startup -P rocks.py -- <kind> <out folder>

kind: boulder | crag | cliff. Each kind is a family of four shapes. Every
shape is carved as a dense mesh (split blocks, chips, cracks), coloured from
its own form (pale edges, dark cracks, moss on the tops), and baked as a
colour picture and a surface-direction picture for a mesh of a few hundred
triangles. Writes <kind>.glb, <kind>_color.png and <kind>_normal.png.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from noise import fbm, mix, rgb, smoothstep, value, worley  # noqa: E402

kind, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
TILE = 512
SEEDS = {'boulder': 100, 'crag': 200, 'cliff': 300}
TRIS = {'boulder': 420, 'crag': 900, 'cliff': 1000}[kind]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 24
scene.render.threads_mode = 'FIXED'
scene.render.threads = 2


def block(rng, centre, size, cuts, upright=0.0):
    """A convex block of stone: a box with random planes sliced off it. `upright` keeps the cuts steep."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    for _ in range(cuts):
        n = rng.normal(size=3)
        n[2] *= 1 - upright
        n /= np.linalg.norm(n)
        d = rng.uniform(0.62, 0.98)
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(n * d), plane_no=Vector(n), clear_outer=True)
        edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.edgeloop_fill(bm, edges=edges)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.rotate(bm, matrix=__import__('mathutils').Euler((rng.normal() * 0.12, rng.normal() * 0.12, rng.uniform(0, 6.28))).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(centre), verts=bm.verts)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    return bm


def shape_blocks(rng):
    """Where the blocks of one rock stand: (centre, half-size, cuts, upright)."""
    if kind == 'boulder':
        yield (0, 0, 0.42), (0.62, 0.5, 0.52), 13, 0.1
        for _ in range(int(rng.integers(1, 4))):
            a = rng.uniform(0, 6.28)
            s = rng.uniform(0.22, 0.4)
            yield (math.cos(a) * 0.55, math.sin(a) * 0.45, s * 0.55), (s, s * 0.85, s * rng.uniform(0.7, 1.0)), 10, 0.1
    elif kind == 'crag':
        # A stand of split pillars, the tallest in the middle.
        yield (0, 0.05, 0.95), (0.42, 0.36, 1.05), 12, 0.55
        for i in range(int(rng.integers(5, 8))):
            a = i / 6 * 6.28 + rng.uniform(-0.4, 0.4)
            r = rng.uniform(0.38, 0.62)
            h = rng.uniform(0.35, 0.85)
            yield (math.cos(a) * r, math.sin(a) * r * 0.75, h * 0.8), (rng.uniform(0.22, 0.36), rng.uniform(0.2, 0.32), h), 11, 0.5
    else:
        # Hanging cliff: columns side by side, their feet at different depths.
        for i in range(8):
            x = -0.78 + i * 0.223 + rng.uniform(-0.05, 0.05)
            h = rng.uniform(1.15, 1.95)
            yield (x, rng.uniform(-0.12, 0.16), -h + 0.02), (rng.uniform(0.2, 0.3), rng.uniform(0.28, 0.42), h), 12, 0.72
        for i in range(5):
            x = rng.uniform(-0.8, 0.8)
            h = rng.uniform(0.3, 0.7)
            yield (x, rng.uniform(-0.34, -0.2), -h - rng.uniform(0.05, 1.3)), (rng.uniform(0.16, 0.28), 0.22, h), 11, 0.5


def verts_of(mesh, attr='co'):
    a = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get(attr, a)
    return a.reshape(-1, 3)


def neighbours_mean(mesh, v, rounds=1):
    e = np.empty(len(mesh.edges) * 2, dtype=np.int64)
    mesh.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    count = np.bincount(e.ravel(), minlength=len(v)).astype(float)[:, None]
    for _ in range(rounds):
        s = np.zeros_like(v)
        for k in range(v.shape[1]):
            s[:, k] = np.bincount(e[:, 0], v[e[:, 1], k], len(v)) + np.bincount(e[:, 1], v[e[:, 0], k], len(v))
        v = s / np.maximum(count, 1)
    return v


def sculpt(index):
    rng = np.random.default_rng(SEEDS[kind] + index * 7)
    joined = bpy.data.meshes.new(f'{kind}{index}')
    bm = bmesh.new()
    for spec in shape_blocks(rng):
        part = block(rng, *spec)
        m = bpy.data.meshes.new('part')
        part.to_mesh(m)
        part.free()
        bm.from_mesh(m)
        bpy.data.meshes.remove(m)
    bm.to_mesh(joined)
    bm.free()
    high = bpy.data.objects.new(f'{kind}{index}_high', joined)
    scene.collection.objects.link(high)
    bpy.context.view_layer.objects.active = high
    high.select_set(True)
    joined.remesh_voxel_size = {'boulder': 0.011, 'crag': 0.014, 'cliff': 0.0155}[kind]
    bpy.ops.object.voxel_remesh()
    mesh = high.data

    v = verts_of(mesh)
    v = neighbours_mean(mesh, v, 2)
    mesh.vertices.foreach_set('co', v.ravel())
    mesh.update()
    n = verts_of(mesh, 'normal')

    # Bedding and joints: long cells for tall rocks, round ones for boulders.
    stretch = np.array({'boulder': (1, 1, 1.2), 'crag': (1.25, 1.25, 0.5), 'cliff': (1.35, 1.35, 0.42)}[kind])
    warp = np.stack([fbm(v * 2.2 + 5 * k, 3, 40 + k + index) for k in range(3)], 1) - 0.5
    q = (v + warp * 0.22) * stretch
    f1, f2, way, cell = worley(q * 1.9, 11 + index)
    broken = smoothstep(0.42, 0.62, fbm(v * 2.4 + 31, 3, 51 + index))
    joint = (1 - smoothstep(0.0, 0.05, f2 - f1)) * (0.25 + 0.75 * broken)
    g1, g2, gway, chip = worley(q * np.array([[5.2, 5.2, 7.5]]) + 3, 23 + index)
    small = (1 - smoothstep(0.0, 0.07, g2 - g1)) * broken
    # Each cell of stone sits a little prouder or deeper than the next, and is tilted.
    tilt = np.stack([value(cell[:, None] * np.array([[31.7, 1, 1]]) + k * 9.1, 5 + k) - 0.5 for k in range(3)], 1)
    step = (cell - 0.5) * 0.07 + (way * tilt).sum(1) * 0.2
    tilt2 = np.stack([value(chip[:, None] * np.array([[27.1, 1, 1]]) + k * 5.7, 15 + k) - 0.5 for k in range(3)], 1)
    grain = fbm(v * 9, 5, 60 + index) - 0.5
    push = step - joint * 0.035 + (chip - 0.5) * 0.022 + (gway * tilt2).sum(1) * 0.11 - small * 0.008 + grain * 0.045
    v = v + n * push[:, None]
    mesh.vertices.foreach_set('co', v.ravel())
    mesh.update()
    n = verts_of(mesh, 'normal')

    # Colour from form. Height above the smoothed surface finds edges and hollows.
    near = ((v - neighbours_mean(mesh, v, 3)) * n).sum(1)
    wide = ((v - neighbours_mean(mesh, v, 14)) * n).sum(1)
    s1, s2 = np.std(near) + 1e-9, np.std(wide) + 1e-9
    edge = smoothstep(0.35, 2.4, near / s1 * 0.6 + wide / s2 * 0.6)
    hollow = smoothstep(0.2, 2.0, -(near / s1 * 0.5 + wide / s2 * 0.7))
    big = fbm(v * 1.7 + 9, 3, 80 + index)
    streak = fbm(v * np.array([[9, 9, 1.1]]), 3, 90 + index)
    if kind == 'cliff':
        colour = mix(rgb('#6e6157')[None], rgb('#92806c')[None], smoothstep(0.3, 0.7, big))
        colour = mix(colour, rgb('#5c5a6c')[None], smoothstep(0.45, 0.75, streak) * 0.6)
    else:
        colour = mix(rgb('#74737e')[None], rgb('#958c81')[None], smoothstep(0.35, 0.7, big))
        colour = mix(colour, rgb('#5f6075')[None], smoothstep(0.5, 0.8, streak) * 0.45)
    colour = colour * (0.9 + 0.2 * cell)[:, None] * (0.85 + 0.3 * fbm(v * 22, 3, 7))[:, None]
    colour = mix(colour, rgb('#c9bfae')[None], edge * 0.5)
    colour = mix(colour, rgb('#2b2831')[None], np.clip(hollow * 0.5 + joint * 0.4, 0, 0.8))
    # Moss and turf settle on what faces the sky.
    ragged = fbm(v * 5.5, 4, 70 + index)
    level = {'boulder': 0.74, 'crag': 0.68, 'cliff': 0.62}[kind]
    moss = smoothstep(level, level + 0.2, n[:, 2] + (ragged - 0.5) * 0.85)
    if kind == 'cliff':
        moss *= smoothstep(-1.5, -0.1, v[:, 2])
    leaf = fbm(v * 30, 3, 3)
    green = mix(rgb('#26330f')[None], rgb('#68742c')[None], smoothstep(0.3, 0.72, leaf * 0.7 + ragged * 0.3))
    colour = mix(colour, green, moss * 0.92)
    v = v + n * (moss * (0.012 + leaf * 0.022))[:, None]
    mesh.vertices.foreach_set('co', v.ravel())
    layer = mesh.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT')
    layer.data.foreach_set('color', np.concatenate([np.clip(colour, 0, 1), np.ones((len(v), 1))], 1).ravel())
    mesh.update()

    # The light model: the same surface, thinned out.
    low = high.copy()
    low.data = high.data.copy()
    low.name = f'{kind}{index}'
    scene.collection.objects.link(low)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = low
    low.select_set(True)
    polish = low.modifiers.new('polish', 'SMOOTH')
    polish.iterations = 6
    dec = low.modifiers.new('thin', 'DECIMATE')
    dec.ratio = TRIS / (len(mesh.polygons) * 2)
    bpy.ops.object.modifier_apply(modifier='polish')
    bpy.ops.object.modifier_apply(modifier='thin')
    low.data.color_attributes.remove(low.data.color_attributes['paint'])
    for p in low.data.polygons:
        p.use_smooth = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.012)
    bpy.ops.object.mode_set(mode='OBJECT')
    print('shape', index, 'dense', len(mesh.vertices), 'light', len(low.data.polygons), flush=True)
    return high, low


def bake_material(image):
    mat = bpy.data.materials.new('target')
    mat.use_nodes = True
    node = mat.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    mat.node_tree.nodes.active = node
    return mat


paint = bpy.data.materials.new('paint')
paint.use_nodes = True
tree = paint.node_tree
tree.nodes.clear()
attr = tree.nodes.new('ShaderNodeAttribute')
attr.attribute_name = 'paint'
emit = tree.nodes.new('ShaderNodeEmission')
output = tree.nodes.new('ShaderNodeOutputMaterial')
tree.links.new(attr.outputs['Color'], emit.inputs['Color'])
tree.links.new(emit.outputs[0], output.inputs['Surface'])


def pixels(image):
    a = np.empty(TILE * TILE * 4, dtype=np.float32)
    image.pixels.foreach_get(a)
    return a.reshape(TILE, TILE, 4)


def bake(high, low, pass_type, name, srgb):
    image = bpy.data.images.new(name, TILE, TILE, float_buffer=True, is_data=True)
    low.data.materials.clear()
    low.data.materials.append(bake_material(image))
    bpy.ops.object.select_all(action='DESELECT')
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type=pass_type, use_selected_to_active=True, cage_extrusion=0.07, max_ray_distance=0.18, margin=10)
    return pixels(image)


tiles = []
lows = []
for index in range(4):
    high, low = sculpt(index)
    high.data.materials.clear()
    high.data.materials.append(paint)
    scene.cycles.samples = 2
    colour = bake(high, low, 'EMIT', f'c{index}', True)
    normal = bake(high, low, 'NORMAL', f'n{index}', False)
    scene.cycles.samples = 24
    shade = bake(high, low, 'AO', f'a{index}', False)
    ao = np.clip(shade[:, :, :1], 0, 1)
    colour[:, :, :3] *= 0.3 + 0.7 * ao ** 1.15
    tiles.append((colour, normal))
    lows.append(low)
    bpy.data.objects.remove(high, do_unlink=True)

# Four shapes share one picture, two by two.
S = TILE * 2
sheets = [np.ones((S, S, 4), dtype=np.float32), np.ones((S, S, 4), dtype=np.float32)]
for i, pair in enumerate(tiles):
    ox, oy = (i % 2) * TILE, (i // 2) * TILE
    for sheet, tile in zip(sheets, pair):
        sheet[oy:oy + TILE, ox:ox + TILE] = tile
    uv = lows[i].data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get('uv', a)
    a = a.reshape(-1, 2) / 2 + (ox / S, oy / S)
    uv.foreach_set('uv', a.ravel())

for sheet, name, srgb in ((sheets[0], 'color', True), (sheets[1], 'normal', False)):
    if srgb:
        c = np.clip(sheet[:, :, :3], 0, 1)
        sheet[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    sheet[:, :, 3] = 1
    image = bpy.data.images.new(name, S, S, is_data=True)
    image.pixels.foreach_set(sheet.ravel())
    image.filepath_raw = os.path.join(out, f'{kind}_{name}.png')
    image.file_format = 'PNG'
    image.save()

bpy.ops.object.select_all(action='DESELECT')
plain = bpy.data.materials.new('stone')
for low in lows:
    low.data.materials.clear()
    low.data.materials.append(plain)
    low.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{kind}.glb'), use_selection=True, export_materials='NONE', export_yup=True)
print('done', kind, flush=True)
