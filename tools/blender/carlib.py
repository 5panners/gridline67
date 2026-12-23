# Shared parts of the built car models (esf_model.py, bt24_model.py): materials, mesh primitives, the driver and the
# export step. Coordinates are glTF: x car's left, y up, z forward, ground y = 0.
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

TEX = None          # set by the model script: folder holding the painted textures
COLL = None

def init():
    global COLL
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


def tyre(rim, R, W, s, seg=36):
    """tyre about local +y with rounded shoulders; uv: u round the wheel, v across (lettering on both walls)"""
    h, hw = R - rim, W / 2
    side = [(rim + 0.004, 0.90), (rim + 0.17 * h, 0.99), (rim + 0.40 * h, 1.055), (rim + 0.66 * h, 1.05), (rim + 0.87 * h, 0.98), (R - 0.004, 0.84), (R, 0.56)]
    prof = [(r, -hw * k) for r, k in side] + [(R + 0.0015, 0)] + [(r, hw * k) for r, k in reversed(side)]
    vs = [0.0, 0.07, 0.155, 0.21, 0.255, 0.29, 0.35, 0.5, 0.65, 0.71, 0.745, 0.79, 0.845, 0.93, 1.0]
    V, F, U = lathe(prof, seg, uv=True, vs=vs)
    return V, F, [[((u if s < 0 else 1 - u) * 1.0, v) for u, v in f] for f in U]

def driver(P, ROOT, SW, STEER, sw_pt):
    """the seated driver, gloves and open-face helmet; P = node name prefix"""
    DRV = empty(P + '_DriverGroup', T(0, 0, 0), ROOT)
    m = Mesh()
    m.add(*ellipsoid(0.165, 0.185, 0.115, 14, 8), T(0, 0.47, -0.19) @ rx(-0.28))
    m.add(*ellipsoid(0.20, 0.075, 0.09, 16, 8), T(0, 0.612, -0.195) @ rx(-0.2))
    arms = Mesh()                                  # posed arms; the game hides these and bends its own to the wheel
    for s in (1, -1):
        tube(arms, [(s * 0.175, 0.605, -0.19), (s * 0.235, 0.49, -0.07), (s * 0.195, 0.515, 0.0)], 0.048, 8, 7, r_end=0.034)
        tube(arms, [(s * 0.195, 0.515, 0.0), (s * 0.150, 0.575, 0.055)], 0.034, 9, r_end=0.027)
        tube(m, [(s * 0.085, 0.30, -0.14), (s * 0.11, 0.355, 0.07), (s * 0.07, 0.275, 0.22)], 0.055, 7, 6, r_end=0.036)
    make(P + '_Driver', m, 'overalls', DRV)
    make(P + '_Arms', arms, 'overalls', DRV)
    m = Mesh()
    for s in (1, -1):
        g = SW @ rz(-s * 1.38) @ T(0, 0.147, -0.004)
        m.add(*ellipsoid(0.026, 0.040, 0.027, 10, 7), g)
        for k in range(3):
            tube(m, [sw_pt((s * (0.150 - 0.0 * k), 0.052 - 0.019 * k, -0.018)), sw_pt((s * 0.132, 0.050 - 0.019 * k, -0.021))], 0.0085, 6)
        tube(m, [(s * 0.150, 0.575, 0.055), tuple((g @ V3((0, -0.02, 0)).to_4d()).to_3d())], 0.022, 8)
    make(P + '_Gloves', m, 'glove', STEER)
    HY = 0.750; HC = V3((0, HY, -0.135))
    HEAD = empty(P + '_Head', T(*HC), DRV)
    m = Mesh(); m.add(*cyl(0.050, 0.060, 0.09, 12), T(0, 0.652, -0.155) @ rx(0.25)); make(P + '_Neck', m, 'cloth', HEAD)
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
    m = Mesh(); m.add(V, F); make(P + '_Helmet', m, 'helmet', HEAD)
    rim_pts = []
    for k in range(37):
        a = 2 * pi * k / 36; c, s_ = cos(a), sin(a)
        dx, dy = 0.82 * math.copysign(abs(c) ** 0.5, c), -0.13 + 0.50 * math.copysign(abs(s_) ** 0.5, s_)
        d = V3((dx, dy, math.sqrt(max(0.0, 1 - dx * dx - dy * dy))))
        rim_pts.append(tuple(HC + V3((d.x * HR[0], d.y * HR[1], d.z * HR[2]))))
    m = Mesh(); tube(m, rim_pts, 0.0052, 5, closed=True, smooth_path=False); make(P + '_HelmetRim', m, 'leather', HEAD)
    m = Mesh()                                   # white face mask with the nose standing out, as worn in period
    m.add(*ellipsoid(0.096, 0.098, 0.088, 14, 8), T(0, HY - 0.020, -0.095))
    m.add(*ellipsoid(0.020, 0.028, 0.022, 10, 6), T(0, HY - 0.030, -0.010) @ rx(0.3))
    make(P + '_Face', m, 'cloth', HEAD)
    def arc_band(mh, rad, y0, y1, a, seg, sx=1.12, c=(0, 0.014, -0.098)):
        V = []
        for y, r in ((y0, rad), ((y0 + y1) / 2, rad * 1.02), (y1, rad)):
            V += [(c[0] + sin(-a + 2 * a * i / seg) * r * sx, HY + c[1] + y, c[2] + cos(-a + 2 * a * i / seg) * r) for i in range(seg + 1)]
        n = seg + 1
        mh.add(V, [(r * n + i, r * n + i + 1, (r + 1) * n + i + 1, (r + 1) * n + i) for r in range(2) for i in range(seg)])
    m = Mesh(); arc_band(m, 0.096, -0.031, 0.031, 0.92, 18); make(P + '_GoggleFrame', m, 'black', HEAD)
    m = Mesh(); arc_band(m, 0.0995, -0.022, 0.022, 0.80, 16); make(P + '_GoggleLens', m, 'lens', HEAD)
    m = Mesh(); tube(m, [(sin(a) * 0.127, HY + 0.014, -0.135 + cos(a) * 0.141) for a in [0.95 + i * (2 * pi - 1.9) / 22 for i in range(23)]], 0.0075, 4, smooth_path=False); make(P + '_GoggleStrap', m, 'black', HEAD)
    m = Mesh(); tube(m, [(0, HY + cos(t) * 0.1255, -0.135 + sin(t) * 0.1375) for t in [-1.9 + i * 2.65 / 16 for i in range(17)]], 0.010, 6, smooth_path=False); make(P + '_HelmetStripe', m, 'paintplain', HEAD)


def export(OUT, BLEND, cutters):
    def select(objs):
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.hide_set(False); o.select_set(True)
    for o in cutters: o.hide_set(True); o.hide_render = True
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
