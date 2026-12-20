# Esferair 312/67 for Gridline, built in Blender (bpy). Run with Blender 4.2+ / the bpy module:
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
    'tyreR': ((0.02, 0.02, 0.02), 0, 0.9), 'glass': ((0.4, 0.48, 0.46), 0, 0.05), 'lens': ((0.03, 0.035, 0.04), 0.6, 0.08), 'wood': ((0.14, 0.04, 0.01), 0, 0.45),
    'overalls': ((0.06, 0.15, 0.4), 0, 0.85), 'skin': ((0.58, 0.27, 0.16), 0, 0.7), 'glove': ((0.25, 0.1, 0.025), 0, 0.8),
    'helmet': ((0.87, 0.86, 0.8), 0, 0.3), 'leather': ((0.035, 0.03, 0.028), 0, 0.7), 'magdark': ((0.12, 0.085, 0.04), 0.5, 0.45),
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


def rrect_prism(cx, cz, hx, hz, y0, y1, e=4.0, n=48, front_taper=0.0):
    """vertical prism with a rounded-rectangle (superellipse) section; front_taper narrows the +z end"""
    ring = []
    for i in range(n):
        t = 2 * pi * i / n; c, sn = cos(t), sin(t); k = 2 / e
        z = hz * math.copysign(abs(c) ** k, c); x = hx * math.copysign(abs(sn) ** k, sn) * (1 - front_taper * max(0.0, z / hz))
        ring.append((cx + x, cz + z))
    V = [(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring]
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    return V, F

ROOT = empty('F312_Root')

# =================================================================== the tub
# Long, low riveted cigar (measured off period side/plan views, 2.4 m wheelbase): the nose tip 0.68 m ahead of the
# front axle at 0.30 m, a straight rising top line to the cockpit (0.645 m), flat floor at 0.145 m, near-parallel
# sides 0.68 m across from the cockpit to the nose seam, a vertical bulkhead behind the seat, then low side
# pontoons alongside the engine to the rear wheels.
def sec(z, top, bot, w, e): return (z, (top + bot) / 2, w, (top - bot) / 2, e)
SECTIONS = [
    sec(1.885, 0.335, 0.245, 0.10, 2.2), sec(1.878, 0.362, 0.212, 0.19, 2.5), sec(1.855, 0.385, 0.188, 0.245, 2.8),
    sec(1.80, 0.405, 0.168, 0.282, 3.2), sec(1.70, 0.425, 0.155, 0.305, 3.6), sec(1.52, 0.458, 0.148, 0.320, 4.0),
    sec(1.27, 0.500, 0.145, 0.328, 4.2), sec(1.00, 0.548, 0.145, 0.333, 4.3), sec(0.86, 0.570, 0.145, 0.335, 4.35),
    sec(0.75, 0.590, 0.145, 0.336, 4.4), sec(0.62, 0.608, 0.145, 0.337, 4.5), sec(0.50, 0.624, 0.145, 0.338, 4.6),
    sec(0.38, 0.636, 0.145, 0.339, 4.7), sec(0.25, 0.643, 0.145, 0.340, 4.8), sec(0.00, 0.647, 0.145, 0.341, 5.0),
    sec(-0.25, 0.647, 0.145, 0.341, 5.0), sec(-0.345, 0.645, 0.145, 0.340, 5.0), sec(-0.358, 0.630, 0.145, 0.339, 5.0),
    sec(-0.372, 0.476, 0.145, 0.337, 5.0), sec(-0.386, 0.462, 0.145, 0.336, 5.0), sec(-0.60, 0.460, 0.148, 0.334, 4.8),
    sec(-0.82, 0.452, 0.155, 0.328, 4.4), sec(-0.93, 0.425, 0.165, 0.305, 3.6), sec(-0.985, 0.37, 0.18, 0.25, 2.8),
    sec(-1.0, 0.33, 0.195, 0.17, 2.4),
]
def ring_pt(s, t):
    z, yc, w, h, e = s; c, sn = cos(t), sin(t); k = 2 / e
    return (w * math.copysign(abs(c) ** k, c), yc + h * math.copysign(abs(sn) ** k, sn), z)
def section_at(z):
    for a, b in zip(SECTIONS, SECTIONS[1:]):
        if a[0] >= z >= b[0]:
            f = (a[0] - z) / (a[0] - b[0]); return [a[i] + (b[i] - a[i]) * f for i in range(5)]
    return list(SECTIONS[-1])
def tub_top(x, z):
    z0, yc, w, h, e = section_at(z); u = min(0.999, abs(x) / w)
    return yc + h * (1 - u ** e) ** (1 / e) + hump(x, z)
def tub_side(y, z):
    z0, yc, w, h, e = section_at(z); v = min(0.999, abs(y - yc) / h)
    return w * (1 - v ** e) ** (1 / e)
NR = 36
tub = Mesh()
V = [ring_pt(s, 2 * pi * j / NR) for s in SECTIONS for j in range(NR)]
F = [(k * NR + j, (k + 1) * NR + j, (k + 1) * NR + (j + 1) % NR, k * NR + (j + 1) % NR) for k in range(len(SECTIONS) - 1) for j in range(NR)]
nV = len(V); V.append((0, SECTIONS[0][1], SECTIONS[0][0] + 0.002)); V.append((0, SECTIONS[-1][1], SECTIONS[-1][0] - 0.004))
F += [(nV, j, (j + 1) % NR) for j in range(NR)]
F += [(nV + 1, (len(SECTIONS) - 1) * NR + (j + 1) % NR, (len(SECTIONS) - 1) * NR + j) for j in range(NR)]
def hump(x, z):
    # scuttle: a broad low dome over the dash, highest at the screen, fading out toward the filler cap
    if z < 0.05 or z > 0.98: return 0.0
    fz = (1 - ((z - 0.32) / (0.66 if z > 0.32 else 0.3)) ** 2); fx = 1 - (x / 0.25) ** 2
    return 0.048 * max(0.0, fz) ** 1.2 * max(0.0, fx) ** 1.6
V = [(x, y + (hump(x, z) if y > 0.45 else 0.0), z) for x, y, z in V]
tub.add(V, F)
TUB = make('F312_Tub', tub, 'paint', ROOT, recalc=True, mods=[('SUBSURF', dict(levels=1, render_levels=2))])

# cockpit: a long, wide opening (thin side walls) from the scuttle back to the bulkhead
CKZ0, CKZ1, CKW = -0.345, 0.335, 0.296
ck = Mesh(); ck.add(*rrect_prism(0, (CKZ0 + CKZ1) / 2, CKW, (CKZ1 - CKZ0) / 2, 0.26, 1.2, e=3.2, front_taper=0.18))
CK = make('Cut_Cockpit', ck, 'black', ROOT, recalc=True); bool_cut(TUB, CK)
# engine bay: a channel between the side pontoons
eb = Mesh(); eb.add(*rrect_prism(0, -0.70, 0.236, 0.31, 0.25, 1.2, e=6))
EB = make('Cut_EngineBay', eb, 'black', ROOT, recalc=True); bool_cut(TUB, EB)
# nose intake: a wide rounded "mouth", dark inside
ni = Mesh(); V, F = rrect_prism(0, 0, 0.168, 0.058, -0.09, 0.09, e=3.0, n=40)
ni.add(V, F, T(0, 0.292, 1.86) @ rx(-pi / 2))
NI = make('Cut_Intake', ni, 'crackle', ROOT, recalc=True); bool_cut(TUB, NI)
for o in (CK, EB, NI): o.hide_set(True)
rad = Mesh(); rad.add(*box(0.33, 0.11, 0.01), T(0, 0.292, 1.775))
make('F312_Radiator', rad, 'crackle', ROOT, smooth=False)

# scuttle cowl ahead of the cockpit: a low hump over the dash and steering column, carrying the screen
# low wraparound screen on the cowl's rear edge
scr = Mesh(); V, F, _ = lathe([(0.205, 0.0), (0.212, 0.06)], 26, -1.15, 1.15, closed=False)
scr.add(V, F, T(0, 0.682, 0.13) @ rx(-0.30))
make('F312_Screen', scr, 'glass', ROOT)
fr = Mesh(); fr.add(*torus(0.2055, 0.0035, 26, 4, 2.3), T(0, 0.682, 0.13) @ rx(-0.30) @ rx(pi / 2) @ rz(pi / 2 - 1.15))
make('F312_ScreenFrame', fr, 'black', ROOT)

# thin rubber edging around the cockpit opening, ribbed seat, floor, bulkhead
def ck_ring(n=64):
    pts = []
    for i in range(n):
        t = 2 * pi * i / n; c, sn = cos(t), sin(t); k = 2 / 3.2; hz = (CKZ1 - CKZ0) / 2
        z = hz * math.copysign(abs(c) ** k, c); x = CKW * math.copysign(abs(sn) ** k, sn) * (1 - 0.18 * max(0.0, z / hz))
        pts.append((x, (CKZ0 + CKZ1) / 2 + z))
    return pts
roll = [(x, tub_top(x, z) + 0.002, z) for x, z in ck_ring(64)]
curve('F312_CockpitEdge', roll + [roll[0]], 0.008, 'black', res=1, bevel_res=1, parent=ROOT)
seat = Mesh()
seat.add(*box(0.50, 0.03, 0.66), T(0, 0.275, -0.02))                               # floor
for k in range(9): seat.add(*cyl(0.022, 0.022, 0.46, 10), T(0, 0.31, -0.30 + k * 0.035) @ rz(pi / 2))           # ribbed seat pan
for k in range(7): seat.add(*cyl(0.022, 0.022, 0.46, 10), T(0, 0.34 + k * 0.042, -0.335 - k * 0.006) @ rz(pi / 2))  # ribbed back
make('F312_Seat', seat, 'leather', ROOT, recalc=True)

# panel seams (nose cone joint at the front axle, cowl) and rivet rows
def seam_at(z, grow=1.004, n=48, upper=False):
    s = section_at(z); pts = []
    for j in range(n + 1):
        t = (pi if upper else 2 * pi) * j / n
        x, y, zz = ring_pt(s, t); pts.append((x * grow, s[1] + (y - s[1]) * grow, z))
    return pts
curve('F312_Seam_Nose', seam_at(1.27), 0.0025, 'black', res=1, bevel_res=0, parent=ROOT)
riv = Mesh()
def rivet(x, y, z, s): riv.add(*sphere(0.0042, 4, 1, pi / 2), T(x, y, z) @ rz(s * pi / 2))
for s in (1, -1):
    for row_y, z0, z1 in ((0.200, 1.2, -0.95), (0.600, 1.15, -0.30), (0.40, -0.40, -0.92)):
        n = int((z0 - z1) / 0.065)
        for k in range(n + 1):
            z = z0 - (z0 - z1) * k / n
            if row_y > 0.5 and CKZ0 < z < CKZ1: continue
            x = tub_side(row_y, z)
            if x > 0.05: rivet(s * (x - 0.0012), row_y, z, s)
    for k in range(8):   # vertical rows at the nose joint and behind the cockpit
        y = 0.18 + k * 0.045
        for z in (1.25, -0.33):
            if y < tub_top(0.3, z) - 0.02: rivet(s * (tub_side(y, z) - 0.0012), y, z, s)
make('F312_Rivets', riv, 'alu', ROOT)
# filler cap on the nose ahead of the cowl
cap = Mesh(); cap.add(*cyl(0.038, 0.038, 0.016, 20), T(0, tub_top(0, 1.02) + 0.003, 1.02) @ rx(-0.18))
make('F312_Filler', cap, 'chrome', ROOT, recalc=True)
# small cooler plates on the flanks behind the cockpit
cp = Mesh()
for s in (1, -1):
    for y in (0.27, 0.42): cp.add(*box(0.006, 0.045, 0.1), T(s * (tub_side(y, -0.45) + 0.002), y, -0.45))
make('F312_Plates', cp, 'alu', ROOT, recalc=True)

# roll hoop: black, tall and narrow, braced back to the engine; catch tanks behind it
curve('F312_RollHoop', [(0.13, 0.60, -0.38), (0.125, 0.74, -0.39), (0.07, 0.815, -0.40), (0, 0.825, -0.40), (-0.07, 0.815, -0.40), (-0.125, 0.74, -0.39), (-0.13, 0.60, -0.38)], 0.0135, 'black', res=6, bevel_res=2, parent=ROOT)
for s in (1, -1): curve(f'F312_HoopBrace_{"L" if s > 0 else "R"}', [(s * 0.09, 0.79, -0.41), (s * 0.17, 0.52, -0.78)], 0.008, 'black', poly=True, bevel_res=1, parent=ROOT)
tk = Mesh()
tk.add(*cyl(0.038, 0.038, 0.15, 16), T(0.075, 0.555, -0.46)); tk.add(*cyl(0.032, 0.032, 0.11, 16), T(-0.07, 0.54, -0.46))
make('F312_CatchTanks', tk, 'alu', ROOT, recalc=True)

# mirrors: round chrome heads on twin stalks either side of the screen
mir = Mesh(); stl = Mesh()
for s in (1, -1):
    x = s * 0.285; z = 0.33; base = tub_top(x, z); p = (x, base + 0.072, z)
    V, F = sphere(1, 16, 6, pi / 2)
    mir.add(V, F, T(*p) @ rx(-pi / 2) @ S(0.052, 0.034, 0.036))
    for dx in (-0.016, 0.016):
        V, F, m = rod((x + dx, base - 0.01, z + 0.01), (x + dx * 0.6, p[1] - 0.02, z + 0.006), 0.0032, 6); stl.add(V, F, m)
    empty(f'F312_Mirror_{"L" if s > 0 else "R"}', T(*p), ROOT)
make('F312_MirrorHeads', mir, 'chrome', ROOT)
make('F312_MirrorStalks', stl, 'black', ROOT)

# nose top: two dark radiator outlets, laid on the surface once the tub is evaluated (see finish)
VENTS = [(s * 0.135, 1.45, s * 0.45) for s in (1, -1)]

# =================================================================== engine: Tran 242 60° V12, injection outboard, exhausts in the vee
E0, E1 = -0.42, -1.0; EC, EL = (E0 + E1) / 2, E0 - E1
eng = Mesh(); alu = Mesh(); cams = Mesh(); stk = Mesh(); caps = Mesh(); gb = Mesh(); red = Mesh()
eng.add(*box(0.27, 0.20, EL), T(0, 0.33, EC))
eng.add(*box(0.20, 0.09, EL - 0.05), T(0, 0.2, EC))                                    # sump
for s in (1, -1):
    eng.add(*box(0.12, 0.09, EL - 0.02), T(s * 0.105, 0.45, EC) @ rz(-s * 0.52))        # heads
    cams.add(*cyl(1, 1, 1, 14), T(s * 0.13, 0.515, EC) @ rz(-s * 0.35) @ rx(pi / 2) @ S(0.05, EL - 0.04, 0.03))   # cam covers
    alu.add(*box(0.09, 0.03, EL - 0.04), T(s * 0.215, 0.495, EC) @ rz(-s * 0.55))      # inlet manifolds
    for k in range(6):
        z = E0 - 0.045 - k * (EL - 0.09) / 5
        m = T(s * 0.262, 0.545, z) @ rz(-s * 0.55)
        stk.add(*cyl(0.021, 0.023, 0.085, 12), m)                                        # black injection stacks
        caps.add(*sphere(0.026, 10, 3, pi / 2), m @ T(0, 0.045, 0) @ rx(pi))            # chrome gauze domes
    for k in range(6):   # plug leads along each bank
        z = E0 - 0.045 - k * (EL - 0.09) / 5
        curve(f'F312_Lead_{s}_{k}', [(s * 0.02, 0.58, E0 + 0.02), (s * 0.10, 0.57, z + 0.03), (s * 0.15, 0.535, z)], 0.003, 'black', res=3, bevel_res=0, parent=ROOT)
alu.add(*cyl(0.075, 0.075, 0.06, 18), T(0, 0.33, E0 + 0.01) @ rx(pi / 2))               # timing cover
alu.add(*cyl(0.12, 0.11, 0.1, 18), T(0, 0.29, E1 - 0.05) @ rx(pi / 2))                  # bell housing
# gearbox: house-shaped casing behind the axle, red cap on the end
pent = [(-0.12, 0.17), (0.12, 0.17), (0.12, 0.36), (0, 0.45), (-0.12, 0.36)]
z0g, z1g = -1.08, -1.56
V = [(x, y, z0g) for x, y in pent] + [(x, y, z1g) for x, y in pent]
F = [(i, (i + 1) % 5, 5 + (i + 1) % 5, 5 + i) for i in range(5)] + [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)]
gb.add(V, F)
gb.add(*cyl(0.06, 0.06, 0.30, 16), T(0, 0.27, -1.2) @ rz(pi / 2))                       # diff side covers
red.add(*cyl(0.048, 0.048, 0.08, 18), T(0, 0.27, -1.60) @ rx(pi / 2))
alu.add(*cyl(0.03, 0.03, 0.012, 18), T(0, 0.27, -1.645) @ rx(pi / 2))
make('F312_Block', eng, 'block', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.01, segments=1))])
make('F312_Castings', alu, 'alu', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.006, segments=1))])
make('F312_CamCovers', cams, 'cam', ROOT, recalc=True)
make('F312_Stacks', stk, 'black', ROOT, recalc=True)
make('F312_StackDomes', caps, 'chrome', ROOT)
make('F312_Gearbox', gb, 'block', ROOT, recalc=True, mods=[('BEVEL', dict(width=0.012, segments=2))])
make('F312_GearboxCap', red, 'spring', ROOT, recalc=True)
curve('F312_Crossmember', [(-0.30, 0.34, -1.05), (0.30, 0.34, -1.05)], 0.012, 'alu', poly=True, bevel_res=1, parent=ROOT)
# exhausts: twelve primaries rise out of the vee and gather into four big chrome pipes running back over the gearbox
TAILS = [(-0.12, -1.66), (-0.045, -1.74), (0.045, -1.74), (0.12, -1.66)]
for s in (1, -1):
    for k in range(6):
        z = E0 - 0.045 - k * (EL - 0.09) / 5; tx = s * (0.12 if k < 3 else 0.045)
        curve(f'F312_Primary_{s}_{k}', [(s * 0.045, 0.50, z), (s * 0.04, 0.63, z - 0.03), (s * (0.03 + 0.03 * (k % 3)), 0.70, z - 0.13), (tx, 0.66, max(-0.98, z - 0.35))], 0.019, 'chrome', res=6, bevel_res=1, parent=ROOT)
for tx, tz in TAILS:
    curve(f'F312_Tail_{tx}', [(tx * 0.9, 0.665, -0.95), (tx, 0.63, -1.2), (tx, 0.60, -1.45), (tx * 1.02, 0.585, tz)], 0.034, 'chrome', res=8, bevel_res=2, parent=ROOT, caps=False)
    ring = Mesh(); ring.add(*torus(0.034, 0.004, 18, 4), T(tx * 1.02, 0.585, tz))
    make(f'F312_TailLip_{tx}', ring, 'chrome', ROOT)
    inner = Mesh(); inner.add(*cyl(0.031, 0.031, 0.003, 16), T(tx * 1.02, 0.585, tz + 0.03) @ rx(pi / 2))
    make(f'F312_TailSoot_{tx}', inner, 'black', ROOT, recalc=True)

# =================================================================== suspension
sus = Mesh(); lnk = Mesh(); dmp = Mesh()
def tube(m, a, b, r, seg=8): V, F, mm = rod(a, b, r, seg); m.add(V, F, mm)
for s in (1, -1):
    hx = s * (TF - 0.075)
    tube(sus, (hx, 0.17, ZF), (s * 0.20, 0.17, ZF + 0.26), 0.011)                 # lower wishbone
    tube(sus, (hx, 0.17, ZF), (s * 0.20, 0.17, ZF - 0.22), 0.011)
    tube(sus, (hx, 0.41, ZF), (s * 0.24, 0.47, ZF + 0.02), 0.017)                  # top rocker into the tub
    tube(lnk, (hx, 0.25, ZF + 0.08), (s * 0.18, 0.25, ZF + 0.13), 0.008)           # track rod
    rx_ = s * (TR - 0.09)
    tube(sus, (rx_, 0.17, ZR), (s * 0.13, 0.15, ZR + 0.15), 0.012)                 # rear lower wishbone
    tube(sus, (rx_, 0.17, ZR), (s * 0.13, 0.15, ZR - 0.17), 0.012)
    tube(sus, (rx_, 0.44, ZR), (s * 0.12, 0.42, ZR - 0.05), 0.012)                 # top transverse link
    tube(sus, (rx_, 0.20, ZR + 0.03), (s * 0.30, 0.22, -0.66), 0.011)              # radius rods forward to the pontoons
    tube(sus, (rx_, 0.42, ZR + 0.03), (s * 0.30, 0.42, -0.70), 0.011)
    tube(lnk, (s * 0.12, 0.27, ZR - 0.02), (rx_, RR, ZR), 0.018, 10)                # driveshaft
    c0, c1 = Vector((s * (TR - 0.16), 0.20, ZR + 0.03)), Vector((s * 0.18, 0.52, ZR + 0.10))
    tube(dmp, tuple(c0), tuple(c0.lerp(c1, 0.75)), 0.016, 10); tube(sus, tuple(c0.lerp(c1, 0.7)), tuple(c1), 0.009)
    d = (c1 - c0); L = d.length; d.normalize(); u = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 0, 1))
    v1 = d.cross(u).normalized(); v2 = d.cross(v1); a0 = c0.lerp(c1, 0.12); pts = []
    for i in range(6 * 9 + 1):
        t = i / (6 * 9); an = t * 6 * 2 * pi
        pts.append(tuple(a0 + d * (t * L * 0.72) + v1 * (cos(an) * 0.030) + v2 * (sin(an) * 0.030)))
    curve(f'F312_Spring_{s}', pts, 0.0055, 'black', poly=True, bevel_res=0, parent=ROOT)
tube(lnk, (-0.40, 0.46, ZR - 0.10), (0.40, 0.46, ZR - 0.10), 0.009)                  # rear anti-roll bar
make('F312_Suspension', sus, 'chrome', ROOT)
make('F312_Links', lnk, 'steel', ROOT)
make('F312_Dampers', dmp, 'black', ROOT)

# =================================================================== driver (torso; the arms are jointed in the game)
drv = Mesh()
drv.add(*sphere(1, 16, 10), T(0, 0.48, -0.18) @ rx(-0.3) @ S(0.17, 0.17, 0.12))     # torso
drv.add(*sphere(1, 16, 8), T(0, 0.635, -0.15) @ S(0.21, 0.065, 0.085))               # shoulders
make('F312_Driver', drv, 'overalls', ROOT, recalc=True)
nk = Mesh(); nk.add(*cyl(0.048, 0.052, 0.1, 12), T(0, 0.70, -0.12) @ rx(0.3)); make('F312_Neck', nk, 'skin', ROOT, recalc=True)
HY = 0.79
HEAD = empty('F312_Head', T(0, HY, -0.1), ROOT)
# open-face helmet: shell with the face opening cut out, padded rim, small snap-on peak at the brow
HC, HR = Vector((0, HY, -0.1)), (0.128, 0.128, 0.138)
def hdir(t, p): return Vector((sin(p) * sin(t), cos(p), sin(p) * cos(t)))   # p from the crown, t from the front
def in_open(d): return d.z > 0 and (d.x / 0.8) ** 4 + ((d.y + 0.15) / 0.55) ** 4 < 1
NT, NP = 28, 16
hm = Mesh(); V = []; F = []
for i in range(NP + 1):
    for j in range(NT): d = hdir(2 * pi * j / NT, pi * 0.82 * i / NP); V.append((HC.x + d.x * HR[0], HC.y + d.y * HR[1], HC.z + d.z * HR[2]))
for i in range(NP):
    for j in range(NT):
        j1 = (j + 1) % NT; dc = hdir(2 * pi * (j + 0.5) / NT, pi * 0.82 * (i + 0.5) / NP)
        if not in_open(dc): F.append((i * NT + j, (i + 1) * NT + j, (i + 1) * NT + j1, i * NT + j1))
hm.add(V, F)
make('F312_Helmet', hm, 'helmet', HEAD, recalc=True, mods=[('SOLIDIFY', dict(thickness=0.006, offset=-1))])
rim = []
for k in range(41):
    a = 2 * pi * k / 40; c, sn = cos(a), sin(a)
    dx, dy = 0.8 * math.copysign(abs(c) ** 0.5, c), -0.15 + 0.55 * math.copysign(abs(sn) ** 0.5, sn)
    d = Vector((dx, dy, math.sqrt(max(0.0, 1 - dx * dx - dy * dy))))
    rim.append((HC.x + d.x * HR[0], HC.y + d.y * HR[1], HC.z + d.z * HR[2]))
curve('F312_HelmetRim', rim, 0.0055, 'leather', res=1, bevel_res=1, parent=HEAD)
pk = Mesh(); pk.add(*sphere(1, 20, 4, pi / 2), T(0, HY + 0.07, 0.0) @ rx(-0.15) @ S(0.075, 0.005, 0.05))
make('F312_HelmetPeak', pk, 'helmet', HEAD, recalc=True)
face = Mesh(); face.add(*sphere(1, 18, 12), T(0, HY - 0.025, -0.055) @ S(0.105, 0.1, 0.09)); face.add(*sphere(1, 10, 6), T(0, HY - 0.038, 0.032) @ rx(0.3) @ S(0.016, 0.028, 0.02)); make('F312_Face', face, 'skin', HEAD, recalc=True)
# goggles: one wide curved smoked lens in a black rubber frame across the eyes; the strap runs round the back of the helmet
GC = T(0, HY + 0.01, -0.06) @ S(1.15, 1, 1)
gg = Mesh()
V, F, _ = lathe([(0.088, -0.026), (0.0935, -0.024), (0.095, 0.0), (0.0935, 0.024), (0.088, 0.026)], 24, -1.05, 1.05, closed=False)
gg.add(V, F, GC)
gg.add(*torus(0.1325, 0.006, 28, 4, pi * 1.1), T(0, HY + 0.01, -0.1) @ rx(pi / 2) @ S(1, 1.08, 1) @ rz(0.95 * pi))
make('F312_GoggleStrap', gg, 'black', HEAD, recalc=True)
lens = Mesh()
V, F, _ = lathe([(0.0955, -0.018), (0.0975, 0.0), (0.0955, 0.018)], 20, -0.85, 0.85, closed=False)
lens.add(V, F, GC)
make('F312_Goggles', lens, 'lens', HEAD, recalc=True)
hs = Mesh(); hs.add(*torus(0.131, 0.006, 40, 4, pi), T(0, HY, -0.1) @ ry(pi / 2) @ S(1, 1, 1.08)); make('F312_HelmetStripe', hs, 'paint', HEAD)

# =================================================================== steering wheel (local: rim in xy, column along +z): black leather rim, alloy spokes
SW = T(0, 0.575, 0.12) @ rx(0.42)
STEER = empty('F312_Steer', SW, ROOT)
sw = Mesh(); sw.add(*torus(0.16, 0.0135, 48, 8), SW); make('F312_SteerRim', sw, 'leather', STEER)
sp = Mesh()
for a in (0, pi, -pi / 2):
    V, F = box(0.146, 0.026, 0.004); sp.add(V, F, SW @ rz(a) @ T(0.085, 0, 0.012))
make('F312_SteerSpokes', sp, 'alu', STEER, recalc=True, smooth=False)
bs = Mesh(); bs.add(*cyl(0.036, 0.042, 0.045, 18), SW @ T(0, 0, 0.028) @ rx(pi / 2)); bs.add(*cyl(0.018, 0.018, 0.22, 10), SW @ T(0, 0, 0.15) @ rx(pi / 2))
make('F312_SteerBoss', bs, 'black', STEER, recalc=True)
badge = Mesh(); badge.add(*cyl(0.022, 0.022, 0.004, 18), SW @ T(0, 0, 0.004) @ rx(pi / 2)); make('F312_HornPush', badge, 'mag', STEER, recalc=True)

# =================================================================== dash: black crackle panel under the cowl with chrome bezels for the live gauges
DM = T(0, 0.640, 0.24) @ rx(0.45)
DASH = empty('F312_Dash', DM, ROOT)
dp = Mesh(); dp.add(*box(0.46, 0.105, 0.02), DM); make('F312_DashPanel', dp, 'crackle', DASH, recalc=True, mods=[('BEVEL', dict(width=0.006, segments=2))])
bz = Mesh()
for gx, gy, gr in ((0, 0.008, 0.042), (0.1, 0.004, 0.027), (-0.1, 0.004, 0.027), (0.172, 0.0, 0.021), (-0.172, 0.0, 0.021)):
    bz.add(*torus(gr + 0.003, 0.0035, 20, 4), DM @ T(gx, gy, -0.012))
make('F312_DashBezels', bz, 'chrome', DASH)

# =================================================================== wheels: gold magnesium rims, dark five-spoke star, plain centre nut
def wheel(c):
    front, s = c[0] == 'F', (1 if c[1] == 'L' else -1)
    R = RF if front else RR; W = 0.20 if front else 0.32; hw = W / 2; rim = 0.19
    hub = T(s * (TF if front else TR), R, ZF if front else ZR)
    node = empty('F312_Wheel_' + c, hub, ROOT)
    prof = [(rim, -hw * 0.98), (rim + 0.03, -hw * 1.02), (R - 0.05, -hw * 1.04), (R - 0.022, -hw * 0.98), (R - 0.006, -hw * 0.82), (R, -hw * 0.5),
            (R, hw * 0.5), (R - 0.006, hw * 0.82), (R - 0.022, hw * 0.98), (R - 0.05, hw * 1.04), (rim + 0.03, hw * 1.02), (rim, hw * 0.98)]
    ty = Mesh(); V, F, U = lathe(prof, 48, uv=True)
    U = [[(1 - u, v) if s > 0 else (1 - u, 1 - v) for u, v in f] for f in U]   # sidewall lettering reads from outside on both sides
    ty.add(V, F, hub @ rz(-pi / 2), U)
    make(f'F312_Tyre_{c}', ty, 'tyreF' if front else 'tyreR', node)
    mg = Mesh()
    mg.add(*cyl(rim, rim, W * 0.94, 32, caps=False), hub @ rz(pi / 2))                                   # deep gold barrel
    lipV, lipF, _ = lathe([(rim - 0.004, -0.004), (rim + 0.012, 0.0), (rim + 0.012, 0.008), (rim - 0.004, 0.01)], 32)
    mg.add(lipV, lipF, hub @ T(s * hw * 0.97, 0, 0) @ rz(-s * pi / 2))                                     # outer flange
    make(f'F312_Rim_{c}', mg, 'mag', node, recalc=True)
    fx = s * hw * 0.25                                                                                       # star set deep in the dish
    st = Mesh()
    st.add(*cyl(0.188, 0.188, 0.01, 32), hub @ T(fx - s * 0.006, 0, 0) @ rz(pi / 2))                       # web
    for k in range(5):
        a = k / 5 * 2 * pi
        sv = [(0, 0.045, -0.05), (0, 0.186, -0.026), (0, 0.186, 0.026), (0, 0.045, 0.05)]
        V = [(dx, y, z) for dx in (0.0, s * 0.032) for (_, y, z) in sv]
        F = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        st.add(V, F, hub @ T(fx, 0, 0) @ rx(a))
    st.add(*cyl(0.058, 0.066, 0.07, 20), hub @ T(fx + s * 0.03, 0, 0) @ rz(pi / 2))                       # hub boss
    make(f'F312_Star_{c}', st, 'magdark', node, recalc=True)
    nut = Mesh(); nut.add(*cyl(0.036, 0.036, 0.05, 6), hub @ T(fx + s * 0.075, 0, 0) @ rz(pi / 2))
    nut.add(*cyl(0.022, 0.026, 0.03, 12), hub @ T(fx + s * 0.11, 0, 0) @ rz(pi / 2))
    make(f'F312_Nut_{c}', nut, 'alu', node, recalc=True, mods=[('BEVEL', dict(width=0.003, segments=1))])
    dk = Mesh(); dk.add(*cyl(0.13, 0.13, 0.012, 28), hub @ T(-s * hw * 0.45, 0, 0) @ rz(pi / 2))
    make(f'F312_Disc_{c}', dk, 'steel', node, recalc=True)
    up = empty('F312_Upright_' + c, hub, ROOT)
    ca = Mesh(); ca.add(*box(0.05, 0.09, 0.075), hub @ T(-s * hw * 0.45, 0.105, -0.06) @ rx(0.6))
    make(f'F312_Caliper_{c}', ca, 'black', up, recalc=True, mods=[('BEVEL', dict(width=0.008, segments=2))])
    ut = Mesh(); ut.add(*box(0.06, 0.28, 0.08), hub @ T(-s * (hw * 0.5 + 0.05), 0.02, 0))
    make(f'F312_UprightBody_{c}', ut, 'block', up, recalc=True, mods=[('BEVEL', dict(width=0.012, segments=2))])
for c in ('FL', 'FR', 'RL', 'RR'): wheel(c)

# =================================================================== finish
# nose-top outlets: teardrops projected onto the evaluated tub
from mathutils.bvhtree import BVHTree
dg = bpy.context.evaluated_depsgraph_get()
tub_eval = TUB.evaluated_get(dg)
bvh = BVHTree.FromObject(tub_eval, dg)
vm = Mesh()
for cx, cz, ang in VENTS:
    n = 20; ring = []
    for i in range(n):
        t = 2 * pi * i / n
        lx, lz = 0.032 * sin(t) * (1 - 0.45 * max(0.0, -cos(t))), 0.09 * cos(t)   # pointed toward the back
        ring.append((cx + lx * cos(ang) + lz * sin(ang), cz - lx * sin(ang) + lz * cos(ang)))
    pts = []
    for x, z in [(cx, cz)] + ring:
        hit = bvh.ray_cast(B((x, 1.5, z)), B((0, -1, 0)))
        loc, nrm = hit[0], hit[1]
        g = MI3.inverted() @ (loc + nrm * 0.0018); pts.append(tuple(g))
    a, b, c = (Vector(pts[k]) for k in (0, 1, 2))
    up = (b - a).cross(c - a).y > 0                                  # faces must point up out of the bodywork
    vm.add(pts, [(0, 1 + i, 1 + (i + 1) % n) if up else (0, 1 + (i + 1) % n, 1 + i) for i in range(n)])
make('F312_NoseVents', vm, 'black', ROOT, recalc=False)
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
print('TRIS', tris); print(sorted(PER, reverse=True)[:16])
