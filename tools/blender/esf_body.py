# Body shape of the Esferair 312/67, shared by the texture painter and the Blender build (pure Python),
# so paint, rivets and panel lines land exactly on the mesh.
# Space = glTF: x car's left, y up, z forward, ground y = 0, front axle z = +1.2, rear z = -1.2.
import math

#       z      half-width  floor  waist  top    top-exp  bottom-exp
SEC = [
    (1.900, 0.185, 0.238, 0.292, 0.345, 2.3, 2.3),
    (1.880, 0.232, 0.205, 0.292, 0.382, 2.5, 2.7),
    (1.820, 0.262, 0.180, 0.296, 0.415, 2.6, 3.0),
    (1.700, 0.286, 0.163, 0.302, 0.446, 2.6, 3.4),
    (1.500, 0.301, 0.150, 0.312, 0.478, 2.6, 3.8),
    (1.270, 0.312, 0.143, 0.325, 0.512, 2.6, 4.0),
    (1.000, 0.327, 0.138, 0.342, 0.552, 2.6, 4.0),
    (0.700, 0.346, 0.135, 0.360, 0.598, 2.7, 4.2),
    (0.450, 0.358, 0.135, 0.368, 0.628, 2.9, 4.2),
    (0.200, 0.363, 0.135, 0.370, 0.642, 3.0, 4.2),
    (-0.100, 0.363, 0.135, 0.370, 0.645, 3.0, 4.2),
    (-0.340, 0.355, 0.138, 0.368, 0.640, 3.0, 4.2),
    (-0.400, 0.338, 0.140, 0.350, 0.520, 3.0, 4.2),
    (-0.550, 0.332, 0.145, 0.325, 0.462, 3.2, 4.0),
    (-0.850, 0.312, 0.160, 0.312, 0.442, 3.0, 3.6),
    (-0.960, 0.262, 0.178, 0.302, 0.405, 2.6, 2.8),
    (-1.000, 0.185, 0.205, 0.292, 0.355, 2.3, 2.3),
]
Z0, Z1 = SEC[0][0], SEC[-1][0]


def _catmull(p0, p1, p2, p3, t):
    return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3)


def section(z):
    z = max(Z1, min(Z0, z))
    for i in range(len(SEC) - 1):
        a, b = SEC[i], SEC[i + 1]
        if a[0] >= z >= b[0]:
            t = (a[0] - z) / (a[0] - b[0])
            p0, p3 = SEC[max(0, i - 1)], SEC[min(len(SEC) - 1, i + 2)]
            out = []
            for k in range(1, 7):
                v = _catmull(p0[k], a[k], b[k], p3[k], t)
                lo, hi = min(a[k], b[k]), max(a[k], b[k])
                out.append(max(lo, min(hi, v)))   # no overshoot at the steps
            return out
    return list(SEC[-1][1:])


def _bump(x, z, cx, cz, rx, rz):
    d = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2
    return (1 - d) ** 2 if d < 1 else 0.0


def cowl(x, z):
    """raised scuttle over the dash and the two fairings the mirrors sit on"""
    h = 0.042 * _bump(x, z, 0.0, 0.36, 0.27, 0.46)
    h += 0.040 * (_bump(x, z, 0.245, 0.355, 0.105, 0.23) + _bump(x, z, -0.245, 0.355, 0.105, 0.23))
    return h


def raw_point(z, t):
    w, floor, waist, top, et, eb = section(z)
    c, s = math.cos(t), math.sin(t)
    e = et if s >= 0 else eb
    x = w * math.copysign(abs(c) ** (2 / e), c)
    y = waist + ((top - waist) if s >= 0 else (waist - floor)) * math.copysign(abs(s) ** (2 / e), s)
    if y > waist:
        y += cowl(x, z) * min(1.0, (y - waist) / 0.12)
    return x, y


def ring(z, n, dense=360):
    """n+1 points round the section at z, spaced evenly by arc length, from the bottom centre up the left side"""
    pts = [raw_point(z, -math.pi / 2 + 2 * math.pi * i / dense) for i in range(dense + 1)]
    acc = [0.0]
    for a, b in zip(pts, pts[1:]):
        acc.append(acc[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    out, j = [], 0
    for k in range(n + 1):
        d = acc[-1] * k / n
        while j < dense - 1 and acc[j + 1] < d:
            j += 1
        f = (d - acc[j]) / max(1e-9, acc[j + 1] - acc[j])
        out.append((pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f))
    return out


def top_y(x, z):
    w, floor, waist, top, et, eb = section(z)
    u = min(0.999, abs(x) / w)
    y = waist + (top - waist) * (1 - u ** et) ** (1 / et)
    return y + cowl(x, z) * min(1.0, max(0.0, y - waist) / 0.12)


def side_x(y, z):
    w, floor, waist, top, et, eb = section(z)
    h, e = ((top - waist), et) if y >= waist else ((waist - floor), eb)
    v = min(0.999, abs(y - waist) / h)
    return w * (1 - v ** e) ** (1 / e)
