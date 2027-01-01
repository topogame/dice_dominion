"""
The gold-framed die on the app's icon, alone on nothing; scripts/app-icon.mjs puts it on its ground.
  blender -b --factory-startup -P icon.py -- <out.png> [size] [samples]
"""
import math
import sys

import bpy
from mathutils import Euler, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out, size, samples = argv[0], int(argv[1]) if len(argv) > 1 else 1024, int(argv[2]) if len(argv) > 2 else 96

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = size
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - High Contrast'
scene.view_settings.exposure = 0.45

world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.07, 0.12, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.6


def material(name, color, metal, rough, coat=0.0, scratch=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    p = n['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    p.inputs['Coat Weight'].default_value = coat
    p.inputs['Coat Roughness'].default_value = 0.08
    if scratch:
        noise = n.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 9
        noise.inputs['Detail'].default_value = 6
        bump = n.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = scratch
        bump.inputs['Distance'].default_value = 0.03
        m.node_tree.links.new(noise.outputs[0], bump.inputs['Height'])
        m.node_tree.links.new(bump.outputs[0], p.inputs['Normal'])
    return m


enamel = material('enamel', (0.012, 0.03, 0.085), 0.0, 0.3, 1.0, 0.12)
gold = material('gold', (1.0, 0.62, 0.2), 1.0, 0.24, 0.0, 0.25)

die = bpy.data.objects.new('die', None)
scene.collection.objects.link(die)


def box(at, dims, mat, bevel):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    o = bpy.context.object
    o.scale = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new('b', 'BEVEL')
    b.width = bevel
    b.segments = 5
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    o.parent = die
    return o


box((0, 0, 0), (1.9, 1.9, 1.9), enamel, 0.1)
# The frame: a bar along each edge, a ball on each corner.
T = 0.25
for a in range(3):
    for u in (-1, 1):
        for v in (-1, 1):
            at = [0, 0, 0]
            at[(a + 1) % 3], at[(a + 2) % 3] = u * 0.92, v * 0.92
            dims = [T, T, T]
            dims[a] = 2.02
            box(at, dims, gold, 0.07)
for x in (-1, 1):
    for y in (-1, 1):
        for z in (-1, 1):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.225, location=(x * 0.91, y * 0.91, z * 0.91))
            o = bpy.context.object
            o.data.materials.append(gold)
            bpy.ops.object.shade_smooth()
            o.parent = die

PIPS = {4: [(-1, -1), (1, -1), (-1, 1), (1, 1)], 5: [(-1, -1), (1, -1), (-1, 1), (1, 1), (0, 0)], 6: [(-1, -1), (-1, 0), (-1, 1), (1, -1), (1, 0), (1, 1)]}
for axis, sign, count in ((2, 1, 5), (1, -1, 6), (0, 1, 4)):
    for u, v in PIPS[count]:
        at = [0, 0, 0]
        at[axis] = sign * 0.955
        at[(axis + 1) % 3], at[(axis + 2) % 3] = u * 0.42, v * 0.42
        bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.175, location=at)
        o = bpy.context.object
        s = [1, 1, 1]
        s[axis] = 0.42
        o.scale = s
        o.data.materials.append(gold)
        bpy.ops.object.shade_smooth()
        o.parent = die

die.rotation_euler = Euler((math.radians(4), math.radians(-5), math.radians(2)))


def lamp(at, color, power, spread, target=(0, 0, 0)):
    data = bpy.data.lights.new('l', 'AREA')
    data.color = color
    data.energy = power
    data.size = spread
    o = bpy.data.objects.new('l', data)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)


lamp((1.2, -2.6, 6.5), (1.0, 0.8, 0.52), 760, 3.2)
lamp((-4.5, -5.0, 2.0), (0.62, 0.78, 1.0), 460, 4)
lamp((-1.5, 5.0, 3.5), (0.3, 0.6, 1.0), 900, 2.5)
lamp((6.0, 1.0, -3.0), (1.0, 0.5, 0.18), 150, 2)

cam = bpy.data.cameras.new('c')
cam.lens = 85
o = bpy.data.objects.new('c', cam)
o.location = Vector((1.0, -1.12, 0.84)).normalized() * 10.6
o.rotation_euler = (-o.location).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(o)
scene.camera = o

scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print('done', out)
