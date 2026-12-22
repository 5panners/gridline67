# Esferair 312/67, high-detail model with baked textures (< 30k triangles). Run with the bpy module or Blender 4.2+:
#   python esf_model.py -- <texture-dir> <out.glb> [out.blend]
# Coordinates in this file are glTF: x car's left, y up, z forward, ground y = 0, front axle z = +1.2.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import esf_body as BODY

args = sys.argv[sys.argv.index('--') + 1:]
TEX, OUT = args[0], args[1]
BLEND = args[2] if len(args) > 2 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
COLL = bpy.context.scene.collection
pi, sin, cos = math.pi, math.sin, math.cos
V3 = Vector

MI3 = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
def B(v): return MI3 @ V3(v)
def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def S(x, y=None, z=None): return Matrix.Diagonal((x, x if y is None else y, x if z is None else z, 1))
def rx(a): return Matrix.Rotation(a, 4, 'X')
def ry(a): return Matrix.Rotation(a, 4, 'Y')
def rz(a): return Matrix.Rotation(a, 4, 'Z')

# ------------------------------------------------------------------ materials
def srgb(c): return tuple(((v / 255) / 12.92 if v / 255 <= 0.04045 else (((v / 255) + 0.055) / 1.055) ** 2.4) for v in c)

#        colour (sRGB)    metal rough  extras
MATS = {
    'paint':     ((255, 255, 255), 0.0, 0.24, dict(tex='body_col.jpg', normal='body_n.png', coat=0.6)),
    'paintplain':((163, 8, 14), 0.0, 0.24, dict(coat=0.6)),
    'interior':  ((78, 80, 84), 0.7, 0.46, dict(normal='grain_n.png')),
    'black':     ((20, 20, 21), 0.1, 0.45, {}),
    'rubber':    ((14, 14, 14), 0.0, 0.85, {}),
    'crackle':   ((24, 24, 25), 0.15, 0.7, dict(normal='grain_n.png')),
    'leather':   ((40, 30, 24), 0.0, 0.5, dict(normal='grain_n.png')),
    'chrome':    ((226, 228, 230), 1.0, 0.09, {}),
    'alu':       ((186, 188, 190), 1.0, 0.34, {}),
    'cast':      ((140, 140, 136), 0.85, 0.55, dict(normal='grain_n.png')),
    'steel':     ((92, 94, 98), 0.9, 0.42, {}),
    'exhaust':   ((188, 184, 174), 0.45, 0.52, {}),
    'mag':       ((188, 136, 52), 0.85, 0.36, {}),
    'tyreF':     ((255, 255, 255), 0.0, 0.82, dict(tex='tyre_col.jpg', normal='tyre_n.png')),
    'tyreR':     ((255, 255, 255), 0.0, 0.82, dict(tex='tyre_col.jpg', normal='tyre_n.png')),
    'gauges':    ((255, 255, 255), 0.0, 0.3, dict(tex='gauges.png', glow=0.25)),
    'gate':      ((255, 255, 255), 0.9, 0.3, dict(tex='gate.jpg')),
    'gauze':     ((255, 255, 255), 0.9, 0.35, dict(tex='gauze.png', mask=True)),
    'glass':     ((190, 214, 214), 0.0, 0.04, dict(alpha=0.16)),
    'mirror':    ((235, 240, 244), 1.0, 0.02, {}),
    'red':       ((176, 14, 18), 0.2, 0.35, {}),
    'yellow':    ((236, 190, 30), 0.1, 0.35, {}),
    'helmet':    ((232, 230, 222), 0.0, 0.18, dict(coat=0.7)),
    'cloth':     ((224, 222, 214), 0.0, 0.88, {}),
    'overalls':  ((42, 70, 140), 0.0, 0.85, dict(normal='grain_n.png')),
    'skin':      ((196, 140, 110), 0.0, 0.65, {}),
    'glove':     ((98, 58, 30), 0.0, 0.6, dict(normal='grain_n.png')),
    'lens':      ((20, 24, 28), 0.7, 0.06, {}),
}
IMAGES = {}
def image(name, data=False):
    if name not in IMAGES:
        im = bpy.data.images.load(os.path.join(TEX, name)); im.pack()
        if data: im.colorspace_settings.name = 'Non-Color'
        IMAGES[name] = im
    return IMAGES[name]

def M(key):
    m = bpy.data.materials.get(key)
    if m: return m
    col, met, rough, ex = MATS[key]
    m = bpy.data.materials.new(key); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*srgb(col), 1); p.inputs['Metallic'].default_value = met; p.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*srgb(col), 1); m.use_backface_culling = False
    if 'tex' in ex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(ex['tex'])
        nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
        if ex.get('glow'):
            nt.links.new(t.outputs['Color'], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = ex['glow']
        if ex.get('mask'):
            r = nt.nodes.new('ShaderNodeMath'); r.operation = 'GREATER_THAN'; r.inputs[1].default_value = 0.5
            nt.links.new(t.outputs['Alpha'], r.inputs[0]); nt.links.new(r.outputs[0], p.inputs['Alpha'])
    if 'normal' in ex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(ex['normal'], True)
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0 if key in ('paint', 'tyreF', 'tyreR') else 0.5
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    if 'coat' in ex:
        p.inputs['Coat Weight'].default_value = ex['coat']; p.inputs['Coat Roughness'].default_value = 0.08
    if 'alpha' in ex:
        p.inputs['Alpha'].default_value = ex['alpha']; m.blend_method = 'BLEND'
    return m

# ------------------------------------------------------------------ mesh building
class Mesh:
    def __init__(self): self.v, self.f, self.uv = [], [], []
    def add(self, verts, faces, mat=None, uvs=None):
        o = len(self.v)
        for p in verts: self.v.append((mat @ V3(p).to_4d()).to_3d() if mat else V3(p))
        for i, fc in enumerate(faces):
            self.f.append(tuple(o + k for k in fc)); self.uv.append(uvs[i] if uvs else None)
        return self

def box_uv(verts, face, scale):
    """planar projection along the face's main axis (for tiling normal maps)"""
    p = [V3(verts[i]) for i in face]
    n = (p[1] - p[0]).cross(p[2] - p[0]); a = max(range(3), key=lambda k: abs(n[k]))
    i, j = [k for k in range(3) if k != a]
    return [(q[i] * scale, q[j] * scale) for q in p]

def make(name, mesh, key, parent=None, flip_check=True, bevel=0.0, bseg=1):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(p) for p in mesh.v], [], mesh.f)
    tiled = 'normal' in MATS[key][3] and key not in ('paint', 'tyreF', 'tyreR')
    if any(u is not None for u in mesh.uv) or tiled:
        layer = me.uv_layers.new(name='UVMap')
        for fi, poly in enumerate(me.polygons):
            uvs = mesh.uv[fi] or (box_uv(mesh.v, mesh.f[fi], 9.0) if tiled else None)
            for k, li in enumerate(poly.loop_indices):
                layer.data[li].uv = (uvs[k][0], 1 - uvs[k][1]) if uvs else (0, 0)
    me.materials.append(M(key))
    if flip_check:
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    if parent: set_parent(ob, parent)
    if bevel:
        m = ob.modifiers.new('Bevel', 'BEVEL'); m.width = bevel; m.segments = bseg; m.limit_method = 'ANGLE'
    return ob

def empty(name, mat_g=None, parent=None):
    ob = bpy.data.objects.new(name, None); COLL.objects.link(ob); ob.empty_display_size = 0.05
    if mat_g is not None: ob.matrix_world = MI3.to_4x4() @ mat_g @ MI3.to_4x4().inverted()
    if parent: set_parent(ob, parent)
    return ob

def set_parent(ob, parent):
    bpy.context.view_layer.update()
    w = ob.matrix_world.copy(); ob.parent = parent; ob.matrix_parent_inverse = parent.matrix_world.inverted(); ob.matrix_world = w

# ------------------------------------------------------------------ primitives
def lathe(prof, seg, a0=0.0, a1=2 * pi, uv=False, vs=None):
    """profile [(r, y)] swept about +y"""
    n = len(prof); closed = abs(a1 - a0 - 2 * pi) < 1e-6; cols = seg if closed else seg + 1
    V = [(r * sin(a0 + (a1 - a0) * i / seg), y, r * cos(a0 + (a1 - a0) * i / seg)) for i in range(cols) for (r, y) in prof]
    F, U = [], []
    vs = vs or [j / (n - 1) for j in range(n)]
    for i in range(seg):
        i1 = (i + 1) % cols
        for j in range(n - 1):
            F.append((i * n + j, i1 * n + j, i1 * n + j + 1, i * n + j + 1))
            U.append([(i / seg, vs[j]), ((i + 1) / seg, vs[j]), ((i + 1) / seg, vs[j + 1]), (i / seg, vs[j + 1])])
    return V, F, (U if uv else None)

def cyl(rt, rb, h, seg=12, caps=True):
    V, F, _ = lathe([(rb, -h / 2), (rt, h / 2)], seg)
    if caps:
        F.append(tuple(i * 2 for i in range(seg))[::-1]); F.append(tuple(i * 2 + 1 for i in range(seg)))
    return V, F

def box(w, h, d):
    x, y, z = w / 2, h / 2, d / 2
    V = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 4, 7, 3)]
    return V, F

def ellipsoid(sx, sy, sz, seg=14, rings=9, phi=pi):
    prof = [(max(1e-5, sin(phi * k / rings)), -cos(phi * k / rings)) for k in range(rings + 1)]
    V, F, _ = lathe(prof, seg)
    return [(x * sx, y * sy, z * sz) for x, y, z in V], F

def spline(pts, n):
    """n+1 points along a Catmull-Rom curve through pts"""
    P = [V3(p) for p in pts]
    if len(P) == 2: return [P[0].lerp(P[1], i / n) for i in range(n + 1)]
    out = []
    for i in range(n + 1):
        t = i / n * (len(P) - 1); k = min(len(P) - 2, int(t)); f = t - k
        p0, p1, p2, p3 = P[max(0, k - 1)], P[k], P[k + 1], P[min(len(P) - 1, k + 2)]
        out.append(0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3))
    return out

def tube(m, pts, r, sides=6, n=None, caps=True, r_end=None, closed=False, smooth_path=True):
    """swept tube; r may taper to r_end"""
    P = spline(pts, n or (len(pts) - 1)) if smooth_path else [V3(p) for p in pts]
    N = len(P)
    tang = [(P[min(N - 1, i + 1)] - P[max(0, i - 1)]).normalized() for i in range(N)]
    if closed: tang[0] = tang[-1] = (P[1] - P[-2]).normalized()
    ref = V3((0, 1, 0)) if abs(tang[0].y) < 0.9 else V3((1, 0, 0))
    u = tang[0].cross(ref).normalized()
    V, F = [], []
    cnt = N - 1 if closed else N
    for i in range(cnt):
        u = (u - tang[i] * u.dot(tang[i])).normalized(); v = tang[i].cross(u)
        rr = r if r_end is None else r + (r_end - r) * i / (N - 1)
        for k in range(sides):
            a = 2 * pi * k / sides
            V.append(tuple(P[i] + u * (cos(a) * rr) + v * (sin(a) * rr)))
    for i in range(N - 1):
        i1 = (i + 1) % cnt
        for k in range(sides):
            k1 = (k + 1) % sides
            F.append((i * sides + k, i * sides + k1, i1 * sides + k1, i1 * sides + k))
    if caps and not closed:
        F.append(tuple(range(sides))[::-1]); F.append(tuple((N - 1) * sides + k for k in range(sides)))
    m.add(V, F)
    return m

def studs(m, pts, r=0.006, h=0.0035):
    """4-sided rivet / bolt heads: (position, outward normal)"""
    for p, n in pts:
        p, n = V3(p), V3(n).normalized()
        u = n.cross(V3((0, 1, 0)) if abs(n.y) < 0.9 else V3((1, 0, 0))).normalized(); v = n.cross(u)
        V = [tuple(p + u * r), tuple(p + v * r), tuple(p - u * r), tuple(p - v * r), tuple(p + n * h)]
        m.add(V, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)])

def quad_uv(m, corners, uv_rect):
    u0, v0, u1, v1 = uv_rect                     # image pixels as fractions, v down
    m.add(corners, [(0, 1, 2, 3)], uvs=[[(u0, v1), (u1, v1), (u1, v0), (u0, v0)]])

ROOT = empty('F312_Root')
ZF, ZR, RF, RR = 1.2, -1.2, 0.287, 0.318
TF, TR = 0.73, 0.74

# =================================================================== monocoque
NR = 40
stations = [1.900, 1.892, 1.880, 1.855, 1.820, 1.765, 1.700, 1.60, 1.50, 1.385, 1.27, 1.135, 1.00, 0.85, 0.70, 0.575, 0.47, 0.41, 0.355, 0.30, 0.24,
            0.15, 0.05, -0.10, -0.22, -0.34, -0.358, -0.372, -0.386, -0.40, -0.47, -0.55, -0.70, -0.85, -0.93, -0.96, -0.985, -1.0]
rings = [BODY.ring(z, NR) for z in stations]
V = [(x, y, stations[k]) for k, r in enumerate(rings) for (x, y) in r[:NR]]
F, U = [], []
L = BODY.Z0 - BODY.Z1
for k in range(len(stations) - 1):
    u0, u1 = (BODY.Z0 - stations[k]) / L, (BODY.Z0 - stations[k + 1]) / L
    for j in range(NR):
        j1 = (j + 1) % NR
        F.append((k * NR + j, (k + 1) * NR + j, (k + 1) * NR + j1, k * NR + j1))
        U.append([(u0, j / NR), (u1, j / NR), (u1, (j + 1) / NR), (u0, (j + 1) / NR)])
for k, dz in ((0, 0.0), (len(stations) - 1, 0.0)):            # end caps
    c = len(V); w, floor, waist, top = BODY.section(stations[k])[:4]
    V.append((0, waist, stations[k] + dz))
    for j in range(NR):
        a, b = k * NR + j, k * NR + (j + 1) % NR
        F.append((c, a, b) if k == 0 else (c, b, a)); U.append([(0.001, 0.5)] * 3)
tubm = Mesh(); tubm.add(V, F, uvs=U)
TUB = make('F312_Tub', tubm, 'paint', ROOT)

def cutter(name, ring, y0, y1, key):
    n = len(ring)
    V = [(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring]
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    m = Mesh(); m.add(V, F)
    o = make('Cut_' + name, m, key, ROOT)
    return o

def cut(target, c):
    mod = target.modifiers.new(c.name, 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = c; mod.solver = 'EXACT'
    try: mod.material_mode = 'TRANSFER'
    except Exception: pass

def supere(n, hx, hz, e, cz=0.0, taper=0.0, cx=0.0):
    out = []
    for i in range(n):
        t = 2 * pi * i / n; c, s = cos(t), sin(t); k = 2 / e
        z = hz * math.copysign(abs(c) ** k, c); x = hx * math.copysign(abs(s) ** k, s) * (1 - taper * max(0.0, z / hz))
        out.append((cx + x, cz + z))
    return out

CKZ0, CKZ1, CKW = -0.345, 0.285, 0.272
CKC, CKH = (CKZ0 + CKZ1) / 2, (CKZ1 - CKZ0) / 2
ck_ring = lambda n, g=0.0: supere(n, CKW + g, CKH + g, 3.0, CKC, 0.20)
CK = cutter('Cockpit', ck_ring(36), 0.19, 1.2, 'interior'); cut(TUB, CK)
EB = cutter('EngineBay', supere(20, 0.232, 0.315, 7, -0.70), 0.27, 1.2, 'crackle'); cut(TUB, EB)
# nose mouth: wide flattened oval
mouth = []
for i in range(32):
    t = 2 * pi * i / 32; c, s = cos(t), sin(t)
    mouth.append((0.175 * math.copysign(abs(c) ** 0.75, c), 0.290 + 0.050 * math.copysign(abs(s) ** 0.85, s)))
n = len(mouth)
mm = Mesh(); mm.add([(x, y, 1.74) for x, y in mouth] + [(x, y, 2.0) for x, y in mouth],
                    [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))])
NI = make('Cut_Intake', mm, 'crackle', ROOT); cut(TUB, NI)
m = Mesh(); tube(m, [(x * 1.03, 0.29 + (y - 0.29) * 1.07, 1.896) for x, y in mouth + mouth[:1]], 0.0085, 6, closed=True, smooth_path=False)
make('F312_NoseLip', m, 'paintplain', ROOT)
m = Mesh(); m.add(*box(0.34, 0.11, 0.008), T(0, 0.29, 1.765)); make('F312_Radiator', m, 'crackle', ROOT)
m = Mesh()
for k in range(1, 7): m.add(*box(0.34, 0.0035, 0.004), T(0, 0.237 + k * 0.015, 1.772))
make('F312_RadFins', m, 'steel', ROOT)

# padded leather roll round the opening, with its retaining studs
edge = [(x, BODY.top_y(x, z) + 0.004, z) for x, z in ck_ring(40)]
m = Mesh(); tube(m, edge + edge[:1], 0.0125, 6, closed=True, smooth_path=False); make('F312_CockpitRoll', m, 'leather', ROOT)
m = Mesh()
studs(m, [((x, BODY.top_y(x, z) - 0.004, z), (0, 1, 0)) for x, z in ck_ring(28, 0.028)], 0.0048, 0.0075)
make('F312_RollStuds', m, 'chrome', ROOT)

# wrap-round screen on the cowl, sweeping back down the cockpit sides
def screen_pt(t, up):
    a = (t - 0.5) * 2                              # -1 .. 1, right to left
    x = a * 0.268
    z = 0.400 - 0.185 * abs(a) ** 2.2
    y = BODY.top_y(x, z) - 0.004
    h = 0.094 * (1 - abs(a) ** 3.2) + 0.006
    return (x * (1 - 0.10 * up), y + h * up, z - 0.052 * up)
NS = 18
m = Mesh(); V = [screen_pt(i / NS, up) for up in (0, 0.55, 1.0) for i in range(NS + 1)]
m.add(V, [(r * (NS + 1) + i, r * (NS + 1) + i + 1, (r + 1) * (NS + 1) + i + 1, (r + 1) * (NS + 1) + i) for r in range(2) for i in range(NS)])
make('F312_Screen', m, 'glass', ROOT, flip_check=False)
m = Mesh(); tube(m, [screen_pt(i / NS, 1.0) for i in range(NS + 1)], 0.0032, 5, smooth_path=False)
tube(m, [screen_pt(i / NS, 0.0) for i in range(NS + 1)], 0.0042, 5, smooth_path=False)
make('F312_ScreenFrame', m, 'alu', ROOT)

# filler caps: the big quick-release cap on the nose and the oil cap beside the cockpit
m = Mesh(); a = Mesh()
def cap(x, z, r):
    y = BODY.top_y(x, z)
    a.add(*cyl(r * 1.25, r * 1.35, 0.008, 18), T(x, y + 0.001, z) @ rx(-0.12))
    m.add(*cyl(r, r, 0.016, 18), T(x, y + 0.012, z) @ rx(-0.12))
    m.add(*box(r * 2.5, 0.007, 0.009), T(x, y + 0.023, z) @ rx(-0.12) @ ry(0.6))
cap(0.0, 0.93, 0.030); cap(-0.205, -0.40, 0.024)
make('F312_Filler', m, 'chrome', ROOT); make('F312_FillerBase', a, 'alu', ROOT)

# mirrors: polished bullet housings in the painted cowl fairings, glass facing back
m = Mesh(); g = Mesh(); st = Mesh()
for s in (1, -1):
    x, z = s * 0.287, 0.335; base = BODY.top_y(x, z); c = V3((x, base + 0.066, z))
    prof = [(1e-4, 0.060), (0.018, 0.052), (0.033, 0.034), (0.043, 0.008), (0.045, -0.010), (0.041, -0.014)]
    V, F, _ = lathe(prof, 18)
    hm = T(*c) @ rx(pi / 2) @ S(1.16, 1, 0.80)          # local +y -> forward
    m.add(V, F, hm)
    V, F = cyl(0.041, 0.041, 0.002, 18); g.add(V, F, T(*c) @ T(0, 0, -0.012) @ rx(pi / 2) @ S(1.16, 1, 0.80))
    tube(st, [(x, base - 0.008, z + 0.028), (x, c.y - 0.03, z + 0.012)], 0.0065, 6)
    empty(f'F312_Mirror_{"L" if s > 0 else "R"}', T(c.x, c.y, c.z - 0.014), ROOT)
make('F312_MirrorHeads', m, 'chrome', ROOT); make('F312_MirrorGlass', g, 'mirror', ROOT); make('F312_MirrorStems', st, 'chrome', ROOT)

# =================================================================== cockpit interior
# seat: a lofted bucket with ribbed leather centre and side bolsters
def seat_row(y, z, half, wrap):
    out = []
    for i in range(15):
        a = (i - 7) / 7
        rib = 0.006 * abs(sin(a * pi * 4.2)) if abs(a) < 0.72 else 0.0
        out.append((a * half, y + wrap * abs(a) ** 4, z + wrap * 0.7 * abs(a) ** 4 + rib))
    return out
rows = [seat_row(0.245, 0.02, 0.19, 0.05), seat_row(0.228, -0.09, 0.20, 0.08), seat_row(0.238, -0.19, 0.21, 0.09), seat_row(0.30, -0.26, 0.215, 0.085),
        seat_row(0.40, -0.295, 0.22, 0.075), seat_row(0.50, -0.320, 0.235, 0.07), seat_row(0.565, -0.325, 0.205, 0.05), seat_row(0.598, -0.322, 0.15, 0.02)]
m = Mesh(); V = [p for r in rows for p in r]
m.add(V, [(r * 15 + i, r * 15 + i + 1, (r + 1) * 15 + i + 1, (r + 1) * 15 + i) for r in range(len(rows) - 1) for i in range(14)])
make('F312_Seat', m, 'leather', ROOT, flip_check=False)
m = Mesh()
tube(m, [r[0] for r in rows], 0.016, 6, 14); tube(m, [r[-1] for r in rows], 0.016, 6, 14); tube(m, rows[-1], 0.014, 6, 14)
make('F312_SeatPiping', m, 'leather', ROOT)
# tub floor, inner frame tubes, side panel rivets, front bulkhead
m = Mesh(); m.add(*box(0.44, 0.006, 0.62), T(0, 0.196, 0.02)); make('F312_Floor', m, 'steel', ROOT)
m = Mesh()
for s in (1, -1):
    tube(m, [(s * 0.243, 0.46, -0.30), (s * 0.247, 0.45, 0.05), (s * 0.215, 0.43, 0.25)], 0.012, 5, 4)
    tube(m, [(s * 0.243, 0.23, -0.20), (s * 0.247, 0.23, 0.05), (s * 0.215, 0.23, 0.25)], 0.012, 5, 3)
    tube(m, [(s * 0.243, 0.23, -0.20), (s * 0.243, 0.46, 0.02)], 0.010, 5)
    tube(m, [(s * 0.243, 0.46, 0.02), (s * 0.228, 0.23, 0.20)], 0.010, 5)
tube(m, [(-0.23, 0.20, 0.265), (-0.23, 0.53, 0.262), (0, 0.585, 0.262), (0.23, 0.53, 0.262), (0.23, 0.20, 0.265)], 0.014, 5, 10)
make('F312_CockpitFrame', m, 'steel', ROOT)
m = Mesh()
studs(m, [((s * 0.268, y, -0.29 + 0.052 * k), (-s, 0, 0)) for s in (1, -1) for y in (0.53, 0.29) for k in range(8)], 0.0055, 0.004)
make('F312_PanelRivets', m, 'alu', ROOT)
m = Mesh(); m.add(*box(0.012, 0.075, 0.17), T(-0.255, 0.36, -0.10)); make('F312_SideBox', m, 'crackle', ROOT, bevel=0.004)

# pedals (drilled faces) and footwell
m = Mesh(); a = Mesh()
for x, w in ((0.095, 0.050), (0.012, 0.058), (-0.072, 0.040)):
    hh = 0.11 if x < 0 else 0.075
    m.add(*box(w, hh, 0.008), T(x, 0.305, 0.245) @ rx(-0.35))
    tube(a, [(x, 0.20, 0.27), (x, 0.30, 0.252)], 0.006, 6)
    studs(a, [((x + dx * w * 0.26, 0.305 + dy * hh * 0.28, 0.2405 + dy * hh * 0.28 * -0.36), (0, 0, -1)) for dx in (-1, 1) for dy in (-1, 0, 1)], 0.0055, 0.002)
make('F312_Pedals', m, 'alu', ROOT, bevel=0.003); make('F312_PedalStems', a, 'steel', ROOT)

# instrument panel: black crackle binnacle following the cowl, five dials, switches, ignition
DM = T(0, 0.604, 0.215) @ rx(0.30)                     # local -z faces the driver
DASH = empty('F312_Dash', DM, ROOT)
outline = [(-0.222, -0.050), (-0.10, -0.066), (0.10, -0.066), (0.222, -0.050), (0.226, 0.000), (0.175, 0.040), (0.070, 0.064), (-0.070, 0.064), (-0.175, 0.040), (-0.226, 0.000)]
n = len(outline)
m = Mesh(); m.add([(x, y, -0.008) for x, y in outline] + [(x, y, 0.012) for x, y in outline],
                  [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], DM)
make('F312_DashPanel', m, 'crackle', DASH, bevel=0.004)
faces = Mesh(); bez = Mesh()
def dial(gx, gy, r, rect):
    u0, v0, u1, v1 = rect; cu, cv, du, dv = (u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2, (v1 - v0) / 2
    k = 16; V = [(gx - r * sin(2 * pi * i / k), gy + r * cos(2 * pi * i / k), -0.0095) for i in range(k)]
    uv = [(cu + du * sin(2 * pi * i / k), cv - dv * cos(2 * pi * i / k)) for i in range(k)]   # seen from behind: x mirrors
    faces.add(V, [tuple(range(k))], DM, [uv])
    tube(bez, [tuple((DM @ V3((gx + (r + 0.0028) * sin(2 * pi * i / k), gy + (r + 0.0028) * cos(2 * pi * i / k), -0.011)).to_4d()).to_3d()) for i in range(k + 1)], 0.0034, 3, closed=True, smooth_path=False)
dial(0.0, 0.002, 0.052, (0, 0, 0.5, 1))
dial(0.100, 0.002, 0.030, (0.5, 0, 0.75, 0.5)); dial(-0.100, 0.002, 0.030, (0.75, 0, 1.0, 0.5))
dial(0.169, -0.012, 0.025, (0.5, 0.5, 0.75, 1)); dial(-0.169, -0.012, 0.025, (0.75, 0.5, 1.0, 1))
make('F312_DashGauges', faces, 'gauges', DASH, flip_check=False)
make('F312_DashBezels', bez, 'chrome', DASH)
m = Mesh(); r = Mesh()
for x in (-0.135, -0.062, 0.062, 0.135):
    m.add(*cyl(0.0075, 0.0085, 0.008, 8), DM @ T(x, -0.046, -0.012) @ rx(pi / 2))
    tube(m, [tuple((DM @ V3(p).to_4d()).to_3d()) for p in ((x, -0.046, -0.014), (x, -0.038, -0.032))], 0.0028, 5)
r.add(*cyl(0.011, 0.012, 0.012, 12), DM @ T(0.195, 0.018, -0.014) @ rx(pi / 2))
make('F312_Switches', m, 'chrome', DASH); make('F312_Ignition', r, 'red', DASH)

# gear lever in its exposed chrome gate on the driver's right
GM = T(-0.208, 0.405, 0.005) @ rz(-0.16)
m = Mesh(); quad_uv(m, [(0.038, 0.004, -0.05), (-0.038, 0.004, -0.05), (-0.038, 0.004, 0.05), (0.038, 0.004, 0.05)], (0, 0, 1, 1))
m.v = [(GM @ p.to_4d()).to_3d() for p in m.v]
make('F312_GearGate', m, 'gate', ROOT, flip_check=False)
m = Mesh(); m.add(*box(0.082, 0.008, 0.106), GM @ T(0, -0.002, 0)); make('F312_GateBase', m, 'alu', ROOT, bevel=0.002)
m = Mesh(); k = Mesh()
a, b = (GM @ V3((0.0, 0.0, 0.012)).to_4d()).to_3d(), (GM @ V3((0.012, 0.118, -0.012)).to_4d()).to_3d()
tube(m, [a, b], 0.0052, 8)
k.add(*ellipsoid(0.021, 0.023, 0.021, 14, 8), T(*(b + V3((0, 0.012, 0)))))
tube(m, [(-0.215, 0.20, 0.0), (-0.212, 0.39, 0.0)], 0.009, 6)
make('F312_GearLever', m, 'chrome', ROOT); make('F312_GearKnob', k, 'black', ROOT)
# fire extinguisher by the driver's left calf
m = Mesh(); m.add(*cyl(0.034, 0.034, 0.17, 14), T(0.20, 0.245, 0.10) @ rx(pi / 2)); make('F312_Extinguisher', m, 'red', ROOT, bevel=0.012)
m = Mesh(); m.add(*cyl(0.012, 0.012, 0.035, 8), T(0.20, 0.245, 0.0) @ rx(pi / 2)); tube(m, [(0.20, 0.25, -0.012), (0.20, 0.285, 0.01)], 0.004, 5); make('F312_ExtValve', m, 'alu', ROOT)

# steering wheel: drilled three-spoke alloy, thick leather rim (turns about its local z)
SW = T(0, 0.548, 0.085) @ rx(0.34)
STEER = empty('F312_Steer', SW, ROOT)
def sw_pt(p): return tuple((SW @ V3(p).to_4d()).to_3d())
m = Mesh(); R = 0.147
tube(m, [sw_pt((R * sin(2 * pi * i / 38), R * cos(2 * pi * i / 38), 0)) for i in range(39)], 0.0145, 8, closed=True, smooth_path=False)
make('F312_SteerRim', m, 'leather', STEER)
m = Mesh(); h = Mesh()
for ang in (pi / 2, -pi / 2, pi):            # left, right, bottom
    a = SW @ rz(-ang)
    V = [(-0.022, 0.028, 0.026), (0.022, 0.028, 0.026), (0.011, R - 0.008, 0.002), (-0.011, R - 0.008, 0.002)]
    V += [(x, y, z + 0.005) for x, y, z in V]
    m.add(V, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], a)
    for d, rr in ((0.062, 0.0095), (0.090, 0.0078), (0.115, 0.006)):   # drillings
        z = 0.026 - (d - 0.028) / (R - 0.036) * 0.024 - 0.0012
        h.add(*cyl(rr, rr, 0.0012, 10), a @ T(0, d, z) @ rx(pi / 2 + 0.20))
make('F312_SteerSpokes', m, 'alu', STEER); make('F312_SteerHoles', h, 'black', STEER)
m = Mesh(); m.add(*cyl(0.038, 0.040, 0.02, 20), SW @ T(0, 0, 0.028) @ rx(pi / 2)); m.add(*cyl(0.017, 0.017, 0.16, 10), SW @ T(0, 0, 0.11) @ rx(pi / 2))
make('F312_SteerBoss', m, 'black', STEER)
m = Mesh(); m.add(*cyl(0.024, 0.026, 0.008, 20), SW @ T(0, 0, 0.013) @ rx(pi / 2)); make('F312_HornPush', m, 'yellow', STEER, bevel=0.002)
m = Mesh(); studs(m, [(sw_pt((0.031 * sin(i * pi / 3), 0.031 * cos(i * pi / 3), 0.018)), tuple((SW.to_3x3() @ V3((0, 0, -1))))) for i in range(6)], 0.0045, 0.0035); make('F312_WheelBolts', m, 'chrome', STEER)

# =================================================================== behind the driver: roll hoop, tanks
m = Mesh()
tube(m, [(0.135, 0.58, -0.40), (0.13, 0.76, -0.41), (0.075, 0.875, -0.42), (0, 0.895, -0.42), (-0.075, 0.875, -0.42), (-0.13, 0.76, -0.41), (-0.135, 0.58, -0.40)], 0.0145, 8, 22)
for s in (1, -1): tube(m, [(s * 0.105, 0.84, -0.43), (s * 0.19, 0.50, -0.86)], 0.010, 6)
make('F312_RollHoop', m, 'chrome', ROOT)
m = Mesh()
m.add(*cyl(0.042, 0.042, 0.19, 16), T(0.055, 0.60, -0.49)); m.add(*cyl(0.036, 0.036, 0.13, 14), T(-0.062, 0.575, -0.49))
make('F312_CatchTanks', m, 'alu', ROOT, bevel=0.012)

# =================================================================== Tran 242 V12: cam covers, injection trumpets under gauze, exhausts in the vee
E0, E1 = -0.43, -1.02; EC, EL = (E0 + E1) / 2, E0 - E1
cz = [E0 - 0.055 - k * (EL - 0.11) / 5 for k in range(6)]
m = Mesh(); m.add(*box(0.25, 0.19, EL), T(0, 0.335, EC)); m.add(*box(0.19, 0.09, EL - 0.06), T(0, 0.21, EC))
for s in (1, -1): m.add(*box(0.125, 0.085, EL - 0.02), T(s * 0.112, 0.455, EC) @ rz(-s * 0.50))
make('F312_Block', m, 'cast', ROOT, bevel=0.012)
cam = Mesh(); rib = Mesh(); bolts = []
for s in (1, -1):
    cm = T(s * 0.140, 0.522, EC) @ rz(-s * 0.50)
    cam.add(*box(0.105, 0.042, EL - 0.03), cm)
    for dx in (-0.028, 0.0, 0.028): rib.add(*box(0.008, 0.008, EL - 0.075), cm @ T(dx, 0.024, 0))
    for k in range(7):
        for dx in (-0.044, 0.044):
            p = (cm @ V3((dx, 0.021, EL / 2 - 0.035 - k * (EL - 0.07) / 6)).to_4d()).to_3d()
            bolts.append((tuple(p), tuple((cm.to_3x3() @ V3((0, 1, 0))))))
make('F312_CamCovers', cam, 'alu', ROOT, bevel=0.016); make('F312_CamRibs', rib, 'cast', ROOT)
m = Mesh(); studs(m, bolts, 0.0065, 0.006); make('F312_EngineBolts', m, 'steel', ROOT)
trm = Mesh(); inl = Mesh(); gz = Mesh(); gzf = Mesh(); lead = Mesh()
for s in (1, -1):
    for k, z in enumerate(cz):
        a = V3((s * 0.175, 0.485, z)); b = V3((s * 0.268, 0.548, z)); d = (b - a).normalized()
        tube(inl, [a, b - d * 0.02], 0.021, 8, caps=False)
        tube(trm, [b - d * 0.022, b - d * 0.004, b + d * 0.008], 0.022, 8, caps=False, r_end=0.031, smooth_path=False)
        tube(lead, [(s * 0.018, 0.548, E0 - 0.01), (s * 0.075, 0.578, z + 0.045), (s * 0.118, 0.562, z + 0.012), (s * 0.130, 0.540, z)], 0.0036, 3, 5)
    tube(inl, [(s * 0.19, 0.480, E0 - 0.02), (s * 0.19, 0.480, E1 + 0.02)], 0.012, 6)     # fuel rail
    # perforated intake screen: a half-round cage over each row of trumpets
    ax = V3((s * 0.283, 0.558, 0)); tilt = rz(-s * 0.99)
    ns, z0, z1 = 7, E0 - 0.005, E1 + 0.015
    rows = []
    for z in (z0, z1):
        rows.append([tuple((T(ax.x, ax.y, z) @ tilt @ V3((0.046 * sin(-1.75 + 3.5 * i / ns), 0.040 * cos(-1.75 + 3.5 * i / ns), 0)).to_4d()).to_3d()) for i in range(ns + 1)])
    V = rows[0] + rows[1]; n = ns + 1
    gz.add(V, [(i, i + 1, n + i + 1, n + i) for i in range(ns)],
           uvs=[[(0, i / ns * 1.7), (0, (i + 1) / ns * 1.7), (6, (i + 1) / ns * 1.7), (6, i / ns * 1.7)] for i in range(ns)])
    for r in rows: tube(gzf, r, 0.0042, 4, smooth_path=False)
    for i in (0, ns): tube(gzf, [rows[0][i], rows[1][i]], 0.0042, 4)
make('F312_Inlets', inl, 'cast', ROOT); make('F312_Trumpets', trm, 'chrome', ROOT); make('F312_Gauze', gz, 'gauze', ROOT, flip_check=False)
make('F312_GauzeFrame', gzf, 'alu', ROOT); make('F312_Leads', lead, 'black', ROOT)
m = Mesh(); m.add(*cyl(0.082, 0.082, 0.05, 18), T(0, 0.345, E0 + 0.008) @ rx(pi / 2))
m.add(*cyl(0.115, 0.105, 0.10, 18), T(0, 0.30, E1 - 0.05) @ rx(pi / 2))
for s in (1, -1): m.add(*cyl(0.030, 0.030, 0.07, 10), T(s * 0.052, 0.565, E0 - 0.015) @ rx(pi / 2))   # distributors
make('F312_Castings', m, 'alu', ROOT, bevel=0.006)

# exhausts: six primaries from each bank rise in the vee and merge into two long megaphone pipes a side
ex = Mesh(); soot = Mesh(); lip = Mesh()
TAILS = [(0.050, 0.655, -1.80), (0.128, 0.615, -1.70)]
for s in (1, -1):
    for k, z in enumerate(cz):
        g = k // 3; tx = s * (0.040 if g == 0 else 0.100); ty = 0.685 - 0.030 * g
        zc = max(-0.99, cz[g * 3 + 2] - 0.06)
        tube(ex, [(s * 0.072, 0.500, z), (s * 0.045, 0.600, z - 0.005), (tx * 0.9 + s * 0.008 * (k % 3), ty - 0.005, z - 0.055), (tx, ty, zc)], 0.0175, 6, 7, caps=False)
    for g, (tx, ty, tz) in enumerate(TAILS):
        x = s * tx; y0 = 0.685 - 0.030 * g; zc = max(-0.99, cz[g * 3 + 2] - 0.06)
        pts = [(s * (0.040 if g == 0 else 0.100), y0, zc + 0.03), (x, y0 - 0.005, -1.12), (x, ty, -1.42), (x, ty, tz + 0.14)]
        tube(ex, pts, 0.029, 9, 11, caps=False)
        tube(ex, [(x, ty, tz + 0.14), (x, ty, tz)], 0.029, 9, caps=False, r_end=0.037)
        tube(lip, [(x + 0.037 * cos(i * pi / 6), ty + 0.037 * sin(i * pi / 6), tz) for i in range(13)], 0.0035, 4, closed=True, smooth_path=False)
        soot.add(*cyl(0.031, 0.031, 0.002, 12), T(x, ty, tz + 0.035) @ rx(pi / 2))
make('F312_Exhausts', ex, 'exhaust', ROOT, flip_check=False); make('F312_TailLips', lip, 'exhaust', ROOT); make('F312_TailSoot', soot, 'rubber', ROOT)

# gearbox
pent = [(-0.115, 0.165), (0.115, 0.165), (0.130, 0.33), (0.045, 0.43), (-0.045, 0.43), (-0.130, 0.33)]
n = len(pent); z0g, z1g = -1.08, -1.52
m = Mesh(); m.add([(x, y, z0g) for x, y in pent] + [(x * 0.72, 0.27 + (y - 0.27) * 0.75, z1g) for x, y in pent],
                  [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))[::-1]])
m.add(*cyl(0.075, 0.075, 0.29, 18), T(0, 0.29, -1.2) @ rz(pi / 2))
for k in range(4): m.add(*box(0.20 - k * 0.012, 0.012, 0.012), T(0, 0.40 - k * 0.012, -1.27 - k * 0.055))
make('F312_Gearbox', m, 'cast', ROOT, bevel=0.012)
m = Mesh(); m.add(*cyl(0.062, 0.066, 0.06, 18), T(0, 0.27, -1.545) @ rx(pi / 2))
studs(m, [((0.05 * cos(i * pi / 4), 0.27 + 0.05 * sin(i * pi / 4), -1.576), (0, 0, -1)) for i in range(8)], 0.008, 0.008)
make('F312_GearboxCover', m, 'alu', ROOT, bevel=0.006)
m = Mesh(); m.add(*box(0.05, 0.035, 0.012), T(0, 0.22, -1.585)); make('F312_RainLight', m, 'red', ROOT, bevel=0.004)
m = Mesh(); tube(m, [(-0.30, 0.34, -1.04), (0.30, 0.34, -1.04)], 0.014, 8); tube(m, [(-0.19, 0.17, -1.44), (-0.11, 0.40, -1.40), (0.11, 0.40, -1.40), (0.19, 0.17, -1.44)], 0.012, 6, smooth_path=False)
make('F312_RearFrame', m, 'steel', ROOT)

# =================================================================== suspension
arm = Mesh(); link = Mesh(); damp = Mesh(); spr = Mesh(); duct = Mesh()
def ball(mh, p): mh.add(*ellipsoid(0.015, 0.015, 0.015, 6, 3), T(*p))
for s in (1, -1):
    hx = s * (TF - 0.13)
    # front: top rocker working an inboard spring, wide-based lower wishbone, track rod, brake hose
    tube(arm, [(hx, 0.415, ZF), (s * 0.245, 0.468, ZF + 0.015)], 0.011, 8, r_end=0.017)
    tube(arm, [(hx, 0.415, ZF), (s * 0.255, 0.45, ZF - 0.16)], 0.010, 6)
    tube(arm, [(hx, 0.165, ZF), (s * 0.235, 0.175, ZF + 0.24)], 0.011, 6)
    tube(arm, [(hx, 0.165, ZF), (s * 0.235, 0.175, ZF - 0.20)], 0.011, 6)
    tube(link, [(hx, 0.255, ZF + 0.075), (s * 0.225, 0.262, ZF + 0.12)], 0.008, 6)
    tube(damp, [(hx, 0.39, ZF - 0.03), (s * 0.29, 0.43, ZF - 0.09), (s * 0.27, 0.36, ZF - 0.12)], 0.0035, 4, 8)
    for p in ((hx, 0.415, ZF), (hx, 0.165, ZF), (hx, 0.255, ZF + 0.075)): ball(link, p)
    # rear: lower reversed wishbone, top link, twin radius arms, coil-over, driveshaft
    ox = s * (TR - 0.17)
    tube(arm, [(ox, 0.165, ZR), (s * 0.125, 0.165, ZR + 0.13)], 0.012, 6)
    tube(arm, [(ox, 0.165, ZR), (s * 0.120, 0.165, ZR - 0.19)], 0.012, 6)
    tube(arm, [(ox, 0.455, ZR), (s * 0.115, 0.43, ZR - 0.05)], 0.012, 6)
    tube(arm, [(ox, 0.21, ZR + 0.02), (s * 0.300, 0.22, -0.60)], 0.011, 6)
    tube(arm, [(ox, 0.43, ZR + 0.02), (s * 0.300, 0.42, -0.64)], 0.011, 6)
    for p in ((ox, 0.165, ZR), (ox, 0.455, ZR), (ox, 0.21, ZR + 0.02), (ox, 0.43, ZR + 0.02), (s * 0.3, 0.22, -0.6), (s * 0.3, 0.42, -0.64)): ball(link, p)
    tube(link, [(s * 0.12, 0.285, ZR - 0.015), (s * (TR - 0.17), RR, ZR)], 0.019, 8)
    for f in (0.12, 0.86): link.add(*ellipsoid(0.030, 0.030, 0.030, 7, 4), T(*V3((s * 0.12, 0.285, ZR - 0.015)).lerp(V3((ox, RR, ZR)), f)))
    c0, c1 = V3((s * (TR - 0.19), 0.20, ZR + 0.07)), V3((s * 0.175, 0.53, ZR + 0.09))
    tube(damp, [c0, c0.lerp(c1, 0.72)], 0.019, 10); tube(link, [c0.lerp(c1, 0.68), c1], 0.009, 6)
    d = (c1 - c0).normalized(); v1 = d.cross(V3((0, 0, 1))).normalized(); v2 = d.cross(v1); Ls = (c1 - c0).length
    pts = [c0 + d * ((0.14 + 0.72 * i / 42) * Ls) + v1 * (cos(i / 6 * 2 * pi) * 0.031) + v2 * (sin(i / 6 * 2 * pi) * 0.031) for i in range(43)]
    tube(spr, pts, 0.0058, 3, smooth_path=False)
    tube(duct, [(s * 0.345, 0.27, 0.99), (s * 0.40, 0.28, 1.08), (s * 0.55, 0.285, 1.16)], 0.036, 8, 6, caps=False)
tube(link, [(-0.40, 0.47, ZR - 0.09), (0.40, 0.47, ZR - 0.09)], 0.009, 6)
tube(link, [(-0.44, 0.19, ZF + 0.29), (-0.24, 0.20, ZF + 0.31), (0.24, 0.20, ZF + 0.31), (0.44, 0.19, ZF + 0.29)], 0.008, 6, smooth_path=False)
make('F312_Suspension', arm, 'chrome', ROOT); make('F312_Links', link, 'steel', ROOT); make('F312_Dampers', damp, 'black', ROOT)
make('F312_Springs', spr, 'steel', ROOT); make('F312_BrakeDucts', duct, 'black', ROOT, flip_check=False)

# =================================================================== wheels: gold magnesium five-spoke
def wheel(c):
    front, s = c[0] == 'F', (1 if c[1] == 'L' else -1)
    R = RF if front else RR; W = 0.215 if front else 0.315; hw = W / 2; rim = 0.192
    hub = T(s * (TF if front else TR), R, ZF if front else ZR)
    node = empty('F312_Wheel_' + c, hub, ROOT)
    ax = lambda x: hub @ T(s * x, 0, 0) @ rz(-s * pi / 2)          # local +y = outward
    # tyre: rounded shoulders, lettering on both walls
    h = R - rim                                                    # sidewall height (shorter on the front tyre)
    side = [(rim + 0.004, 0.90), (rim + 0.17 * h, 0.99), (rim + 0.40 * h, 1.055), (rim + 0.66 * h, 1.05), (rim + 0.87 * h, 0.98), (R - 0.004, 0.84), (R, 0.56)]
    prof = [(r, -hw * k) for r, k in side] + [(R + 0.0015, 0)] + [(r, hw * k) for r, k in reversed(side)]
    vs = [0.0, 0.07, 0.155, 0.21, 0.255, 0.29, 0.35, 0.5, 0.65, 0.71, 0.745, 0.79, 0.845, 0.93, 1.0]
    V, F, U = lathe(prof, 36, uv=True, vs=vs)
    U = [[((u if s < 0 else 1 - u) * 1.0, v) for u, v in f] for f in U]
    ty = Mesh(); ty.add(V, F, hub @ rz(-pi / 2), U)
    make(f'F312_Tyre_{c}', ty, 'tyreF' if front else 'tyreR', node, flip_check=False)
    # rim: outer flange, lip and dished barrel
    face = hw * 0.90
    prof = [(rim + 0.004, face - 0.004), (rim + 0.008, face + 0.010), (rim - 0.004, face + 0.012), (rim - 0.012, face + 0.002), (rim - 0.016, face - 0.035), (rim - 0.030, face - 0.050), (rim - 0.030, -hw * 0.85), (rim + 0.004, -hw * 0.90)]
    V, F, _ = lathe(prof, 30)
    mg = Mesh(); mg.add(V, F, ax(0))
    # five broad spokes, sweeping out from the hub to the barrel, each with a raised spine
    fx = face - 0.048
    for k in range(5):
        a = k / 5 * 2 * pi + pi / 2
        sec = [(0.050, 0.040, 0.020, 0.030), (0.095, 0.028, 0.008, 0.024), (0.140, 0.027, 0.003, 0.020), (rim - 0.020, 0.040, 0.004, 0.018)]
        V = []
        for r, half, lift, th in sec:
            for u, dy in ((-half, 0.0), (-half * 0.45, th * 0.55), (0.0, th * 0.65), (half * 0.45, th * 0.55), (half, 0.0)):
                p = V3((r * cos(a) - u * sin(a), fx + lift + dy - 0.012, r * sin(a) + u * cos(a)))
                V.append(tuple(p))
        F = [(i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j) for i in range(3) for j in range(4)]
        mg.add(V, F, ax(0))
    mg.add(*cyl(0.062, 0.074, 0.045, 24), ax(fx + 0.012))
    make(f'F312_Rim_{c}', mg, 'mag', node)
    m = Mesh(); studs(m, [(tuple((ax(fx + 0.036) @ V3((0.047 * cos(i * pi / 4), 0, 0.047 * sin(i * pi / 4))).to_4d()).to_3d()), (s, 0, 0)) for i in range(8)], 0.0065, 0.007)
    m.add(*cyl(0.026, 0.031, 0.030, 6), ax(fx + 0.048)); m.add(*cyl(0.012, 0.016, 0.022, 10), ax(fx + 0.072))
    for k in range(10):                                            # balance / rim bolts round the lip
        a = k * pi / 5 + 0.2
        studs(m, [(tuple((ax(face + 0.0125) @ V3(((rim + 0.001) * cos(a), 0, (rim + 0.001) * sin(a))).to_4d()).to_3d()), (s, 0, 0))], 0.0045, 0.004)
    make(f'F312_Nut_{c}', m, 'alu', node)
    d = Mesh(); d.add(*cyl(0.135, 0.135, 0.014, 28), ax(-hw * 0.40)); d.add(*cyl(0.055, 0.055, 0.05, 14), ax(-hw * 0.20))
    d.add(*cyl(rim - 0.031, rim - 0.031, 0.002, 28), ax(-hw * 0.70))
    make(f'F312_Disc_{c}', d, 'steel', node)
    up = empty('F312_Upright_' + c, hub, ROOT)
    m = Mesh(); m.add(*box(0.052, 0.085, 0.085), hub @ T(-s * hw * 0.40, 0.105, -0.075) @ rx(0.65))
    make(f'F312_Caliper_{c}', m, 'black', up, bevel=0.012)
    m = Mesh(); m.add(*box(0.055, 0.27, 0.075), hub @ T(-s * (hw * 0.5 + 0.045), 0.0 if not front else 0.005, 0))
    make(f'F312_UprightBody_{c}', m, 'cast', up, bevel=0.016)
for c in ('FL', 'FR', 'RL', 'RR'): wheel(c)

# =================================================================== driver (one group, so a viewer can hide it)
DRV = empty('F312_DriverGroup', T(0, 0, 0), ROOT)
m = Mesh()
m.add(*ellipsoid(0.165, 0.185, 0.115, 14, 8), T(0, 0.47, -0.19) @ rx(-0.28))
m.add(*ellipsoid(0.20, 0.075, 0.09, 16, 8), T(0, 0.612, -0.195) @ rx(-0.2))
arms = Mesh()                                  # posed arms; the game hides these and bends its own to the wheel
for s in (1, -1):
    tube(arms, [(s * 0.175, 0.605, -0.19), (s * 0.235, 0.49, -0.07), (s * 0.195, 0.515, 0.0)], 0.048, 8, 7, r_end=0.034)
    tube(arms, [(s * 0.195, 0.515, 0.0), (s * 0.150, 0.575, 0.055)], 0.034, 9, r_end=0.027)
    tube(m, [(s * 0.085, 0.30, -0.14), (s * 0.11, 0.355, 0.07), (s * 0.07, 0.275, 0.22)], 0.055, 7, 6, r_end=0.036)
make('F312_Driver', m, 'overalls', DRV)
make('F312_Arms', arms, 'overalls', DRV)
m = Mesh()
for s in (1, -1):
    g = SW @ rz(-s * 1.38) @ T(0, 0.147, -0.004)
    m.add(*ellipsoid(0.026, 0.040, 0.027, 10, 7), g)
    for k in range(3):
        tube(m, [sw_pt((s * (0.150 - 0.0 * k), 0.052 - 0.019 * k, -0.018)), sw_pt((s * 0.132, 0.050 - 0.019 * k, -0.021))], 0.0085, 6)
    tube(m, [(s * 0.150, 0.575, 0.055), tuple((g @ V3((0, -0.02, 0)).to_4d()).to_3d())], 0.022, 8)
make('F312_Gloves', m, 'glove', STEER)
HY = 0.750; HC = V3((0, HY, -0.135))
HEAD = empty('F312_Head', T(*HC), DRV)
m = Mesh(); m.add(*cyl(0.050, 0.060, 0.09, 12), T(0, 0.652, -0.155) @ rx(0.25)); make('F312_Neck', m, 'cloth', HEAD)
HR = (0.122, 0.124, 0.136)
def hdir(t, p): return V3((sin(p) * sin(t), cos(p), sin(p) * cos(t)))
def in_open(d): return d.z > 0 and (d.x / 0.82) ** 4 + ((d.y + 0.13) / 0.50) ** 4 < 1
NT, NP = 24, 12
V, F = [], []
for i in range(NP + 1):
    for j in range(NT):
        d = hdir(2 * pi * j / NT, pi * 0.80 * i / NP); V.append(tuple(HC + V3((d.x * HR[0], d.y * HR[1], d.z * HR[2]))))
for i in range(NP):
    for j in range(NT):
        j1 = (j + 1) % NT
        if not in_open(hdir(2 * pi * (j + 0.5) / NT, pi * 0.80 * (i + 0.5) / NP)):
            F.append((i * NT + j, (i + 1) * NT + j, (i + 1) * NT + j1, i * NT + j1))
m = Mesh(); m.add(V, F); make('F312_Helmet', m, 'helmet', HEAD)
rim_pts = []
for k in range(37):
    a = 2 * pi * k / 36; c, s_ = cos(a), sin(a)
    dx, dy = 0.82 * math.copysign(abs(c) ** 0.5, c), -0.13 + 0.50 * math.copysign(abs(s_) ** 0.5, s_)
    d = V3((dx, dy, math.sqrt(max(0.0, 1 - dx * dx - dy * dy))))
    rim_pts.append(tuple(HC + V3((d.x * HR[0], d.y * HR[1], d.z * HR[2]))))
m = Mesh(); tube(m, rim_pts, 0.0052, 5, closed=True, smooth_path=False); make('F312_HelmetRim', m, 'leather', HEAD)
m = Mesh()                                   # white face mask with the nose standing out, as worn in period
m.add(*ellipsoid(0.096, 0.098, 0.088, 14, 8), T(0, HY - 0.020, -0.095))
m.add(*ellipsoid(0.020, 0.028, 0.022, 10, 6), T(0, HY - 0.030, -0.010) @ rx(0.3))
make('F312_Face', m, 'cloth', HEAD)
def arc_band(mh, rad, y0, y1, a, seg, sx=1.12, c=(0, 0.014, -0.098)):
    V = []
    for y, r in ((y0, rad), ((y0 + y1) / 2, rad * 1.02), (y1, rad)):
        V += [(c[0] + sin(-a + 2 * a * i / seg) * r * sx, HY + c[1] + y, c[2] + cos(-a + 2 * a * i / seg) * r) for i in range(seg + 1)]
    n = seg + 1
    mh.add(V, [(r * n + i, r * n + i + 1, (r + 1) * n + i + 1, (r + 1) * n + i) for r in range(2) for i in range(seg)])
m = Mesh(); arc_band(m, 0.096, -0.031, 0.031, 0.92, 18); make('F312_GoggleFrame', m, 'black', HEAD)
m = Mesh(); arc_band(m, 0.0995, -0.022, 0.022, 0.80, 16); make('F312_GoggleLens', m, 'lens', HEAD)
m = Mesh(); tube(m, [(sin(a) * 0.127, HY + 0.014, -0.135 + cos(a) * 0.141) for a in [0.95 + i * (2 * pi - 1.9) / 22 for i in range(23)]], 0.0075, 4, smooth_path=False); make('F312_GoggleStrap', m, 'black', HEAD)
m = Mesh(); tube(m, [(0, HY + cos(t) * 0.1255, -0.135 + sin(t) * 0.1375) for t in [-1.9 + i * 2.65 / 16 for i in range(17)]], 0.010, 6, smooth_path=False); make('F312_HelmetStripe', m, 'paintplain', HEAD)

# =================================================================== export
def select(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.hide_set(False); o.select_set(True)
for o in (CK, EB, NI): o.hide_set(True); o.hide_render = True
if BLEND:                                                  # editable copy: modifiers and cutters stay live
    bpy.context.preferences.filepaths.save_version = 0; bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
dg = bpy.context.evaluated_depsgraph_get()
for o in [o for o in COLL.objects if o.type == 'MESH' and not o.name.startswith('Cut_')]:
    ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear(); o.data = me
for o in [o for o in COLL.objects if o.name.startswith('Cut_')]: bpy.data.objects.remove(o)
tris, per = 0, []
for o in COLL.objects:
    if o.type != 'MESH': continue
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(42))
    tris += len(me.polygons); per.append((len(me.polygons), o.name))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_apply=False, export_yup=True,
                          export_normals=True, export_materials='EXPORT', export_image_format='AUTO')
print('TRIS', tris, 'OBJECTS', len(per))
print('TOP', sorted(per, reverse=True)[:14])
if tris >= 30000: print('OVER BUDGET')
