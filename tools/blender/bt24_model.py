# Brabant BT24 (1967), high-detail model with baked textures (< 30k triangles). Run with the bpy module or Blender 4.2+:
#   python bt24_model.py -- <texture-dir> <out.glb> [out.blend]
# Coordinates in this file are glTF: x car's left, y up, z forward, ground y = 0, front axle z = +1.194.
# The driver, seat position, steering wheel and dash sit where the Esferair's do, so the game drives both the same way.
import bpy, math, sys, os
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bt24_body as BODY
import carlib
from carlib import *

args = sys.argv[sys.argv.index('--') + 1:]
TEX, OUT = args[0], args[1]
BLEND = args[2] if len(args) > 2 else None
carlib.TEX = TEX
carlib.init()

MATS.update({
    'paintplain': ((16, 56, 36), 0.0, 0.24, dict(coat=0.6)),
    'gold':       ((186, 154, 88), 0.45, 0.3, dict(coat=0.5)),
    'vinyl':      ((17, 17, 18), 0.0, 0.42, dict(normal='grain_n.png')),
    'wheeldark':  ((40, 41, 45), 0.7, 0.42, {}),
    'grey':       ((112, 118, 122), 0.6, 0.36, {}),
    'brown':      ((112, 62, 34), 0.0, 0.45, {}),
    'overalls':   ((168, 178, 190), 0.0, 0.85, dict(normal='grain_n.png')),
})

ROOT = empty('BT24_Root')
ZF, ZR, RF, RR = 1.194, -1.194, 0.29, 0.318
TF, TR = 0.667, 0.70

# =================================================================== monocoque
NR = 40
stations = [2.080, 2.072, 2.055, 2.02, 1.97, 1.90, 1.80, 1.68, 1.56, 1.44, 1.32, 1.194, 1.06, 0.92, 0.79, 0.66, 0.56, 0.48, 0.40, 0.32,
            0.22, 0.12, 0.02, -0.08, -0.18, -0.28, -0.36, -0.42, -0.47, -0.51, -0.54]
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
for k in (0, len(stations) - 1):                              # end caps (the nose face is gold, the back green)
    c = len(V); w, floor, waist, top = BODY.section(stations[k])[:4]
    V.append((0, waist, stations[k]))
    for j in range(NR):
        a, b = k * NR + j, k * NR + (j + 1) % NR
        F.append((c, a, b) if k == 0 else (c, b, a)); U.append([(0.001 if k == 0 else 0.93, 0.02)] * 3)
tubm = Mesh(); tubm.add(V, F, uvs=U)
TUB = make('BT24_Tub', tubm, 'paint', ROOT)

def cutter(name, ring, y0, y1, key):
    n = len(ring)
    V = [(x, y0, z) for x, z in ring] + [(x, y1, z) for x, z in ring]
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    m = Mesh(); m.add(V, F)
    return make('Cut_' + name, m, key, ROOT)

def cut(target, c):
    mod = target.modifiers.new(c.name, 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = c; mod.solver = 'EXACT'
    try: mod.material_mode = 'TRANSFER'
    except Exception: pass

def supere(n, hx, hz, e, cz=0.0, taper=0.0):
    out = []
    for i in range(n):
        t = 2 * pi * i / n; c, s = cos(t), sin(t); k = 2 / e
        z = hz * math.copysign(abs(c) ** k, c); x = hx * math.copysign(abs(s) ** k, s) * (1 - taper * max(0.0, z / hz))
        out.append((x, cz + z))
    return out

CKZ0, CKZ1, CKW = -0.345, 0.285, 0.247
CKC, CKH = (CKZ0 + CKZ1) / 2, (CKZ1 - CKZ0) / 2
ck_ring = lambda n, g=0.0: supere(n, CKW + g, CKH + g, 3.0, CKC, 0.16)
CK = cutter('Cockpit', ck_ring(36), 0.18, 1.2, 'interior'); cut(TUB, CK)
# the letterbox nose mouth
mouth = []
for i in range(32):
    t = 2 * pi * i / 32; c, s = cos(t), sin(t)
    mouth.append((0.158 * math.copysign(abs(c) ** 0.45, c), 0.294 + 0.050 * math.copysign(abs(s) ** 0.6, s)))
n = len(mouth)
mm = Mesh(); mm.add([(x, y, 1.90) for x, y in mouth] + [(x, y, 2.2) for x, y in mouth],
                    [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))])
NI = make('Cut_Intake', mm, 'crackle', ROOT); cut(TUB, NI)
m = Mesh(); tube(m, [(x * 1.035, 0.294 + (y - 0.294) * 1.09, 2.078) for x, y in mouth + mouth[:1]], 0.010, 6, closed=True, smooth_path=False)
make('BT24_NoseLip', m, 'gold', ROOT)
m = Mesh(); m.add(*box(0.31, 0.11, 0.008), T(0, 0.294, 1.925)); make('BT24_Radiator', m, 'crackle', ROOT)
m = Mesh()
for k in range(1, 7): m.add(*box(0.31, 0.0035, 0.004), T(0, 0.241 + k * 0.015, 1.933))
make('BT24_RadFins', m, 'steel', ROOT)
# bright curved shields ahead of the front springs
m = Mesh()
for s in (1, -1):
    V, rows = [], 9
    for i in range(rows):
        f = i / (rows - 1); y = 0.165 + 0.33 * f; bulge = sin(f * pi)
        for z, out in ((1.30 + 0.06 * bulge, 0.008), (1.34 + 0.10 * bulge, 0.055), (1.36 + 0.125 * bulge, 0.078)):
            V.append((s * (BODY.side_x(y, z) + out * (0.45 + 0.55 * bulge)), y, z))
    m.add(V, [(r * 3 + i, r * 3 + i + 1, (r + 1) * 3 + i + 1, (r + 1) * 3 + i) for r in range(rows - 1) for i in range(2)])
make('BT24_Shields', m, 'alu', ROOT, flip_check=False)

# padded roll round the opening
edge = [(x, BODY.top_y(x, z) + 0.002, z) for x, z in ck_ring(40)]
m = Mesh(); tube(m, edge + edge[:1], 0.010, 6, closed=True, smooth_path=False); make('BT24_CockpitRoll', m, 'paintplain', ROOT)

# wrap-round screen: tall, on a black base band riveted to the body, running back along the cockpit sides
def screen_pt(t, up):
    a = (t - 0.5) * 2
    x = a * 0.272
    z = 0.470 - 0.46 * abs(a) ** 2.4
    y = BODY.top_y(x, z) - 0.004
    h = 0.105 * (1 - 0.55 * abs(a) ** 2.0 - 0.45 * abs(a) ** 10)
    return (x * (1 - 0.07 * up), y + h * up + 0.004, z - 0.085 * up * (1 - abs(a)))
NS = 22
m = Mesh(); V = [screen_pt(i / NS, up) for up in (0.12, 0.6, 1.0) for i in range(NS + 1)]
m.add(V, [(r * (NS + 1) + i, r * (NS + 1) + i + 1, (r + 1) * (NS + 1) + i + 1, (r + 1) * (NS + 1) + i) for r in range(2) for i in range(NS)])
make('BT24_Screen', m, 'glass', ROOT, flip_check=False)
m = Mesh(); V = [screen_pt(i / NS, up) for up in (-0.03, 0.14) for i in range(NS + 1)]
V = [(x * 1.006, y + 0.002, z) for x, y, z in V]
m.add(V, [(i, i + 1, NS + 1 + i + 1, NS + 1 + i) for i in range(NS)]); make('BT24_ScreenBase', m, 'black', ROOT, flip_check=False)
m = Mesh(); tube(m, [screen_pt(i / NS, 1.0) for i in range(NS + 1)], 0.0026, 4, smooth_path=False); make('BT24_ScreenEdge', m, 'alu', ROOT)
m = Mesh()
def outward(p): return (p[0] * 1.008, p[1] + 0.003, p[2])
studs(m, [(outward(screen_pt(0.03 + 0.94 * i / 14, 0.06)), (screen_pt(0.03 + 0.94 * i / 14, 0.06)[0] * 2, 0.6, 0.5)) for i in range(15)], 0.0048, 0.004)
make('BT24_ScreenRivets', m, 'chrome', ROOT)

# filler cap behind the number, and the little chassis plate behind the driver's head
m = Mesh(); m.add(*cyl(0.024, 0.026, 0.014, 14), T(-0.19, BODY.top_y(-0.19, -0.42) + 0.006, -0.42)); make('BT24_Filler', m, 'chrome', ROOT)
m = Mesh(); m.add(*box(0.075, 0.022, 0.004), T(0, 0.575, -0.372) @ rx(-0.35)); make('BT24_Plate', m, 'alu', ROOT)

# bullet mirrors on short stalks either side of the screen
m = Mesh(); g = Mesh(); st = Mesh()
for s in (1, -1):
    x, z = s * 0.315, 0.265; base = BODY.top_y(s * 0.25, z); c = V3((x, 0.668, z))
    prof = [(1e-4, 0.075), (0.012, 0.066), (0.026, 0.044), (0.038, 0.014), (0.041, -0.008), (0.037, -0.014)]
    Vp, Fp, _ = lathe(prof, 18)
    m.add(Vp, Fp, T(*c) @ rx(pi / 2))
    Vc, Fc = cyl(0.037, 0.037, 0.002, 18); g.add(Vc, Fc, T(*c) @ T(0, 0, -0.012) @ rx(pi / 2))
    tube(st, [(s * 0.272, base - 0.035, z + 0.02), (s * 0.30, base + 0.005, z + 0.02), (x, c.y - 0.028, z + 0.012)], 0.006, 6, 6)
    empty(f'BT24_Mirror_{"L" if s > 0 else "R"}', T(c.x, c.y, c.z - 0.014), ROOT)
make('BT24_MirrorHeads', m, 'alu', ROOT); make('BT24_MirrorGlass', g, 'mirror', ROOT); make('BT24_MirrorStems', st, 'chrome', ROOT)

# =================================================================== cockpit interior
def seat_row(y, z, half, wrap):
    out = []
    for i in range(15):
        a = (i - 7) / 7
        rib = 0.006 * abs(sin(a * pi * 4.2)) if abs(a) < 0.72 else 0.0
        out.append((a * half, y + wrap * abs(a) ** 4, z + wrap * 0.7 * abs(a) ** 4 + rib))
    return out
rows = [seat_row(0.235, 0.02, 0.175, 0.05), seat_row(0.218, -0.09, 0.185, 0.08), seat_row(0.228, -0.19, 0.19, 0.09), seat_row(0.29, -0.26, 0.195, 0.085),
        seat_row(0.39, -0.295, 0.20, 0.075), seat_row(0.49, -0.320, 0.21, 0.07), seat_row(0.555, -0.325, 0.19, 0.05), seat_row(0.59, -0.322, 0.14, 0.02)]
m = Mesh(); V = [p for r in rows for p in r]
m.add(V, [(r * 15 + i, r * 15 + i + 1, (r + 1) * 15 + i + 1, (r + 1) * 15 + i) for r in range(len(rows) - 1) for i in range(14)])
make('BT24_Seat', m, 'vinyl', ROOT, flip_check=False)
m = Mesh()
tube(m, [r[0] for r in rows], 0.015, 6, 14); tube(m, [r[-1] for r in rows], 0.015, 6, 14); tube(m, rows[-1], 0.013, 6, 14)
make('BT24_SeatPiping', m, 'vinyl', ROOT)
m = Mesh(); m.add(*box(0.40, 0.006, 0.62), T(0, 0.186, 0.02)); make('BT24_Floor', m, 'alu', ROOT)
m = Mesh()
for s in (1, -1):
    tube(m, [(s * 0.222, 0.45, -0.30), (s * 0.226, 0.44, 0.05), (s * 0.20, 0.43, 0.25)], 0.012, 5, 4)
    tube(m, [(s * 0.222, 0.22, -0.20), (s * 0.226, 0.22, 0.05), (s * 0.20, 0.22, 0.25)], 0.012, 5, 3)
    tube(m, [(s * 0.222, 0.22, -0.20), (s * 0.222, 0.45, 0.02)], 0.010, 5)
    tube(m, [(s * 0.222, 0.45, 0.02), (s * 0.21, 0.22, 0.20)], 0.010, 5)
tube(m, [(-0.215, 0.19, 0.265), (-0.215, 0.53, 0.262), (0, 0.59, 0.262), (0.215, 0.53, 0.262), (0.215, 0.19, 0.265)], 0.013, 5, 10)
make('BT24_CockpitFrame', m, 'grey', ROOT)

m = Mesh(); a = Mesh()
for x, w in ((0.090, 0.046), (0.012, 0.054), (-0.070, 0.038)):
    hh = 0.11 if x < 0 else 0.075
    m.add(*box(w, hh, 0.008), T(x, 0.30, 0.245) @ rx(-0.35))
    tube(a, [(x, 0.19, 0.27), (x, 0.295, 0.252)], 0.006, 6)
    studs(a, [((x + dx * w * 0.26, 0.30 + dy * hh * 0.28, 0.2405 + dy * hh * 0.28 * -0.36), (0, 0, -1)) for dx in (-1, 1) for dy in (-1, 0, 1)], 0.0055, 0.002)
make('BT24_Pedals', m, 'alu', ROOT, bevel=0.003); make('BT24_PedalStems', a, 'steel', ROOT)

# instrument panel: a plain black panel with a big tachometer and four small dials
DM = T(0, 0.596, 0.215) @ rx(0.30)
DASH = empty('BT24_Dash', DM, ROOT)
outline = [(-0.208, -0.048), (-0.10, -0.066), (0.10, -0.066), (0.208, -0.048), (0.212, 0.000), (0.168, 0.038), (0.070, 0.062), (-0.070, 0.062), (-0.168, 0.038), (-0.212, 0.000)]
n = len(outline)
m = Mesh(); m.add([(x, y, -0.008) for x, y in outline] + [(x, y, 0.012) for x, y in outline],
                  [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], DM)
make('BT24_DashPanel', m, 'crackle', DASH, bevel=0.004)
faces = Mesh(); bez = Mesh()
def dial(gx, gy, r, rect):
    u0, v0, u1, v1 = rect; cu, cv, du, dv = (u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2, (v1 - v0) / 2
    k = 16; V = [(gx - r * sin(2 * pi * i / k), gy + r * cos(2 * pi * i / k), -0.0095) for i in range(k)]
    uv = [(cu + du * sin(2 * pi * i / k), cv - dv * cos(2 * pi * i / k)) for i in range(k)]
    faces.add(V, [tuple(range(k))], DM, [uv])
    tube(bez, [tuple((DM @ V3((gx + (r + 0.0028) * sin(2 * pi * i / k), gy + (r + 0.0028) * cos(2 * pi * i / k), -0.011)).to_4d()).to_3d()) for i in range(k + 1)], 0.0034, 3, closed=True, smooth_path=False)
dial(0.0, 0.002, 0.052, (0, 0, 0.5, 1))
dial(0.100, 0.002, 0.030, (0.5, 0, 0.75, 0.5)); dial(-0.100, 0.002, 0.030, (0.75, 0, 1.0, 0.5))
dial(0.163, -0.012, 0.025, (0.5, 0.5, 0.75, 1)); dial(-0.163, -0.012, 0.025, (0.75, 0.5, 1.0, 1))
make('BT24_DashGauges', faces, 'gauges', DASH, flip_check=False)
make('BT24_DashBezels', bez, 'chrome', DASH)
m = Mesh(); r = Mesh()
for x in (-0.13, -0.062, 0.062, 0.13):
    m.add(*cyl(0.0075, 0.0085, 0.008, 8), DM @ T(x, -0.047, -0.012) @ rx(pi / 2))
    tube(m, [tuple((DM @ V3(p).to_4d()).to_3d()) for p in ((x, -0.047, -0.014), (x, -0.039, -0.032))], 0.0028, 5)
r.add(*cyl(0.011, 0.012, 0.012, 12), DM @ T(0.150, 0.026, -0.014) @ rx(pi / 2))
make('BT24_Switches', m, 'chrome', DASH); make('BT24_Ignition', r, 'red', DASH)

# gear lever in its gate on the driver's right
GM = T(-0.19, 0.40, 0.005) @ rz(-0.14)
m = Mesh(); quad_uv(m, [(0.034, 0.004, -0.048), (-0.034, 0.004, -0.048), (-0.034, 0.004, 0.048), (0.034, 0.004, 0.048)], (0, 0, 1, 1))
m.v = [(GM @ p.to_4d()).to_3d() for p in m.v]
make('BT24_GearGate', m, 'gate', ROOT, flip_check=False)
m = Mesh(); m.add(*box(0.074, 0.008, 0.102), GM @ T(0, -0.002, 0)); make('BT24_GateBase', m, 'alu', ROOT, bevel=0.002)
m = Mesh(); k = Mesh()
a, b = (GM @ V3((0.0, 0.0, 0.012)).to_4d()).to_3d(), (GM @ V3((0.010, 0.112, -0.012)).to_4d()).to_3d()
tube(m, [a, b], 0.0052, 8)
k.add(*ellipsoid(0.020, 0.022, 0.020, 14, 8), T(*(b + V3((0, 0.011, 0)))))
tube(m, [(-0.197, 0.19, 0.0), (-0.194, 0.385, 0.0)], 0.009, 6)
make('BT24_GearLever', m, 'chrome', ROOT); make('BT24_GearKnob', k, 'black', ROOT)

# steering wheel: thick black rim, three drilled black spokes
SW = T(0, 0.548, 0.085) @ rx(0.34)
STEER = empty('BT24_Steer', SW, ROOT)
def sw_pt(p): return tuple((SW @ V3(p).to_4d()).to_3d())
m = Mesh(); R = 0.147
tube(m, [sw_pt((R * sin(2 * pi * i / 38), R * cos(2 * pi * i / 38), 0)) for i in range(39)], 0.0145, 8, closed=True, smooth_path=False)
make('BT24_SteerRim', m, 'vinyl', STEER)
m = Mesh(); h = Mesh()
for ang in (pi / 2, -pi / 2, pi):
    a = SW @ rz(-ang)
    V = [(-0.020, 0.028, 0.026), (0.020, 0.028, 0.026), (0.010, R - 0.008, 0.002), (-0.010, R - 0.008, 0.002)]
    V += [(x, y, z + 0.005) for x, y, z in V]
    m.add(V, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], a)
    for d, rr in ((0.062, 0.0085), (0.090, 0.007), (0.115, 0.0055)):
        z = 0.026 - (d - 0.028) / (R - 0.036) * 0.024 - 0.0012
        h.add(*cyl(rr, rr, 0.0012, 10), a @ T(0, d, z) @ rx(pi / 2 + 0.20))
make('BT24_SteerSpokes', m, 'wheeldark', STEER); make('BT24_SteerHoles', h, 'rubber', STEER)
m = Mesh(); m.add(*cyl(0.036, 0.038, 0.02, 20), SW @ T(0, 0, 0.028) @ rx(pi / 2)); m.add(*cyl(0.017, 0.017, 0.16, 10), SW @ T(0, 0, 0.11) @ rx(pi / 2))
make('BT24_SteerBoss', m, 'black', STEER)
m = Mesh(); m.add(*cyl(0.022, 0.024, 0.008, 20), SW @ T(0, 0, 0.013) @ rx(pi / 2)); make('BT24_HornPush', m, 'gold', STEER, bevel=0.002)
m = Mesh(); studs(m, [(sw_pt((0.030 * sin(i * pi / 3), 0.030 * cos(i * pi / 3), 0.018)), tuple((SW.to_3x3() @ V3((0, 0, -1))))) for i in range(6)], 0.0045, 0.0035); make('BT24_WheelBolts', m, 'chrome', STEER)

# =================================================================== roll hoop and the open spaceframe behind the driver
m = Mesh()
tube(m, [(0.165, 0.50, -0.43), (0.135, 0.80, -0.43), (0.085, 0.935, -0.43), (0, 0.96, -0.43), (-0.085, 0.935, -0.43), (-0.135, 0.80, -0.43), (-0.165, 0.50, -0.43)], 0.0175, 8, 24)
tube(m, [(0, 0.955, -0.45), (0, 0.55, -0.98)], 0.012, 6)
tube(m, [(-0.13, 0.80, -0.43), (0.13, 0.80, -0.43)], 0.009, 6)
make('BT24_RollHoop', m, 'grey', ROOT)
m = Mesh()
for s in (1, -1):
    top = [(s * 0.205, 0.475, -0.50), (s * 0.235, 0.40, -0.90), (s * 0.155, 0.385, -1.33)]
    low = [(s * 0.205, 0.165, -0.50), (s * 0.235, 0.165, -0.90), (s * 0.150, 0.170, -1.33)]
    for rail in (top, low): tube(m, rail, 0.0125, 6, smooth_path=False)
    for i in range(3): tube(m, [top[i], low[i]], 0.011, 5)
    tube(m, [low[0], top[1]], 0.010, 5); tube(m, [top[1], low[2]], 0.010, 5)
for z, y, hw in ((-0.52, 0.17, 0.205), (-1.33, 0.385, 0.155), (-1.33, 0.170, 0.150)):
    tube(m, [(-hw, y, z), (hw, y, z)], 0.011, 6)
make('BT24_Spaceframe', m, 'grey', ROOT)
m = Mesh(); m.add(*box(0.40, 0.30, 0.012), T(0, 0.32, -0.545)); make('BT24_Bulkhead', m, 'alu', ROOT, bevel=0.004)
m = Mesh(); m.add(*cyl(0.045, 0.045, 0.16, 14), T(0.17, 0.53, -0.52) @ rz(pi / 2)); make('BT24_CatchTank', m, 'alu', ROOT, bevel=0.012)

# =================================================================== the V8: inlets outboard under gauze, exhausts in the vee
E0, E1 = -0.60, -1.08; EC, EL = (E0 + E1) / 2, E0 - E1
cz = [E0 - 0.06 - k * (EL - 0.12) / 3 for k in range(4)]
m = Mesh(); m.add(*box(0.24, 0.17, EL), T(0, 0.305, EC)); m.add(*box(0.18, 0.09, EL - 0.04), T(0, 0.19, EC))
for s in (1, -1): m.add(*box(0.13, 0.11, EL - 0.02), T(s * 0.125, 0.415, EC) @ rz(-s * 0.70))
make('BT24_Block', m, 'cast', ROOT, bevel=0.012)
cam = Mesh(); rib = Mesh(); bolts = []
for s in (1, -1):
    cm = T(s * 0.168, 0.468, EC) @ rz(-s * 0.70)
    cam.add(*box(0.105, 0.052, EL - 0.02), cm)
    for dx in (-0.026, 0.026): rib.add(*box(0.008, 0.008, EL - 0.06), cm @ T(dx, 0.029, 0))
    for k in range(6):
        for dx in (-0.044, 0.044):
            p = (cm @ V3((dx, 0.027, EL / 2 - 0.035 - k * (EL - 0.07) / 5)).to_4d()).to_3d()
            bolts.append((tuple(p), tuple((cm.to_3x3() @ V3((0, 1, 0))))))
make('BT24_CamCovers', cam, 'crackle', ROOT, bevel=0.016); make('BT24_CamRibs', rib, 'alu', ROOT)
m = Mesh(); studs(m, bolts, 0.0065, 0.006); make('BT24_EngineBolts', m, 'chrome', ROOT)
trm = Mesh(); inl = Mesh(); gz = Mesh(); gzf = Mesh(); lead = Mesh(); belts = Mesh()
for s in (1, -1):
    for k, z in enumerate(cz):
        a = V3((s * 0.19, 0.46, z)); b = V3((s * 0.255, 0.590, z)); d = (b - a).normalized()
        tube(inl, [a, b - d * 0.02], 0.028, 10, caps=False)
        tube(trm, [b - d * 0.022, b - d * 0.004, b + d * 0.012], 0.028, 10, caps=False, r_end=0.040, smooth_path=False)
        tube(lead, [(s * 0.012, 0.615, E0 - 0.015), (s * 0.055, 0.60, z + 0.06), (s * 0.115, 0.545, z + 0.03), (s * 0.140, 0.505, z)], 0.0042, 3, 6)
    tube(inl, [(s * 0.215, 0.475, E0 - 0.02), (s * 0.215, 0.475, E1 + 0.02)], 0.014, 6)
    # mesh canister over each row of trumpets
    axis = T(s * 0.272, 0.625, 0) @ rz(-s * 0.55)
    ns, z0, z1 = 9, E0 - 0.005, E1 + 0.005
    rows = [[tuple((axis @ V3((0.052 * sin(-2.0 + 4.0 * i / ns), 0.046 * cos(-2.0 + 4.0 * i / ns), z)).to_4d()).to_3d()) for i in range(ns + 1)] for z in (z0, z1)]
    V = rows[0] + rows[1]; n = ns + 1
    gz.add(V, [(i, i + 1, n + i + 1, n + i) for i in range(ns)],
           uvs=[[(0, i / ns * 2.2), (0, (i + 1) / ns * 2.2), (7, (i + 1) / ns * 2.2), (7, i / ns * 2.2)] for i in range(ns)])
    for row in rows:
        tube(gzf, row, 0.0048, 5, smooth_path=False)
        for i in range(1, ns): tube(gzf, [row[i], tuple((V3(row[0]) + V3(row[ns])) / 2)], 0.0022, 3)
    for i in (0, ns // 2, ns): tube(gzf, [rows[0][i], rows[1][i]], 0.0045, 4)
    tube(belts, [(s * 0.10, 0.20, E0 + 0.02), (s * 0.155, 0.33, E0 + 0.02)], 0.009, 5)
make('BT24_Inlets', inl, 'cast', ROOT); make('BT24_Trumpets', trm, 'chrome', ROOT); make('BT24_Gauze', gz, 'gauze', ROOT, flip_check=False)
make('BT24_GauzeFrame', gzf, 'alu', ROOT); make('BT24_Leads', lead, 'yellow', ROOT); make('BT24_CamDrive', belts, 'black', ROOT)
m = Mesh(); m.add(*cyl(0.040, 0.046, 0.085, 14), T(0, 0.578, E0 - 0.02)); m.add(*cyl(0.030, 0.038, 0.022, 12), T(0, 0.628, E0 - 0.02)); make('BT24_Distributor', m, 'brown', ROOT)
m = Mesh(); m.add(*cyl(0.080, 0.080, 0.05, 18), T(0, 0.33, E0 + 0.012) @ rx(pi / 2))
m.add(*cyl(0.110, 0.100, 0.10, 18), T(0, 0.29, E1 - 0.045) @ rx(pi / 2))
make('BT24_Castings', m, 'alu', ROOT, bevel=0.006)
# exhausts: four primaries from each head turn up out of the vee and collect into one long pipe a side
ex = Mesh(); soot = Mesh(); lip = Mesh()
for s in (1, -1):
    tx, ty, tz = s * 0.085, 0.675, -1.82
    for k, z in enumerate(cz):
        gx, gy = tx + s * 0.022 * ((k % 2) * 2 - 1), ty - 0.02 + 0.04 * (k // 2)
        tube(ex, [(s * 0.098, 0.455, z), (s * 0.052, 0.560, z - 0.005), (s * 0.052 + s * 0.012 * k, 0.665, z - 0.055), (gx, gy, z - 0.17), (gx, gy, -1.19)], 0.019, 7, 10, caps=False)
    tube(ex, [(tx, ty, -1.17), (tx, ty, -1.45), (tx, ty + 0.004, tz + 0.14)], 0.034, 10, 6, caps=False)
    tube(ex, [(tx, ty + 0.004, tz + 0.14), (tx, ty + 0.004, tz)], 0.034, 10, caps=False, r_end=0.040)
    tube(lip, [(tx + 0.040 * cos(i * pi / 6), ty + 0.004 + 0.040 * sin(i * pi / 6), tz) for i in range(13)], 0.004, 4, closed=True, smooth_path=False)
    soot.add(*cyl(0.033, 0.033, 0.002, 12), T(tx, ty + 0.004, tz + 0.04) @ rx(pi / 2))
make('BT24_Exhausts', ex, 'exhaust', ROOT, flip_check=False); make('BT24_TailLips', lip, 'chrome', ROOT); make('BT24_TailSoot', soot, 'rubber', ROOT)

# Hewland-type gearbox
pent = [(-0.11, 0.165), (0.11, 0.165), (0.125, 0.32), (0.045, 0.415), (-0.045, 0.415), (-0.125, 0.32)]
n = len(pent); z0g, z1g = -1.14, -1.50
m = Mesh(); m.add([(x, y, z0g) for x, y in pent] + [(x * 0.72, 0.265 + (y - 0.265) * 0.75, z1g) for x, y in pent],
                  [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))[::-1]])
m.add(*cyl(0.074, 0.074, 0.27, 18), T(0, 0.29, -1.194) @ rz(pi / 2))
for k in range(4): m.add(*box(0.19 - k * 0.012, 0.012, 0.012), T(0, 0.39 - k * 0.012, -1.28 - k * 0.05))
make('BT24_Gearbox', m, 'cast', ROOT, bevel=0.012)
m = Mesh(); m.add(*cyl(0.060, 0.064, 0.06, 18), T(0, 0.265, -1.525) @ rx(pi / 2))
studs(m, [((0.048 * cos(i * pi / 4), 0.265 + 0.048 * sin(i * pi / 4), -1.556), (0, 0, -1)) for i in range(8)], 0.008, 0.008)
make('BT24_GearboxCover', m, 'alu', ROOT, bevel=0.006)

# =================================================================== suspension: outboard coil-overs all round
arm = Mesh(); link = Mesh(); damp = Mesh(); spr = Mesh()
def ball(mh, p): mh.add(*ellipsoid(0.015, 0.015, 0.015, 6, 3), T(*p))
def coilover(c0, c1):
    c0, c1 = V3(c0), V3(c1)
    tube(damp, [c0, c0.lerp(c1, 0.72)], 0.018, 9); tube(link, [c0.lerp(c1, 0.68), c1], 0.009, 6)
    d = (c1 - c0).normalized(); v1 = d.cross(V3((0, 0, 1))).normalized(); v2 = d.cross(v1); Ls = (c1 - c0).length
    pts = [c0 + d * ((0.16 + 0.70 * i / 42) * Ls) + v1 * (cos(i / 6 * 2 * pi) * 0.031) + v2 * (sin(i / 6 * 2 * pi) * 0.031) for i in range(43)]
    tube(spr, pts, 0.0058, 3, smooth_path=False)
for s in (1, -1):
    hx = s * (TF - 0.125)
    for p, a, b in (((hx, 0.435, ZF), (s * 0.245, 0.43, ZF + 0.17), (s * 0.255, 0.445, ZF - 0.17)),
                    ((hx, 0.165, ZF), (s * 0.20, 0.165, ZF + 0.20), (s * 0.22, 0.165, ZF - 0.20))):
        tube(arm, [p, a], 0.012, 7); tube(arm, [p, b], 0.012, 7); ball(link, p)
    tube(link, [(hx, 0.29, ZF + 0.085), (s * 0.22, 0.295, ZF + 0.12)], 0.008, 6)
    coilover((s * (TF - 0.17), 0.175, ZF - 0.01), (s * 0.285, 0.515, ZF - 0.02))
    tube(damp, [(hx, 0.40, ZF - 0.03), (s * 0.30, 0.45, ZF - 0.09), (s * 0.27, 0.36, ZF - 0.12)], 0.0035, 4, 8)
    ox = s * (TR - 0.17)
    tube(arm, [(ox, 0.165, ZR), (s * 0.115, 0.17, ZR + 0.12)], 0.012, 6)
    tube(arm, [(ox, 0.165, ZR), (s * 0.110, 0.17, ZR - 0.17)], 0.012, 6)
    tube(arm, [(ox, 0.455, ZR), (s * 0.150, 0.40, ZR - 0.03)], 0.012, 6)
    tube(arm, [(ox, 0.21, ZR + 0.02), (s * 0.24, 0.19, -0.56)], 0.011, 6)
    tube(arm, [(ox, 0.43, ZR + 0.02), (s * 0.24, 0.43, -0.56)], 0.011, 6)
    for p in ((ox, 0.165, ZR), (ox, 0.455, ZR), (ox, 0.21, ZR + 0.02), (ox, 0.43, ZR + 0.02), (s * 0.24, 0.19, -0.56), (s * 0.24, 0.43, -0.56)): ball(link, p)
    tube(link, [(s * 0.11, 0.285, ZR), (s * (TR - 0.17), RR, ZR)], 0.019, 8)
    for f in (0.12, 0.86): link.add(*ellipsoid(0.030, 0.030, 0.030, 7, 4), T(*V3((s * 0.11, 0.285, ZR)).lerp(V3((ox, RR, ZR)), f)))
    coilover((s * (TR - 0.19), 0.19, ZR + 0.08), (s * 0.20, 0.54, ZR + 0.09))
tube(link, [(-0.20, 0.54, ZR + 0.09), (0.20, 0.54, ZR + 0.09)], 0.011, 6)
tube(link, [(-0.40, 0.45, ZR - 0.11), (0.40, 0.45, ZR - 0.11)], 0.009, 6)
tube(link, [(-0.44, 0.19, ZF + 0.29), (-0.23, 0.18, ZF + 0.30)], 0.008, 6); tube(link, [(0.44, 0.19, ZF + 0.29), (0.23, 0.18, ZF + 0.30)], 0.008, 6)
make('BT24_Suspension', arm, 'chrome', ROOT); make('BT24_Links', link, 'steel', ROOT); make('BT24_Dampers', damp, 'black', ROOT); make('BT24_Springs', spr, 'steel', ROOT)

# =================================================================== wheels: dark eight-spoke, polished outer rim
def wheel(c):
    front, s = c[0] == 'F', (1 if c[1] == 'L' else -1)
    R = RF if front else RR; W = 0.21 if front else 0.305; hw = W / 2; rim = 0.192
    hub = T(s * (TF if front else TR), R, ZF if front else ZR)
    node = empty('BT24_Wheel_' + c, hub, ROOT)
    ax = lambda x: hub @ T(s * x, 0, 0) @ rz(-s * pi / 2)
    V, F, U = carlib.tyre(rim, R, W, s)
    ty = Mesh(); ty.add(V, F, hub @ rz(-pi / 2), U)
    make(f'BT24_Tyre_{c}', ty, 'tyreF' if front else 'tyreR', node, flip_check=False)
    face = hw * 0.90
    lipm = Mesh(); Vl, Fl, _ = lathe([(rim + 0.004, face - 0.004), (rim + 0.008, face + 0.010), (rim - 0.006, face + 0.012), (rim - 0.030, face - 0.002), (rim - 0.036, face - 0.030)], 30)
    lipm.add(Vl, Fl, ax(0)); make(f'BT24_Lip_{c}', lipm, 'alu', node)
    mg = Mesh(); Vb, Fb, _ = lathe([(rim - 0.036, face - 0.030), (rim - 0.040, -hw * 0.85), (rim + 0.004, -hw * 0.90)], 28); mg.add(Vb, Fb, ax(0))
    fx = face - 0.052
    for k in range(8):
        a = k / 8 * 2 * pi + pi / 8
        sec = [(0.050, 0.019, 0.014, 0.024), (0.100, 0.015, 0.006, 0.018), (rim - 0.034, 0.022, 0.006, 0.016)]
        V = []
        for r, half, lift, th in sec:
            for u, dy in ((-half, 0.0), (-half * 0.4, th * 0.6), (half * 0.4, th * 0.6), (half, 0.0)):
                V.append((r * cos(a) - u * sin(a), fx + lift + dy - 0.012, r * sin(a) + u * cos(a)))
        mg.add(V, [(i * 4 + j, i * 4 + j + 1, (i + 1) * 4 + j + 1, (i + 1) * 4 + j) for i in range(2) for j in range(3)], ax(0))
    mg.add(*cyl(0.058, 0.070, 0.042, 22), ax(fx + 0.008))
    make(f'BT24_Rim_{c}', mg, 'wheeldark', node)
    m = Mesh(); studs(m, [(tuple((ax(fx + 0.030) @ V3((0.042 * cos(i * pi / 3), 0, 0.042 * sin(i * pi / 3))).to_4d()).to_3d()), (s, 0, 0)) for i in range(6)], 0.0065, 0.007)
    m.add(*cyl(0.022, 0.027, 0.030, 6), ax(fx + 0.042)); m.add(*cyl(0.010, 0.014, 0.020, 10), ax(fx + 0.064))
    make(f'BT24_Nut_{c}', m, 'alu', node)
    d = Mesh(); d.add(*cyl(0.133, 0.133, 0.014, 28), ax(-hw * 0.40)); d.add(*cyl(0.055, 0.055, 0.05, 14), ax(-hw * 0.20))
    d.add(*cyl(rim - 0.041, rim - 0.041, 0.002, 28), ax(-hw * 0.70))
    make(f'BT24_Disc_{c}', d, 'steel', node)
    up = empty('BT24_Upright_' + c, hub, ROOT)
    m = Mesh(); m.add(*box(0.052, 0.085, 0.085), hub @ T(-s * hw * 0.40, 0.103, -0.072) @ rx(0.65))
    make(f'BT24_Caliper_{c}', m, 'black', up, bevel=0.012)
    m = Mesh(); m.add(*box(0.055, 0.27, 0.075), hub @ T(-s * (hw * 0.5 + 0.045), 0.0 if not front else 0.008, 0))
    make(f'BT24_UprightBody_{c}', m, 'cast', up, bevel=0.016)
for c in ('FL', 'FR', 'RL', 'RR'): wheel(c)

# =================================================================== driver, then export
carlib.driver('BT24', ROOT, SW, STEER, sw_pt)
carlib.export(OUT, BLEND, (CK, NI))
