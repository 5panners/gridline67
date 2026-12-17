# Ferrari 312/67 for Gridline, built in Blender (bpy). Run with Blender 4.2+ / the bpy module:
#   blender -b -P tools/blender/ferrari312.py -- <out-dir>        or        python ferrari312.py -- <out-dir>
# Writes <out-dir>/ferrari312.blend (editable: modifiers live) and <out-dir>/ferrari312_raw.glb.
#
# Game model space (glTF): x = car's left, y up, z forward, ground y = 0, front axle at z = 1.2, rear at -1.2.
# The geometry below is written in those coordinates and converted to Blender's (x, -z, y), so the .blend
# opens the right way up (Blender Z up, car facing -Y) and the glTF exporter's +Y-up conversion brings it
# back exactly.
#
# Node names the game reads (src/render/ferrari312.js):
#   F312_Root            everything
#   F312_Tub             painted monocoque (race numbers are projected onto it)
#   F312_Head            helmet and head (hidden in the cockpit view)
#   F312_Steer           steering wheel; turns about its local glTF z (the column)
#   F312_Dash            instrument panel; live gauges are laid on its face (local z = -0.012)
#   F312_Wheel_XX        spinning wheel parts, origin at the hub centre (XX = FL FR RL RR; L = +x)
#   F312_Upright_XX      upright and caliper (steer with the wheel, don't spin)
#   F312_Mirror_L / _R   empties at the mirror glass centres
# Material names are the game's material keys (paint, black, chrome, mag, tyreF, ...).
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/f312'
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
COLL = bpy.context.scene.collection
pi, sin, cos = math.pi, math.sin, math.cos

ZF, ZR, RF, RR = 1.2, -1.2, 0.287, 0.318
TF, TR = 1.46 / 2, 1.48 / 2
RIM = 0.645                       # cockpit rim height

# ------------------------------------------------------------------ coordinates
MI3 = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))        # glTF -> Blender
MI = MI3.to_4x4()
def B(v): return MI3 @ Vector(v)
def rx(a): return Matrix.Rotation(a, 4, 'X')
def ry(a): return Matrix.Rotation(a, 4, 'Y')
def rz(a): return Matrix.Rotation(a, 4, 'Z')
def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def S(x, y=None, z=None): return Matrix.Diagonal((x, x if y is None else y, x if z is None else z, 1))
def eul(a, b, c): return rx(a) @ ry(b) @ rz(c)           # three.js 'XYZ' order
def aim(a, b):
    """matrix taking the local +y axis onto the segment a->b, origin at its midpoint; returns (matrix, length)"""
    a, b = Vector(a), Vector(b); d = b - a
    q = Vector((0, 1, 0)).rotation_difference(d.normalized())
    return T(*((a + b) / 2)) @ q.to_matrix().to_4x4(), d.length

# ------------------------------------------------------------------ materials (base colours for Blender; the game swaps in its own)
MATS = {
    'paint': ((0.55, 0.012, 0.01), 0.0, 0.3), 'black': ((0.02, 0.02, 0.02), 0.1, 0.6), 'crackle': ((0.025, 0.025, 0.025), 0.0, 0.9),
    'chrome': ((0.8, 0.8, 0.8), 1.0, 0.1), 'alu': ((0.47, 0.48, 0.49), 0.9, 0.35), 'cam': ((0.4, 0.4, 0.39), 0.75, 0.5),
    'block': ((0.15, 0.15, 0.145), 0.6, 0.6), 'mag': ((0.58, 0.32, 0.05), 0.45, 0.4), 'exhaust': ((0.5, 0.5, 0.47), 0.35, 0.6),
    'steel': ((0.09, 0.095, 0.1), 0.85, 0.45), 'spring': ((0.6, 0.02, 0.03), 0.3, 0.4), 'tyreF': ((0.02, 0.02, 0.02), 0, 0.9),
    'tyreR': ((0.02, 0.02, 0.02), 0, 0.9), 'glass': ((0.4, 0.48, 0.46), 0, 0.05), 'wood': ((0.14, 0.04, 0.01), 0, 0.45),
    'overalls': ((0.06, 0.15, 0.4), 0, 0.85), 'skin': ((0.58, 0.27, 0.16), 0, 0.7), 'glove': ((0.25, 0.1, 0.025), 0, 0.8),
    'helmet': ((0.87, 0.86, 0.8), 0, 0.3), 'leather': ((0.035, 0.03, 0.028), 0, 0.7),
}
def M(key):
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key)
    col, met, rough = MATS[key]
    try:
        m.use_nodes = True
        p = m.node_tree.nodes.get('Principled BSDF')
        p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Metallic'].default_value = met; p.inputs['Roughness'].default_value = rough
        if key == 'glass': p.inputs['Alpha'].default_value = 0.2; m.blend_method = 'BLEND'
    except Exception: pass
    m.diffuse_color = (*col, 1)
    return m

# ------------------------------------------------------------------ mesh building (all coordinates in glTF space)
class Mesh:
    def __init__(self): self.v, self.f, self.uv = [], [], []
    def add(self, verts, faces, mat=None, uvs=None):
        """verts in local glTF coords, transformed by mat; faces index into verts; uvs: per-face lists of (u, v) or None"""
        o = len(self.v)
        for p in verts: self.v.append(Vector((mat @ Vector(p).to_4d()).to_3d()) if mat else Vector(p))
        for i, fc in enumerate(faces):
            self.f.append(tuple(o + k for k in fc)); self.uv.append(uvs[i] if uvs else None)
        return self

def make(name, mesh, key, parent=None, smooth=True, recalc=False, weld=0.0, mods=()):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(p) for p in mesh.v], [], mesh.f)
    if any(mesh.uv):
        layer = me.uv_layers.new(name='UVMap')
        for poly, uvs in zip(me.polygons, mesh.uv):
            for k, li in enumerate(poly.loop_indices): layer.data[li].uv = uvs[k] if uvs else (0, 0)
    me.materials.append(M(key))
    if weld or recalc:
        bm = bmesh.new(); bm.from_mesh(me)
        if weld: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        if recalc: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    if parent: set_parent(ob, parent)
    for kind, kw in mods:
        m = ob.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(m, k, v)
    return ob

def empty(name, mat_g=None, parent=None):
    ob = bpy.data.objects.new(name, None); COLL.objects.link(ob); ob.empty_display_size = 0.05
    if mat_g is not None: ob.matrix_world = MI @ mat_g @ MI.inverted()
    if parent: set_parent(ob, parent)
    return ob

def set_parent(ob, parent):
    w = ob.matrix_world.copy(); ob.parent = parent; ob.matrix_parent_inverse = parent.matrix_world.inverted(); ob.matrix_world = w

# primitives (local glTF coords; three.js conventions so the numbers read like the old procedural model)
def lathe(prof, seg, a0=0.0, a1=2 * pi, closed=True, uv=False):
    """profile [(r, y)] swept about +y; x = r sin(t), z = r cos(t)"""
    n, cols = len(prof), seg if closed else seg + 1
    V = [(r * sin(a0 + (a1 - a0) * i / seg), y, r * cos(a0 + (a1 - a0) * i / seg)) for i in range(cols) for (r, y) in prof]
    F, U = [], []
    for i in range(seg):
        i1 = (i + 1) % cols
        for j in range(n - 1):
            F.append((i * n + j, i1 * n + j, i1 * n + j + 1, i * n + j + 1))
            U.append([(i / seg, j / (n - 1)), ((i + 1) / seg, j / (n - 1)), ((i + 1) / seg, (j + 1) / (n - 1)), (i / seg, (j + 1) / (n - 1))])
    return V, F, (U if uv else None)

def cyl(rt, rb, h, seg=16, caps=True):
    V, F, _ = lathe([(rb, -h / 2), (rt, h / 2)], seg)
    if caps:
        F.append(tuple(i * 2 for i in range(seg))[::-1]); F.append(tuple(i * 2 + 1 for i in range(seg)))
    return V, F

def box(w, h, d):
    x, y, z = w / 2, h / 2, d / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 4, 7, 3)]
    return V, F

def sphere(r, seg=16, rings=10, phi1=pi):
    prof = [(r * sin(phi1 * k / rings), -r * cos(phi1 * k / rings)) for k in range(rings + 1)]
    prof[0] = (1e-5, prof[0][1])
    if phi1 >= pi - 1e-6: prof[-1] = (1e-5, prof[-1][1])
    return lathe(prof, seg)[:2]

def torus(R, r, seg=24, rseg=8, arc=2 * pi):
    full = arc >= 2 * pi - 1e-6
    cols = seg if full else seg + 1
    V = []
    for i in range(cols):
        u = arc * i / seg
        for j in range(rseg):
            v = 2 * pi * j / rseg
            V.append(((R + r * cos(v)) * cos(u), (R + r * cos(v)) * sin(u), r * sin(v)))
    F = []
    for i in range(seg):
        i1 = (i + 1) % cols
        for j in range(rseg):
            j1 = (j + 1) % rseg
            F.append((i * rseg + j, i1 * rseg + j, i1 * rseg + j1, i * rseg + j1))
    return V, F

def rod(a, b, r, seg=8, r2=None):
    m, L = aim(a, b); V, F = cyl(r if r2 is None else r2, r, L, seg)
    return V, F, m

def curve(name, pts, r, key, res=10, bevel_res=2, parent=None, poly=False, caps=True):
    """tube along a smooth (auto-handle bezier) or straight (poly) path through glTF points"""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    cu.bevel_depth = r; cu.bevel_resolution = bevel_res; cu.resolution_u = res; cu.use_fill_caps = caps
    if poly:
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts): p.co = (*B(q), 1)
    else:
        sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
        for p, q in zip(sp.bezier_points, pts): p.co = B(q); p.handle_left_type = p.handle_right_type = 'AUTO'
    cu.materials.append(M(key))
    ob = bpy.data.objects.new(name, cu); COLL.objects.link(ob)
    if parent: set_parent(ob, parent)
    return ob

def ellipse_prism(cx, cz, ax, az, y0, y1, n=40, egg=0.0):
    """vertical prism with an (egg-shaped) elliptical section, in glTF coords"""
    ring = []
    for i in range(n):
        t = 2 * pi * i / n
        x = ax * sin(t) * (1 - egg * max(0.0, cos(t)))
        ring.append((cx + x, cz + az * cos(t)))
    V = [(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring]
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    return V, F

def bool_cut(target, cutter, mat_key=None):
    cutter.display_type = 'WIRE'; cutter.hide_render = True; cutter.hide_viewport = False
    m = target.modifiers.new('Cut_' + cutter.name, 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cutter; m.solver = 'EXACT'
    try: m.material_mode = 'TRANSFER'
    except Exception: pass
    return m

ROOT = empty('F312_Root')

# =================================================================== the tub
# sections [z, top, bottom, half width, squareness]: slab-sided riveted monocoque, low oval nose, straight rising
# top line to the scuttle, a slight step where the scuttle panel sits proud of the nose cone, widest at the
# cockpit, then tapering around the engine to the bell housing.
def sec(z, top, bot, w, e): return (z, (top + bot) / 2, w, (top - bot) / 2, e)
SECTIONS = [
    sec(1.86, 0.282, 0.19, 0.16, 2.3), sec(1.845, 0.305, 0.168, 0.205, 2.6), sec(1.80, 0.325, 0.150, 0.232, 3.0),
    sec(1.70, 0.350, 0.133, 0.250, 3.4), sec(1.50, 0.394, 0.120, 0.265, 3.7), sec(1.25, 0.448, 0.115, 0.278, 3.8),
    sec(1.00, 0.502, 0.112, 0.290, 3.8), sec(0.75, 0.553, 0.110, 0.300, 3.7), sec(0.58, 0.586, 0.110, 0.307, 3.6),
    sec(0.555, 0.604, 0.108, 0.316, 3.5), sec(0.52, 0.626, 0.108, 0.319, 3.4), sec(0.42, 0.656, 0.109, 0.323, 3.3),
    sec(0.28, 0.674, 0.110, 0.331, 3.4), sec(0.05, 0.668, 0.110, 0.342, 4.6), sec(-0.25, 0.658, 0.110, 0.345, 4.6),
    sec(-0.45, 0.640, 0.115, 0.339, 4.2), sec(-0.58, 0.602, 0.120, 0.330, 4.0), sec(-0.72, 0.522, 0.125, 0.310, 3.8),
    sec(-0.86, 0.442, 0.135, 0.270, 3.4), sec(-0.96, 0.372, 0.150, 0.222, 2.8), sec(-1.01, 0.330, 0.172, 0.165, 2.4),
]
def ring_pt(s, t):
    z, yc, w, h, e = s; c, sn = cos(t), sin(t); k = 2 / e
    return (w * math.copysign(abs(c) ** k, c), yc + h * math.copysign(abs(sn) ** k, sn), z)
NR = 36
tub = Mesh()
V = [ring_pt(s, 2 * pi * j / NR) for s in SECTIONS for j in range(NR)]
F = [(k * NR + j, (k + 1) * NR + j, (k + 1) * NR + (j + 1) % NR, k * NR + (j + 1) % NR) for k in range(len(SECTIONS) - 1) for j in range(NR)]
nV = len(V); V.append((0, SECTIONS[0][1], SECTIONS[0][0] + 0.004)); V.append((0, SECTIONS[-1][1], SECTIONS[-1][0] - 0.006))
F += [(nV, j, (j + 1) % NR) for j in range(NR)]
F += [(nV + 1, (len(SECTIONS) - 1) * NR + (j + 1) % NR, (len(SECTIONS) - 1) * NR + j) for j in range(NR)]
tub.add(V, F)
TUB = make('F312_Tub', tub, 'paint', ROOT, recalc=True, mods=[('SUBSURF', dict(levels=1, render_levels=2))])

# cockpit opening: an egg-shaped well (wide at the shoulders, narrowing toward the screen) down to the floor
ck = Mesh(); ck.add(*ellipse_prism(0, -0.09, 0.272, 0.375, 0.28, 1.2, 48, egg=0.16))
CK = make('Cut_Cockpit', ck, 'black', ROOT, recalc=True)
bool_cut(TUB, CK)
# nose intake: an oval mouth 9 cm deep; the radiator core is the dark face at the back
ni = Mesh(); V, F = cyl(1, 1, 1, 40); ni.add(V, F, T(0, 0.236, 1.87) @ rx(pi / 2) @ S(0.150, 0.18, 0.054))
NI = make('Cut_Intake', ni, 'crackle', ROOT, recalc=True)
bool_cut(TUB, NI)
for o in (CK, NI): o.hide_set(True)

# radiator core inside the mouth (fine fins) and the polished lip ring
rad = Mesh()
rad.add(*box(0.27, 0.085, 0.01), T(0, 0.236, 1.788))
for k in range(13): rad.add(*box(0.004, 0.085, 0.03), T(-0.12 + k * 0.02, 0.236, 1.80))
make('F312_Radiator', rad, 'block', ROOT, smooth=False)
lip = Mesh(); lip.add(*torus(1, 0.075, 40, 6), T(0, 0.236, 1.862) @ S(0.152, 0.056, 0.1))
make('F312_IntakeLip', lip, 'alu', ROOT)

# cockpit surround: padded leather roll along the rim of the opening, seat, floor and bulkhead
def ck_ring(n=64, grow=0.0):
    pts = []
    for i in range(n + 1):
        t = 2 * pi * i / n
        x = (0.272 + grow) * sin(t) * (1 - 0.16 * max(0.0, cos(t)))
        z = -0.09 + (0.375 + grow) * cos(t)
        pts.append((x, z))
    return pts
def tub_top(x, z):
    """height of the tub's upper surface at (x, z): interpolate the sections"""
    for a, b in zip(SECTIONS, SECTIONS[1:]):
        if a[0] >= z >= b[0]:
            f = (a[0] - z) / (a[0] - b[0]); s = [a[i] + (b[i] - a[i]) * f for i in range(5)]
            z0, yc, w, h, e = s; u = min(0.999, abs(x) / w)
            return yc + h * (1 - u ** e) ** (1 / e)
    return 0.6
roll = [(x, tub_top(x, z) + 0.006, z) for x, z in ck_ring(72)]
curve('F312_CockpitRoll', roll[:-1] + [roll[0]], 0.013, 'leather', res=1, bevel_res=1, parent=ROOT)
seat = Mesh()
seat.add(*box(0.40, 0.045, 0.50), T(0, 0.30, -0.22))                                   # seat pan
seat.add(*box(0.42, 0.34, 0.05), T(0, 0.45, -0.43) @ rx(-0.30))                       # seat back / bulkhead
for s in (1, -1): seat.add(*box(0.05, 0.22, 0.42), T(s * 0.205, 0.40, -0.25))           # side bolsters
make('F312_Seat', seat, 'leather', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.012, segments=2))])

# panel seams: nose cone joint ahead of the front suspension, the scuttle step, and the rivet rows on the flanks
def section_curve(z, grow=1.006, upper_only=False, n=48):
    s = next((q for q in SECTIONS if abs(q[0] - z) < 1e-6), None)
    pts = []
    rng = range(n + 1) if not upper_only else range(n // 2 + 1)
    for j in rng:
        t = (2 * pi if not upper_only else pi) * j / n * (1 if not upper_only else 2)
        x, y, zz = ring_pt(s, t); pts.append((x * grow, s[1] + (y - s[1]) * grow, zz))
    return pts
curve('F312_Seam_Nose', section_curve(1.25)[:-1] + [section_curve(1.25)[0]], 0.0028, 'black', res=1, bevel_res=0, parent=ROOT)
curve('F312_Seam_Scuttle', section_curve(0.555, upper_only=True), 0.0032, 'black', res=1, bevel_res=0, parent=ROOT)
riv = Mesh()
for s in (1, -1):
    for row_y, z0, z1 in ((0.150, 1.15, -0.55), (0.43, 0.5, -0.45)):
        n = int((z0 - z1) / 0.07)
        for k in range(n + 1):
            z = z0 - (z0 - z1) * k / n
            # find the flank surface x at this height
            for a, b in zip(SECTIONS, SECTIONS[1:]):
                if a[0] >= z >= b[0]:
                    f = (a[0] - z) / (a[0] - b[0]); q = [a[i] + (b[i] - a[i]) * f for i in range(5)]
                    zz, yc, w, h, e = q; v = min(0.999, abs(row_y - yc) / h); x = w * (1 - v ** e) ** (1 / e)
                    riv.add(*sphere(0.0045, 5, 2, pi / 2), T(s * (x - 0.0015), row_y, z) @ rz(s * pi / 2))
                    break
make('F312_Rivets', riv, 'alu', ROOT)

# fuel filler, small vents
misc = Mesh()
misc.add(*cyl(0.042, 0.042, 0.02, 20), T(0, tub_top(0, 0.75) + 0.004, 0.75) @ rx(-0.22))
make('F312_Filler', misc, 'chrome', ROOT)

# wraparound screen on a polished frame
scr = Mesh(); prof = [(0.216, -0.035), (0.238, 0.03)]
V, F, _ = lathe(prof, 28, -1.2, 1.2, closed=False)
scr.add(V, F, T(0, 0.70, 0.075) @ rx(-0.42))
make('F312_Screen', scr, 'glass', ROOT)
fr = Mesh(); fr.add(*torus(0.217, 0.004, 28, 5, 2.4), T(0, 0.70, 0.075) @ rx(-0.42) @ T(0, -0.035, 0) @ rx(pi / 2) @ rz(pi / 2 - 1.2))
make('F312_ScreenFrame', fr, 'chrome', ROOT)

# roll hoop and rear braces
curve('F312_RollHoop', [(0.15, RIM - 0.02, -0.47), (0.145, 0.77, -0.49), (0.08, 0.855, -0.5), (0, 0.868, -0.5), (-0.08, 0.855, -0.5), (-0.145, 0.77, -0.49), (-0.15, RIM - 0.02, -0.47)], 0.0145, 'chrome', res=6, bevel_res=2, parent=ROOT)
for s in (1, -1): curve(f'F312_HoopBrace_{"L" if s > 0 else "R"}', [(s * 0.07, 0.85, -0.51), (s * 0.15, 0.56, -0.9)], 0.009, 'chrome', poly=True, bevel_res=1, parent=ROOT)

# mirrors faired into the cowl: a painted blister rising from the scuttle into a teardrop head, chrome rim
mir = Mesh(); mrim = Mesh()
for s in (1, -1):
    x = s * 0.255; base = tub_top(x, 0.36); p = (x, base + 0.05, 0.33)
    # one faired pod: a teardrop fairing growing out of the scuttle, swelling up and back into the mirror head
    mir.add(*sphere(1, 14, 8), T(x, base + 0.012, 0.40) @ rx(0.28) @ S(0.034, 0.045, 0.11))
    V, F = sphere(1, 14, 6, pi / 2)
    mir.add(V, F, T(*p) @ rx(-pi / 2) @ S(0.048, 0.095, 0.032))
    mrim.add(*torus(1, 0.085, 24, 5), T(*p) @ S(0.048, 0.032, 0.05))
    empty(f'F312_Mirror_{"L" if s > 0 else "R"}', T(*p), ROOT)
make('F312_MirrorCowls', mir, 'paint', ROOT)
make('F312_MirrorRims', mrim, 'chrome', ROOT)

# =================================================================== engine: Tipo 242 60° V12, exhausts inside the vee
E0, E1 = -0.60, -1.15; EC, EL = (E0 + E1) / 2, E0 - E1
eng = Mesh(); alu = Mesh(); cams = Mesh(); crk = Mesh(); chrome = Mesh(); blk = Mesh()
eng.add(*box(0.30, 0.20, EL), T(0, 0.30, EC))
eng.add(*box(0.24, 0.09, EL - 0.06), T(0, 0.165, EC))                       # sump
for s in (1, -1):
    alu.add(*box(0.13, 0.10, EL - 0.02), T(s * 0.112, 0.43, EC) @ rz(-s * 0.52))   # heads
    cams.add(*cyl(1, 1, 1, 14), T(s * 0.142, 0.497, EC) @ rx(pi / 2) @ S(0.046, EL - 0.03, 0.033) @ rz(0))  # cam covers
    # injection: black inlet manifold plate outboard of each bank, six velocity stacks standing in it
    crk.add(*box(0.10, 0.045, EL - 0.04), T(s * 0.232, 0.50, EC) @ rz(-s * 0.5))
    for k in range(6):
        z = E0 - 0.05 - k * (EL - 0.1) / 5
        st, _, _ = lathe([(0.021, -0.03), (0.022, 0.02), (0.027, 0.045), (0.034, 0.055), (0.031, 0.06), (0.024, 0.052)], 10)
        stack_m = T(s * 0.248, 0.53, z) @ rz(-s * 0.5)
        chrome.add(st, lathe([(0.021, -0.03), (0.022, 0.02), (0.027, 0.045), (0.034, 0.055), (0.031, 0.06), (0.024, 0.052)], 10)[1], stack_m)
        blk.add(*cyl(0.021, 0.021, 0.004, 12), stack_m @ T(0, 0.05, 0))             # dark throat
    # spark-plug leads from the distributor along each bank
    for k in range(6):
        z = E0 - 0.05 - k * (EL - 0.1) / 5
        curve(f'F312_Lead_{s}_{k}', [(s * 0.02, 0.56, E0 + 0.05), (s * 0.12, 0.56, z + 0.04), (s * 0.165, 0.515, z)], 0.0035, 'black', res=3, bevel_res=0, parent=ROOT)
alu.add(*cyl(0.08, 0.08, 0.07, 18), T(0, 0.30, E0 + 0.02) @ rx(pi / 2))           # timing cover
alu.add(*cyl(0.035, 0.035, 0.08, 12), T(0, 0.52, E0 + 0.01) @ rx(pi / 2))          # distributor
# bell housing, gearbox, oil tank, rear crossmember
alu.add(*cyl(0.125, 0.115, 0.11, 18), T(0, 0.28, -1.21) @ rx(pi / 2))
alu.add(*box(0.24, 0.20, 0.38), T(0, 0.28, -1.43))
alu.add(*box(0.17, 0.08, 0.12), T(0, 0.42, -1.43))
alu.add(*cyl(0.06, 0.06, 0.26, 14), T(0, 0.28, -1.43) @ rz(pi / 2))                # diff side plates
make('F312_Block', eng, 'block', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.012, segments=2))])
make('F312_Castings', alu, 'alu', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.008, segments=1))])
make('F312_CamCovers', cams, 'cam', ROOT, recalc=True)
make('F312_Manifolds', crk, 'crackle', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.006, segments=1))])
make('F312_Stacks', chrome, 'chrome', ROOT)
make('F312_StackThroats', blk, 'black', ROOT)
curve('F312_Crossmember', [(-0.33, 0.32, -1.18), (0.33, 0.32, -1.18)], 0.013, 'alu', poly=True, bevel_res=1, parent=ROOT)
# exhausts: primaries rise out of the vee, knot over the cam covers and run back in two three-into-one
# collectors per bank to long megaphone tailpipes past the gearbox
for s in (1, -1):
    for k in range(6):
        z = E0 - 0.05 - k * (EL - 0.1) / 5; grp = 0 if k < 3 else 1; cx = s * (0.155 if grp == 0 else 0.075)
        curve(f'F312_Primary_{s}_{k}', [(s * 0.04, 0.46, z), (s * 0.032, 0.60, z - 0.02), (s * (0.06 + 0.03 * (k % 3)), 0.672, z - 0.1), (cx, 0.668, min(z - 0.25, -1.12))], 0.0205, 'exhaust', res=6, bevel_res=1, parent=ROOT)
    for cx in (0.075, 0.155):
        x = s * cx
        curve(f'F312_Tail_{s}_{cx}', [(x, 0.668, -1.1), (x, 0.672, -1.4), (x * 1.05, 0.69, -1.65), (x * 1.08, 0.70, -1.84)], 0.031, 'exhaust', res=6, bevel_res=1, parent=ROOT)
        mega = Mesh(); V, F, _ = lathe([(0.031, 0), (0.036, 0.05), (0.04, 0.07), (0.037, 0.072)], 16)
        mega.add(V, F, T(x * 1.08, 0.70, -1.84) @ rx(-pi / 2 + 0.05))
        make(f'F312_Mega_{s}_{cx}', mega, 'exhaust', ROOT)

# =================================================================== suspension (polished tube, steel links, red springs)
sus = Mesh(); stl = Mesh(); dmp = Mesh()
def tube(m, a, b, r, seg=8): V, F, mm = rod(a, b, r, seg); m.add(V, F, mm)
for s in (1, -1):
    hx = s * (TF - 0.075)
    tube(sus, (hx, 0.17, ZF), (s * 0.17, 0.18, ZF + 0.17), 0.011)                   # lower wishbone
    tube(sus, (hx, 0.17, ZF), (s * 0.17, 0.18, ZF - 0.17), 0.011)
    tube(sus, (hx, 0.40, ZF), (s * 0.20, 0.47, ZF + 0.02), 0.016)                    # top rocker into the tub
    tube(stl, (hx, 0.24, ZF + 0.08), (s * 0.16, 0.25, ZF + 0.12), 0.008)             # track rod
    rx_ = s * (TR - 0.09)
    tube(sus, (rx_, 0.18, ZR), (s * 0.12, 0.16, ZR + 0.17), 0.012)                   # rear lower wishbone
    tube(sus, (rx_, 0.18, ZR), (s * 0.12, 0.16, ZR - 0.15), 0.012)
    tube(sus, (rx_, 0.44, ZR), (s * 0.14, 0.46, ZR - 0.1), 0.011)                    # top link
    tube(sus, (rx_, 0.21, ZR + 0.03), (s * 0.30, 0.26, -0.62), 0.011)                # radius rods to the tub
    tube(sus, (rx_, 0.42, ZR + 0.03), (s * 0.30, 0.44, -0.64), 0.011)
    tube(stl, (s * 0.12, 0.28, ZR - 0.03), (rx_, RR, ZR), 0.018, 10)                  # driveshaft
    c0, c1 = Vector((s * (TR - 0.17), 0.22, ZR + 0.02)), Vector((s * 0.19, 0.55, ZR + 0.12))
    tube(dmp, tuple(c0), tuple(c0.lerp(c1, 0.75)), 0.017, 10); tube(sus, tuple(c0.lerp(c1, 0.7)), tuple(c1), 0.009)
    # coil spring
    d = (c1 - c0); L = d.length; d.normalize(); u = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 0, 1))
    v1 = d.cross(u).normalized(); v2 = d.cross(v1)
    a0 = c0.lerp(c1, 0.12); pts = []
    for i in range(6 * 9 + 1):
        t = i / (6 * 9); an = t * 6 * 2 * pi
        pts.append(tuple(a0 + d * (t * L * 0.72) + v1 * (cos(an) * 0.031) + v2 * (sin(an) * 0.031)))
    curve(f'F312_Spring_{s}', pts, 0.006, 'spring', poly=True, bevel_res=0, parent=ROOT)
# anti-roll bar across the back
tube(stl, (-0.42, 0.40, ZR - 0.12), (0.42, 0.40, ZR - 0.12), 0.008)
make('F312_Suspension', sus, 'alu', ROOT)
make('F312_Links', stl, 'steel', ROOT)
make('F312_Dampers', dmp, 'black', ROOT)

# =================================================================== driver (torso; the arms are jointed in the game)
drv = Mesh()
drv.add(*sphere(1, 16, 10), T(0, 0.50, -0.22) @ rx(-0.25) @ S(0.17, 0.17, 0.12))      # torso
drv.add(*sphere(1, 16, 8), T(0, 0.655, -0.16) @ S(0.215, 0.07, 0.085))                 # shoulders
make('F312_Driver', drv, 'overalls', ROOT, recalc=True)
nk = Mesh(); nk.add(*cyl(0.048, 0.052, 0.1, 12), T(0, 0.72, -0.13) @ rx(0.3)); make('F312_Neck', nk, 'skin', ROOT, recalc=True)
HEAD = empty('F312_Head', T(0, 0.8, -0.1), ROOT)
hm = Mesh()
hm.add(*sphere(0.128, 24, 14), T(0, 0.815, -0.1) @ S(1, 1.0, 1.08))
hm.add(*sphere(1, 20, 6, pi / 2), T(0, 0.893, -0.005) @ rx(0.45) @ S(0.112, 0.014, 0.1))   # peak
make('F312_Helmet', hm, 'helmet', HEAD, recalc=True)
face = Mesh(); face.add(*sphere(0.098, 18, 12), T(0, 0.79, -0.042)); make('F312_Face', face, 'skin', HEAD, recalc=True)
gg = Mesh()
gg.add(*torus(0.131, 0.011, 28, 5, pi * 1.2), T(0, 0.83, -0.1) @ rx(pi / 2) @ S(1, 1.08, 1) @ rz(0.9 * pi))
for s in (1, -1): gg.add(*cyl(0.034, 0.036, 0.03, 16), T(s * 0.045, 0.825, 0.048) @ rx(pi / 2))
make('F312_GoggleStrap', gg, 'black', HEAD, recalc=True)
lens = Mesh()
for s in (1, -1): lens.add(*cyl(0.029, 0.029, 0.004, 16), T(s * 0.045, 0.825, 0.064) @ rx(pi / 2))
make('F312_Goggles', lens, 'chrome', HEAD, recalc=True)
# white helmet stripe and visor lip
hs = Mesh(); hs.add(*torus(0.131, 0.006, 40, 4, pi), T(0, 0.815, -0.1) @ ry(pi / 2) @ S(1, 1, 1.08)); make('F312_HelmetStripe', hs, 'paint', HEAD)

# =================================================================== steering wheel (local: rim in xy, column along +z)
STEER = empty('F312_Steer', T(0, 0.585, 0.15) @ rx(0.42), ROOT)
SW = T(0, 0.585, 0.15) @ rx(0.42)
sw = Mesh(); sw.add(*torus(0.165, 0.0135, 48, 8), SW); make('F312_SteerRim', sw, 'wood', STEER)
sp = Mesh()
for a in (0, pi, -pi / 2):
    V, F = box(0.152, 0.024, 0.004); sp.add(V, F, SW @ rz(a) @ T(0.088, 0, 0.012))
make('F312_SteerSpokes', sp, 'alu', STEER, recalc=True, smooth=False)
bs = Mesh(); bs.add(*cyl(0.036, 0.042, 0.045, 18), SW @ T(0, 0, 0.028) @ rx(pi / 2)); bs.add(*cyl(0.018, 0.018, 0.22, 10), SW @ T(0, 0, 0.15) @ rx(pi / 2))
make('F312_SteerBoss', bs, 'black', STEER, recalc=True)
badge = Mesh(); badge.add(*cyl(0.022, 0.022, 0.004, 18), SW @ T(0, 0, 0.004) @ rx(pi / 2)); make('F312_HornPush', badge, 'chrome', STEER, recalc=True)

# =================================================================== dash: black crackle panel with chrome bezels for the live gauges
DM = T(0, 0.655, 0.25) @ rx(0.45)
DASH = empty('F312_Dash', DM, ROOT)
dp = Mesh(); dp.add(*box(0.46, 0.105, 0.02), DM); make('F312_DashPanel', dp, 'crackle', DASH, recalc=True, mods=[('BEVEL', dict(width=0.006, segments=2))])
bz = Mesh()
for gx, gy, gr in ((0, 0.008, 0.042), (0.1, 0.004, 0.027), (-0.1, 0.004, 0.027), (0.172, 0.0, 0.021), (-0.172, 0.0, 0.021)):
    bz.add(*torus(gr + 0.003, 0.0035, 20, 4), DM @ T(gx, gy, -0.012))
make('F312_DashBezels', bz, 'chrome', DASH)

# =================================================================== wheels: cast magnesium five-spoke, knock-off spinner, cross-ply tyres
def wheel(c):
    front, s = c[0] == 'F', (1 if c[1] == 'L' else -1)
    R = RF if front else RR; W = 0.20 if front else 0.32; hw = W / 2; rim = 0.19
    hub = T(s * (TF if front else TR), R, ZF if front else ZR)
    node = empty('F312_Wheel_' + c, hub, ROOT)
    # tyre: lathe about the axle (model x); UV: u around, v along the profile (12 points, see tyreTex in the game)
    prof = [(rim, -hw * 0.98), (rim + 0.03, -hw * 1.02), (R - 0.05, -hw * 1.04), (R - 0.022, -hw * 0.98), (R - 0.006, -hw * 0.82), (R, -hw * 0.5),
            (R, hw * 0.5), (R - 0.006, hw * 0.82), (R - 0.022, hw * 0.98), (R - 0.05, hw * 1.04), (rim + 0.03, hw * 1.02), (rim, hw * 0.98)]
    ty = Mesh(); V, F, U = lathe(prof, 48, uv=True); U = [[(1 - u, v) if s > 0 else (1 - u, 1 - v) for u, v in f] for f in U]   # lettering reads from outside on both sides
    ty.add(V, F, hub @ rz(-pi / 2), U)
    make(f'F312_Tyre_{c}', ty, 'tyreF' if front else 'tyreR', node)
    mg = Mesh()
    mg.add(*cyl(rim, rim, W * 0.94, 32, caps=False), hub @ rz(pi / 2))                                   # barrel
    fx = s * hw * 0.62
    lipV, lipF, _ = lathe([(rim - 0.004, -0.004), (rim + 0.012, 0.0), (rim + 0.012, 0.008), (rim - 0.004, 0.01)], 32)
    mg.add(lipV, lipF, hub @ T(s * hw * 0.97, 0, 0) @ rz(-s * pi / 2))                                     # outer rim flange
    mg.add(*cyl(0.192, 0.192, 0.012, 32), hub @ T(fx + s * 0.002, 0, 0) @ rz(pi / 2))                       # face ring backing
    for k in range(5):                                                                                       # broad tapered spokes
        a = k / 5 * 2 * pi
        sv = [(0, 0.04, -0.052), (0, 0.186, -0.034), (0, 0.186, 0.034), (0, 0.04, 0.052)]
        V = [(x0 + dx, y, z) for dx in (0.0, s * 0.03) for (x0, y, z) in sv]
        F = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        mg.add(V, F, hub @ T(fx - s * 0.004, 0, 0) @ rx(a))
    mg.add(*cyl(0.062, 0.072, 0.065, 20), hub @ T(fx + s * 0.012, 0, 0) @ rz(pi / 2))                     # hub boss
    make(f'F312_Rim_{c}', mg, 'mag', node, recalc=True)
    sp = Mesh()                                                                                              # three-eared knock-off
    sp.add(*cyl(0.034, 0.04, 0.035, 12), hub @ T(fx + s * 0.06, 0, 0) @ rz(pi / 2))
    for k in range(3):
        a = k / 3 * 2 * pi
        sp.add(*box(0.02, 0.085, 0.014), hub @ T(fx + s * 0.07, 0, 0) @ rx(a) @ T(0, 0.055, 0))
    make(f'F312_Spinner_{c}', sp, 'chrome', node, recalc=True, mods=[('BEVEL', dict(width=0.004, segments=1))])
    dk = Mesh()
    dk.add(*cyl(0.13, 0.13, 0.012, 28), hub @ T(-s * hw * 0.4, 0, 0) @ rz(pi / 2))                          # brake disc
    make(f'F312_Disc_{c}', dk, 'steel', node, recalc=True)
    well = Mesh(); well.add(*cyl(0.188, 0.188, 0.004, 32), hub @ T(-s * hw * 0.05, 0, 0) @ rz(pi / 2))
    make(f'F312_Well_{c}', well, 'black', node, recalc=True)
    up = empty('F312_Upright_' + c, hub, ROOT)
    ca = Mesh(); ca.add(*box(0.05, 0.09, 0.075), hub @ T(-s * hw * 0.4, 0.105, -0.06) @ rx(0.6))
    make(f'F312_Caliper_{c}', ca, 'black', up, recalc=True, mods=[('BEVEL', dict(width=0.008, segments=2))])
    ut = Mesh(); ut.add(*box(0.05, 0.26, 0.07), hub @ T(-s * (hw * 0.45 + 0.05), 0.02, 0))
    make(f'F312_UprightBody_{c}', ut, 'alu', up, recalc=True, mods=[('BEVEL', dict(width=0.01, segments=2))])
for c in ('FL', 'FR', 'RL', 'RR'): wheel(c)

# =================================================================== finish
# the .blend keeps everything live (modifiers, curves, cutters) for editing
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'ferrari312.blend'))
# export copy: curves to meshes, modifiers applied, cutters dropped, normals split at hard edges (> 40 degrees)
for o in COLL.objects: o.hide_set(False); o.select_set(o.type in ('MESH', 'CURVE') and not o.name.startswith('Cut_'))
bpy.context.view_layer.objects.active = TUB
bpy.ops.object.convert(target='MESH')
for o in [o for o in COLL.objects if o.name.startswith('Cut_')]: bpy.data.objects.remove(o)
tris = 0; PER = []
for o in COLL.objects:
    if o.type != 'MESH': continue
    me = o.data
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(40))
    me.calc_loop_triangles(); tris += len(me.loop_triangles); PER.append((len(me.loop_triangles), o.name))
for o in COLL.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'ferrari312_raw.glb'), export_format='GLB', use_selection=False, export_apply=False,
                          export_yup=True, export_normals=True, export_materials='EXPORT')
print('TRIS', tris); print(sorted(PER, reverse=True))
