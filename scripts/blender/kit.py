"""
Tools the prop scripts share: a mesh builder, the bakes, and the painting.

A prop is built as a light mesh whose faces carry a material number. Blender
bakes where every texel lies, which way it faces, how sheltered it is and how
near an edge; the colours, the relief and the shine are then painted from
those with numpy. Three pictures come out:

  <name>_color.png    colour, with the shelter (ambient occlusion) in it
  <name>_normal.png   relief
  <name>_mask.png     red: kingdom's colour (above a half) or light from the fires (below),
                      green: roughness, blue: glow or metal
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from noise import fbm, mix, rgb, smoothstep, value, worley  # noqa: E402,F401


def start(threads=3):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = threads
    if scene.world is None:
        scene.world = bpy.data.worlds.new('w')
    return scene


class Build:
    """Collects simple shapes into one mesh. Z is up, the front faces -Y."""

    def __init__(self):
        self.v, self.f, self.m, self.s, self.p = [], [], [], [], []
        # Which moving part what is built next belongs to: a number, or a function of the finished point.
        self.part = 0
        self.stack = [np.eye(4)]

    # A small transform stack, so a tower can be built at the origin and set in place.
    def push(self, at=(0, 0, 0), turn=0.0, scale=1.0):
        c, s = math.cos(turn), math.sin(turn)
        t = np.array([[c * scale, -s * scale, 0, at[0]], [s * scale, c * scale, 0, at[1]], [0, 0, scale, at[2]], [0, 0, 0, 1.0]])
        self.stack.append(self.stack[-1] @ t)

    def lean(self, pitch=0.0, roll=0.0):
        """Tips the current frame: pitch about x (forwards is positive), roll about y."""
        c, s = math.cos(pitch), math.sin(pitch)
        rx = np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1.0]])
        c, s = math.cos(roll), math.sin(roll)
        ry = np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1.0]])
        self.stack[-1] = self.stack[-1] @ rx @ ry

    def loft(self, sections, mat, smooth=True, closed=True, caps=True):
        """Skins a row of cross-sections, each a list of the same number of points."""
        n = len(sections[0])
        verts = [p for s in sections for p in s]
        faces = []
        for k in range(len(sections) - 1):
            for i in range(n if closed else n - 1):
                j = (i + 1) % n
                faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
        if caps and closed:
            faces.append(tuple(range(n))[::-1])
            faces.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
        self.add(verts, faces, mat, smooth)

    def limb(self, path, radii, mat, n=6, squash=1.0):
        """A tube through a list of points."""
        path = [np.array(p, float) for p in path]
        rings = []
        for i, p in enumerate(path):
            d = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
            d /= np.linalg.norm(d) + 1e-9
            a = np.cross(d, (1, 0, 0) if abs(d[0]) < 0.8 else (0, 1, 0))
            a /= np.linalg.norm(a)
            c = np.cross(d, a)
            rings.append([tuple(p + radii[i] * (math.cos(t) * a + math.sin(t) * c * squash)) for t in np.arange(n) / n * math.tau])
        self.loft(rings, mat)

    def pop(self):
        self.stack.pop()

    def add(self, verts, faces, mat, smooth=False):
        base = len(self.v)
        t = self.stack[-1]
        for p in verts:
            q = tuple((t @ np.array([p[0], p[1], p[2], 1.0]))[:3])
            self.v.append(q)
            self.p.append(float(self.part(*q) if callable(self.part) else self.part))
        for face in faces:
            self.f.append([base + i for i in face])
            self.m.append(mat)
            self.s.append(smooth)

    def box(self, c, size, mat, taper=1.0, bottom=False):
        x, y, z = c
        a, b, h = size[0] / 2, size[1] / 2, size[2]
        q = [(x + sx * a * k, y + sy * b * k, z + dz) for dz, k in ((0, 1), (h, taper)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        faces = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
        if bottom:
            faces.append((3, 2, 1, 0))
        self.add(q, faces, mat)

    def lathe(self, at, profile, n, mat, smooth=True, top=True, turn=0.0, squash=1.0, ripple=None):
        """Turns a profile [(radius, height), ...] about a standing axis."""
        verts, faces = [], []
        for k, (r, h) in enumerate(profile):
            for i in range(n):
                a = turn + i / n * math.tau
                q = r * (ripple(a, k / max(1, len(profile) - 1)) if ripple else 1)
                verts.append((at[0] + math.cos(a) * q, at[1] + math.sin(a) * q * squash, at[2] + h))
        for k in range(len(profile) - 1):
            for i in range(n):
                j = (i + 1) % n
                faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
        self.add(verts, faces, mat, smooth)
        if top and profile[-1][0] > 1e-3:
            last = (len(profile) - 1) * n
            self.add([verts[last + i] for i in range(n)], [tuple(range(n))], mat)

    def prism(self, outline, y0, y1, mat, back=False):
        """An outline in the x-z plane, drawn out along y from y0 (front) to y1."""
        n = len(outline)
        verts = [(x, y0, z) for x, z in outline] + [(x, y1, z) for x, z in outline]
        faces = [tuple(range(n))]
        faces += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
        if back:
            faces.append(tuple(range(2 * n - 1, n - 1, -1)))
        self.add(verts, faces, mat)

    def object(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.polygons.foreach_set('material_index', self.m)
        mesh.polygons.foreach_set('use_smooth', self.s)
        if any(self.p):
            mesh.attributes.new('_PART', 'FLOAT', 'POINT').data.foreach_set('value', self.p)
        mesh.update()
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(ob)
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        # Triangulate here, so the game and the bakes agree on every face.
        mod = ob.modifiers.new('tri', 'TRIANGULATE')
        bpy.ops.object.modifier_apply(modifier=mod.name)
        return ob


def unwrap(ob, margin=0.004, angle=66):
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def _emit(link):
    """A material that gives off whatever `link` wires into it."""
    mat = bpy.data.materials.new('bake')
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    emit = tree.nodes.new('ShaderNodeEmission')
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    tree.links.new(emit.outputs[0], out.inputs['Surface'])
    link(tree, emit)
    return mat


def bakes(ob, size, samples=24, edge=0.02, ground=True):
    """Where each texel lies, which way it faces, its shelter, its nearness to an edge and its material."""
    scene = bpy.context.scene
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    # Emptying the material list also resets every face's number, so they are kept and put back.
    numbers = [p.material_index for p in ob.data.polygons]
    mats = max(numbers) + 1

    def run(kind, material, spp, name, **kw):
        image = bpy.data.images.new(name, size, size, float_buffer=True, is_data=True)
        ob.data.materials.clear()
        for i in range(mats):
            m = material(i)
            node = m.node_tree.nodes.new('ShaderNodeTexImage')
            node.image = image
            m.node_tree.nodes.active = node
            ob.data.materials.append(m)
        ob.data.polygons.foreach_set('material_index', numbers)
        scene.cycles.samples = spp
        bpy.ops.object.bake(type=kind, margin=6, margin_type='EXTEND', **kw)
        a = np.empty(size * size * 4, dtype=np.float32)
        image.pixels.foreach_get(a)
        bpy.data.images.remove(image)
        return a.reshape(-1, 4)[:, :3].astype(np.float64)

    def geometry(socket):
        def link(tree, emit):
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            tree.links.new(geo.outputs[socket], emit.inputs['Color'])
        return lambda i: _emit(link)

    def number(i):
        return _emit(lambda tree, emit: emit.inputs['Color'].default_value.__setitem__(slice(0, 3), ((i + 1) / 32,) * 3))

    def bevel(i):
        def link(tree, emit):
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            bev = tree.nodes.new('ShaderNodeBevel')
            bev.samples = 4
            bev.inputs['Radius'].default_value = edge
            dot = tree.nodes.new('ShaderNodeVectorMath')
            dot.operation = 'DOT_PRODUCT'
            tree.links.new(geo.outputs['Normal'], dot.inputs[0])
            tree.links.new(bev.outputs[0], dot.inputs[1])
            tree.links.new(dot.outputs['Value'], emit.inputs['Color'])
        return _emit(link)

    # Emission bakes keep negative numbers out, so positions and directions are shifted first.
    def shifted(socket, scale):
        def link(tree, emit):
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            m = tree.nodes.new('ShaderNodeVectorMath')
            m.operation = 'MULTIPLY_ADD'
            m.inputs[1].default_value = (scale,) * 3
            m.inputs[2].default_value = (0.5,) * 3
            tree.links.new(geo.outputs[socket], m.inputs[0])
            tree.links.new(m.outputs[0], emit.inputs['Color'])
        return lambda i: _emit(link)

    pos = (run('EMIT', shifted('Position', 0.05), 1, 'p') - 0.5) / 0.05
    nor = (run('EMIT', shifted('Normal', 0.5), 1, 'n') - 0.5) / 0.5
    ident = np.rint(run('EMIT', number, 1, 'i')[:, 0] * 32).astype(int) - 1
    rim = np.clip(1 - run('EMIT', bevel, 12, 'e')[:, 0], 0, 1)
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.002))
        plane = bpy.context.object
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
    shade = run('AO', lambda i: _emit(lambda t, e: None), samples, 'a')[:, 0]
    if ground:
        bpy.data.objects.remove(plane, do_unlink=True)
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
    return dict(p=pos, n=nor, ao=np.clip(shade, 0, 1), edge=smoothstep(0.02, 0.22, rim), id=ident, size=size)


class Paint:
    """The picture being painted: colour, height (in units), kingdom mask, roughness, and blue (glow or metal)."""

    def __init__(self, b):
        n = len(b['id'])
        self.b = b
        self.colour = np.full((n, 3), 0.2)
        self.height = np.zeros(n)
        self.team = np.zeros(n)
        self.rough = np.full(n, 0.9)
        self.blue = np.zeros(n)
        self.fire = np.zeros(n)

    def face_axes(self, sel):
        """Along-the-wall and up-the-wall coordinates of the chosen texels."""
        p, n = self.b['p'][sel], self.b['n'][sel]
        flat = np.abs(n[:, 2]) > 0.92
        t = np.stack([-n[:, 1], n[:, 0], np.zeros(len(n))], 1)
        t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
        t[flat] = (1, 0, 0)
        up = np.cross(n, t)
        up[flat] = (0, 1, 0)
        return (p * t).sum(1), (p * up).sum(1)

    def stone(self, mat, base='#8d8377', dark='#5d5650', light='#c3b69f', row=0.1, width=0.19, moss=0.35, depth=0.012, base_z=0.0):
        """Dressed stone in courses, worn pale at the edges and stained towards the ground."""
        sel = np.flatnonzero(np.isin(self.b['id'], np.atleast_1d(mat)))
        if not len(sel):
            return
        p, n = self.b['p'][sel], self.b['n'][sel]
        u, v = self.face_axes(sel)
        wob = fbm(p * 7, 3, 4) - 0.5
        v = v + wob * 0.012
        r = np.floor(v / row)
        shift = value(np.stack([r * 3.7, r * 0 + 1, r * 0], 1), 3) * 3
        # Stones of uneven length: every other joint wanders.
        uu = u / width + shift + (r % 2) * 0.5 + wob * 0.05
        c = np.floor(uu)
        fu, fv = uu - c, v / row - r
        gap = np.minimum(np.minimum(fu, 1 - fu) * width, np.minimum(fv, 1 - fv) * row)
        joint = 1 - smoothstep(0.004, 0.016, gap)
        tone = value(np.stack([c * 5.3 + 0.5, r * 7.1 + 0.5, c * 0 + 0.5], 1), 8)
        tint = value(np.stack([c * 2.9 + 0.5, r * 4.3 + 0.5, c * 0 + 9.5], 1), 21)
        col = mix(rgb(dark)[None], rgb(base)[None], 0.35 + 0.65 * tone)
        col = mix(col, rgb('#a08a70')[None], smoothstep(0.55, 0.95, tint) * 0.45)
        col = mix(col, rgb('#6f7280')[None], smoothstep(0.45, 0.05, tint) * 0.4)
        grain = fbm(p * 26, 3, 12)
        col = col * (0.72 + 0.56 * grain)[:, None]
        col = mix(col, rgb('#2b2622')[None], joint * 0.72)
        col = mix(col, rgb(light)[None], self.b['edge'][sel] * (0.35 + 0.5 * grain))
        # Rain stains run down; damp and moss climb from the ground.
        stain = smoothstep(0.52, 0.8, fbm(p * np.array([[7, 7, 0.9]]), 3, 31))
        col = col * (1 - 0.35 * stain)[:, None]
        low = smoothstep(0.55, 0.0, p[:, 2] - base_z)
        damp = smoothstep(0.42, 0.75, fbm(p * 4.2, 4, 44) * 0.6 + low * 0.45 + smoothstep(0.4, 0.9, n[:, 2]) * 0.18)
        col = mix(col, rgb('#4c5a26')[None], damp * moss)
        self.colour[sel] = col
        self.height[sel] = depth * (0.6 * tone + 0.4 * grain) - joint * depth * 1.5
        self.rough[sel] = 0.92 - 0.1 * grain

    def shingles(self, mat, row=0.075, width=0.07, base='#9a9a9a'):
        """A tiled roof in grey, coloured by the game through the kingdom mask."""
        sel = np.flatnonzero(np.isin(self.b['id'], np.atleast_1d(mat)))
        if not len(sel):
            return
        p = self.b['p'][sel]
        u, v = self.face_axes(sel)
        r = np.floor(v / row)
        uu = u / width + (r % 2) * 0.5
        c = np.floor(uu)
        fu, fv = uu - c - 0.5, v / row - r
        # Scalloped lower edge: each tile hangs over the row below.
        lip = 0.32 * (fu * 2) ** 2
        over = fv - lip
        tone = value(np.stack([c * 5.3 + 0.5, r * 7.1 + 0.5, c * 0 + 0.5], 1), 5)
        side = smoothstep(0.5, 0.4, np.abs(fu))
        crease = np.clip(smoothstep(0.16, 0.0, over) + (1 - side) * 0.8, 0, 1)
        grain = fbm(p * 24, 3, 2)
        shade = (0.55 + 0.6 * tone) * (0.75 + 0.5 * grain) * (1 - 0.7 * crease) + self.b['edge'][sel] * 0.45
        self.colour[sel] = rgb(base)[None] * shade[:, None]
        self.height[sel] = 0.012 * np.clip(1 - fv, 0, 1) - 0.012 * crease + tone * 0.004
        self.team[sel] = 1
        self.rough[sel] = 0.55 + 0.25 * grain

    def plain(self, mat, colour, rough=0.8, vary=0.4, scale=14, wear=None, blue=0.0, team=0.0, relief=0.004):
        sel = np.flatnonzero(np.isin(self.b['id'], np.atleast_1d(mat)))
        if not len(sel):
            return
        p = self.b['p'][sel]
        grain = fbm(p * scale, 4, 6)
        col = rgb(colour)[None] * (1 - vary / 2 + vary * grain)[:, None]
        if wear:
            col = mix(col, rgb(wear)[None], self.b['edge'][sel] * (0.4 + 0.5 * grain))
        self.colour[sel] = col
        self.height[sel] = grain * relief
        self.rough[sel] = np.clip(rough + (grain - 0.5) * 0.25, 0.05, 1)
        self.blue[sel] = blue
        self.team[sel] = team

    def planks(self, mat, width=0.08, colour='#5a4026', axis='u'):
        sel = np.flatnonzero(np.isin(self.b['id'], np.atleast_1d(mat)))
        if not len(sel):
            return
        p = self.b['p'][sel]
        u, v = self.face_axes(sel)
        if axis == 'v':
            u, v = v, u
        c = np.floor(u / width)
        f = u / width - c
        joint = 1 - smoothstep(0.03, 0.1, np.minimum(f, 1 - f))
        tone = value(np.stack([c * 5.3 + 0.5, c * 0 + 0.5, c * 0 + 0.5], 1), 7)
        fibre = fbm(np.stack([u * 60, v * 5, c * 3.1], 1), 3, 8)
        col = rgb(colour)[None] * ((0.6 + 0.7 * tone) * (0.55 + 0.9 * fibre))[:, None]
        col = mix(col, rgb('#120c08')[None], joint * 0.8)
        col = mix(col, rgb('#a98b62')[None], self.b['edge'][sel] * 0.35)
        self.colour[sel] = col
        self.height[sel] = fibre * 0.006 - joint * 0.014
        self.rough[sel] = 0.85

    def glow(self, mat, colour='#ffb45a', mullion=0.05):
        """A lit window: hotter in the middle, crossed by dark leading."""
        sel = np.flatnonzero(np.isin(self.b['id'], np.atleast_1d(mat)))
        if not len(sel):
            return
        u, v = self.face_axes(sel)
        lead = smoothstep(0.18, 0.1, np.abs((u / mullion) % 1 - 0.5)) if mullion else np.zeros(len(sel))
        lead = np.maximum(lead, smoothstep(0.18, 0.1, np.abs((v / mullion) % 1 - 0.5)) if mullion else 0)
        flick = 0.75 + 0.5 * value(self.b['p'][sel] * 9, 3)
        self.colour[sel] = rgb(colour)[None] * (flick * (1 - 0.75 * lead))[:, None]
        self.blue[sel] = np.clip(flick * (1 - 0.8 * lead), 0, 1)
        self.rough[sel] = 0.4

    def firelight(self, lamps, reach=0.42):
        """How much light each texel gets from small fires at the given points (x, y, z, strength)."""
        p, n = self.b['p'], self.b['n']
        total = np.zeros(len(p))
        for x, y, z, s in lamps:
            d = np.array([[x, y, z]]) - p
            r = np.linalg.norm(d, axis=1)
            facing = np.clip((d * n).sum(1) / np.maximum(r, 1e-6) * 0.8 + 0.2, 0, 1)
            total += s * facing / (1 + (r / reach) ** 2) ** 1.25
        self.fire = np.clip(total, 0, 1) * np.clip(self.b['ao'] * 1.4, 0, 1)

    def red(self):
        """The red channel: above a half the kingdom's colour, below it the light of the fires."""
        return np.where(self.team > 0.5, 1.0, np.clip(self.fire, 0, 1) * 0.45)

    def finish(self, out, name, shelter=0.72, ao_power=1.0, normal_scale=1.0, metal=False):
        """With `metal`, the blue channel means metal, and is shaded like everything else."""
        b = self.b
        size = b['size']
        ao = b['ao'] ** ao_power
        lit = self.blue if self.blue.max() > 0 and not metal else 0
        colour = self.colour * ((1 - shelter) + shelter * ao)[:, None]
        if isinstance(lit, np.ndarray):
            colour = mix(colour, self.colour, np.clip(lit, 0, 1))
        c = np.clip(colour, 0, 1)
        srgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
        # Relief from the height field. Texels per unit is measured from the baked positions.
        h = self.height.reshape(size, size)
        p = b['p'].reshape(size, size, 3)
        dx = np.linalg.norm(np.roll(p, -1, 1) - p, axis=2)
        step = np.median(dx[(dx > 1e-6) & (dx < 0.2)])
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * step) * normal_scale
        gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * step) * normal_scale
        # No false relief across the seams between pieces of the unwrap.
        torn = (dx > step * 6) | (np.roll(dx, 1, 1) > step * 6)
        dy = np.linalg.norm(np.roll(p, -1, 0) - p, axis=2)
        torn |= (dy > step * 6) | (np.roll(dy, 1, 0) > step * 6)
        gx[torn] = 0
        gy[torn] = 0
        nor = np.stack([-gx, -gy, np.ones_like(gx)], 2)
        nor /= np.linalg.norm(nor, axis=2, keepdims=True)
        save(out, f'{name}_color', srgb.reshape(size, size, 3))
        save(out, f'{name}_normal', nor * 0.5 + 0.5)
        save(out, f'{name}_mask', np.stack([self.red(), self.rough, self.blue], 1).reshape(size, size, 3))
        print(name, 'texels per unit', round(1 / step), flush=True)


def save(out, name, rgb01):
    h, w = rgb01.shape[:2]
    a = np.ones((h, w, 4), dtype=np.float32)
    a[:, :, :3] = np.clip(rgb01, 0, 1)
    image = bpy.data.images.new(name, w, h, is_data=True)
    image.pixels.foreach_set(a.ravel())
    image.filepath_raw = os.path.join(out, f'{name}.png')
    image.file_format = 'PNG'
    image.save()


def export(obs, out, name):
    bpy.ops.object.select_all(action='DESELECT')
    plain = bpy.data.materials.new('plain')
    for ob in obs:
        ob.data.materials.clear()
        ob.data.materials.append(plain)
        for p in ob.data.polygons:
            p.material_index = 0
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{name}.glb'), use_selection=True, export_materials='NONE', export_yup=True, export_attributes=True)
    print(name, 'triangles', sum(len(o.data.polygons) for o in obs), flush=True)


def look(ob, out, name, pitch=35, yaw=20, width=900, height=800, dist=None):
    """A quick picture of the finished prop, to judge it without the game."""
    scene = bpy.context.scene
    mat = bpy.data.materials.new('look')
    mat.use_nodes = True
    tree = mat.node_tree
    bsdf = tree.nodes['Principled BSDF']

    def tex(kind, data):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(os.path.join(out, f'{name}_{kind}.png'))
        node.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
        return node
    colour, normal, mask = tex('color', False), tex('normal', True), tex('mask', True)
    sep = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(mask.outputs[0], sep.inputs[0])
    team = tree.nodes.new('ShaderNodeMix')
    team.data_type = 'RGBA'
    team.blend_type = 'MULTIPLY'
    team.inputs[7].default_value = (0.07, 0.2, 0.75, 1)
    over = tree.nodes.new('ShaderNodeMath')
    over.operation = 'GREATER_THAN'
    over.inputs[1].default_value = 0.55
    tree.links.new(sep.outputs[0], over.inputs[0])
    tree.links.new(over.outputs[0], team.inputs[0])
    tree.links.new(colour.outputs[0], team.inputs[6])
    tree.links.new(team.outputs[2], bsdf.inputs['Base Color'])
    tree.links.new(sep.outputs[1], bsdf.inputs['Roughness'])
    nm = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(normal.outputs[0], nm.inputs['Color'])
    tree.links.new(nm.outputs[0], bsdf.inputs['Normal'])
    tree.links.new(colour.outputs[0], bsdf.inputs['Emission Color'])
    mul = tree.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = 5
    tree.links.new(sep.outputs[2], mul.inputs[0])
    tree.links.new(mul.outputs[0], bsdf.inputs['Emission Strength'])
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    lo = np.array([v.co for v in ob.data.vertices])
    centre = (lo.min(0) + lo.max(0)) / 2
    reach = np.linalg.norm(lo.max(0) - lo.min(0))
    p, y = math.radians(pitch), math.radians(yaw)
    d = dist or reach * 2.9
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 105
    cam.location = centre + d * np.array([math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)])
    from mathutils import Vector
    cam.rotation_euler = (Vector(centre) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4.5
    sun.data.color = (1, 0.72, 0.45)
    sun.rotation_euler = (math.radians(58), 0, math.radians(120))
    scene.collection.objects.link(sun)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.16, 0.2, 0.3, 1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 1.3
    scene.view_settings.view_transform = 'AgX'
    scene.cycles.samples = 14
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.filepath = os.path.join(out, f'{name}_look.png')
    bpy.ops.render.render(write_still=True)
