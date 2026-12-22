# Paints the model's textures (system Python with numpy + Pillow):  python3 esf_tex.py <out-dir> [race-number]
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import esf_body as B

OUT = sys.argv[1]
NUMBER = sys.argv[2] if len(sys.argv) > 2 else '18'
GAME = NUMBER == ''      # game version: no painted number (each car gets its own) and no fixed needles (they're live)
os.makedirs(OUT, exist_ok=True)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = lambda s: ImageFont.truetype(FONT, s)
rng = np.random.default_rng(312)


def save(a, name, q=92):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if name.endswith('.jpg'):
        im.convert('RGB').save(os.path.join(OUT, name), quality=q, subsampling=0)
    else:
        im.save(os.path.join(OUT, name), optimize=True)


def normal_map(h, du, dv, strength=1.0):
    """height (metres) -> tangent-space normal map; du, dv = metres per texel (scalars or per-row arrays)"""
    dhdx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * du)
    dhdr = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * dv)
    n = np.dstack([-dhdx * strength, dhdr * strength, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5) * 255


# ------------------------------------------------------------------ bodywork
W, H = 2048, 1024
L = B.Z0 - B.Z1
zs = B.Z0 - (np.arange(W) + 0.5) / W * L
rings = np.array([B.ring(float(z), H) for z in zs])          # (W, H+1, 2)
X = ((rings[:, :-1, 0] + rings[:, 1:, 0]) / 2).T             # (H, W)
Y = ((rings[:, :-1, 1] + rings[:, 1:, 1]) / 2).T
Z = np.broadcast_to(zs, (H, W))
perim = np.hypot(np.diff(rings[:, :, 0], axis=1), np.diff(rings[:, :, 1], axis=1)).sum(1)
DU, DV = L / W, np.median(perim) / H
dv_col = perim / H

col = np.zeros((H, W, 3)) + np.array([163, 8, 14])
col += rng.normal(0, 1.2, (H, W, 1))
height = np.zeros((H, W))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def groove(dist, width=0.0016, depth=0.0009, shade=0.55, mask=None):
    g = 1 - smooth(width * 0.4, width * 1.6, np.abs(dist))
    if mask is not None:
        g = g * mask
    height[:] -= depth * g
    col[:] *= (1 - (1 - shade) * g)[..., None]


def rivet(pz, px, py, r=0.0047):
    j = int((B.Z0 - pz) / DU)
    if not 0 <= j < W:
        return
    d2 = (X[:, j] - px) ** 2 + (Y[:, j] - py) ** 2
    i = int(np.argmin(d2))
    ru, rv = int(r / DU) + 3, int(r / dv_col[j]) + 3
    i0, i1, j0, j1 = max(0, i - rv), min(H, i + rv + 1), max(0, j - ru), min(W, j + ru + 1)
    jj, ii = np.meshgrid(np.arange(j0, j1) - j, np.arange(i0, i1) - i)
    d = np.hypot(jj * DU, ii * dv_col[j])
    dome = np.clip(1 - (d / r) ** 2, 0, 1)
    height[i0:i1, j0:j1] += 0.0016 * np.sqrt(dome)
    halo = np.exp(-((d - r * 1.15) / (r * 0.3)) ** 2)
    col[i0:i1, j0:j1] *= (1 - 0.3 * halo)[..., None]
    col[i0:i1, j0:j1] += (dome * 18)[..., None]


# rivet rows along the monocoque and down the panel joints
for s in (1, -1):
    for y, a, b in ((0.195, 1.24, -0.92), (0.485, 0.98, -0.34), (0.40, -0.44, -0.90)):
        for z in np.arange(b, a, 0.052):
            rivet(float(z), s * B.side_x(y, float(z)), y)
    for z in (1.255, 0.955, -0.355):
        top = B.section(z)[3]
        for y in np.arange(0.19, top - 0.03, 0.042):
            rivet(z, s * B.side_x(float(y), z), float(y))
    for z in np.arange(0.52, 0.94, 0.05):
        x = s * 0.165
        rivet(float(z), x, B.top_y(x, float(z)))
# panel joints: nose cone, scuttle, rear of the tub, and the two access lids
groove(Z - 1.272)
groove(Z - 0.972)
groove(Z + 0.372)
groove(np.where(Z < 0.97, X - 0.0, 9) - 9 * (Y < 0.4), 0.0011, 0.0005, 0.75)
for y in (0.222,):
    groove(Y - y, mask=((Z < 1.27) & (Z > -0.95)).astype(float))


def stamp(mask_img, u, v, inside, rgb, ru_w, ru_h):
    """paint a flat decal: mask sampled at (u, v) in metres from its centre, u right and v up as seen"""
    m = np.asarray(mask_img, dtype=float) / 255
    mh, mw = m.shape
    px = ((u / ru_w + 0.5) * (mw - 1)).astype(int)
    py = ((0.5 - v / ru_h) * (mh - 1)).astype(int)
    ok = inside & (px >= 0) & (px < mw) & (py >= 0) & (py < mh)
    a = np.zeros_like(u)
    a[ok] = m[py[ok], px[ok]]
    col[:] = col * (1 - a[..., None]) + np.array(rgb) * a[..., None]
    height[:] += a * 0.0002


def text_mask(text, w=512, h=384):
    im = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(im)
    f = font(int(h * 0.98))
    box = d.textbbox((0, 0), text, font=f)
    t = Image.new('L', (box[2] - box[0] + 8, box[3] - box[1] + 8), 0)
    ImageDraw.Draw(t).text((4 - box[0], 4 - box[1]), text, font=f, fill=255)
    return t.resize((w, h), Image.LANCZOS)


num = text_mask(NUMBER) if not GAME else Image.new('L', (8, 8), 0)
NW = 0.135 * len(NUMBER) + 0.02
# sides: just ahead of the driver
stamp(num, -(Z - 0.075), Y - 0.385, X > 0.15, (236, 232, 222), NW, 0.235)
stamp(num, (Z - 0.075), Y - 0.385, X < -0.15, (236, 232, 222), NW, 0.235)
# nose top, read from the front
stamp(num, X, -(Z - 1.55), Y > 0.40, (236, 232, 222), NW * 0.92, 0.235)


def shape_mask(poly, w=256, h=512, blur=1.2):
    im = Image.new('L', (w, h), 0)
    ImageDraw.Draw(im).polygon([(p[0] * w, p[1] * h) for p in poly], fill=255)
    return im.filter(ImageFilter.GaussianBlur(blur))


# the two arrow-shaped hot-air outlets behind the number
arrow = shape_mask([(0.5, 0.0), (0.95, 0.88), (0.72, 0.97), (0.5, 0.90), (0.28, 0.97), (0.05, 0.88)])
for s in (1, -1):
    a = s * 0.42
    cx, cz = s * 0.128, 1.20
    dx, dz = X - cx, Z - cz
    u = dx * math.cos(a) + dz * math.sin(a)
    v = -dx * math.sin(a) + dz * math.cos(a)
    lip = shape_mask([(0.5, 0.0), (1.0, 0.91), (0.74, 1.0), (0.5, 0.94), (0.26, 1.0), (0.0, 0.91)], blur=2)
    stamp(lip, u, v, Y > 0.38, (200, 30, 34), 0.098, 0.20)
    stamp(arrow, u, v, Y > 0.38, (9, 8, 8), 0.078, 0.172)
    k = np.asarray(arrow, dtype=float) / 255
    px = ((u / 0.078 + 0.5) * 255).astype(int)
    py = ((0.5 - v / 0.172) * 511).astype(int)
    ok = (Y > 0.38) & (px >= 0) & (px < 256) & (py >= 0) & (py < 512)
    depth = np.zeros((H, W))
    depth[ok] = k[py[ok], px[ok]]
    height -= depth * 0.0012
# small enamel nose badge and flank plaques (own design: no maker's marks)
badge = Image.new('L', (128, 160), 0)
ImageDraw.Draw(badge).polygon([(6, 6), (122, 6), (116, 104), (64, 156), (12, 104)], fill=255)
inner = text_mask('312', 128, 160).resize((92, 46))
bi = Image.new('L', (128, 160), 0)
bi.paste(inner, (18, 42))
for u, v, ins in ((X, -(Z - 1.80), (Y > 0.36)), (-(Z - 0.60), Y - 0.47, X > 0.2), ((Z - 0.60), Y - 0.47, X < -0.2)):
    stamp(badge, u, v, ins, (232, 190, 34), 0.048, 0.062)
    stamp(bi, u, v, ins, (20, 16, 10), 0.048, 0.062)
# flush fasteners round the cowl and nose lid
for s in (1, -1):
    for z, x in ((1.72, 0.17), (1.36, 0.20), (0.90, 0.21), (0.62, 0.23)):
        rivet(z, s * x, B.top_y(s * x, z), 0.008)
# a little road film low down and behind the front wheels
film = smooth(0.30, 0.14, Y) * (0.5 + 0.5 * rng.random((H, W)))
col = col * (1 - 0.22 * film[..., None]) + np.array([70, 52, 40]) * 0.22 * film[..., None]
save(col, 'body_col.jpg', 93)
hb = height
for ax in (0, 1):
    hb = 0.25 * np.roll(hb, 1, ax) + 0.5 * hb + 0.25 * np.roll(hb, -1, ax)
save(normal_map(hb, DU, DV, 0.9), 'body_n.png')

# ------------------------------------------------------------------ tyres: u round the wheel, v across the profile
TW, TH = 2048, 256
tc = np.zeros((TH, TW, 3)) + 17 + rng.normal(0, 2.0, (TH, TW, 1))
th = np.zeros((TH, TW))
vv = (np.arange(TH) + 0.5) / TH
tread = ((vv > 0.30) & (vv < 0.70))[:, None]
tc += np.where(tread, 7, 0)[..., None] * 1.0
for g in (0.375, 0.458, 0.542, 0.625):          # four circumferential grooves (period Dunlop-style rain/dry tread)
    d = np.abs(vv - g)[:, None]
    m = 1 - smooth(0.008, 0.015, d)
    th -= 0.004 * m
    tc *= 1 - 0.7 * m[..., None] * np.ones((TH, TW, 1))
lettering = Image.new('L', (TW, TH), 0)
ld = ImageDraw.Draw(lettering)
for row in (0.155, 0.845):                       # 0.845 = outer wall of the left wheels, 0.155 of the right
    strip = Image.new('L', (TW, 40), 0)
    sd = ImageDraw.Draw(strip)
    for k in range(2):
        sd.text((k * TW // 2 + 130, 0), 'G R I P M A X X', font=font(34), fill=235)
        sd.text((k * TW // 2 + 690, 7), 'R A C I N G', font=font(22), fill=150)
    if row < 0.5:
        strip = strip.transpose(Image.FLIP_TOP_BOTTOM)   # v runs the other way up this wall
    lettering.paste(strip, (0, int(row * TH) - 20))
lm = np.asarray(lettering, dtype=float)[..., None] / 255
tc = tc * (1 - lm) + np.array([214, 210, 200]) * lm
th += lm[..., 0] * 0.001
for r in (0.085, 0.245, 0.755, 0.915):           # moulding rings on the sidewall
    m = 1 - smooth(0.003, 0.008, np.abs(vv - r))[:, None]
    th += 0.0015 * m
    tc += 9 * m[..., None]
save(tc, 'tyre_col.jpg')
save(normal_map(th, 1.95 / TW, 0.36 / TH), 'tyre_n.png')

# ------------------------------------------------------------------ instrument faces: tach 512 px, four 256 px dials
atlas = Image.new('RGB', (1024, 512), (10, 10, 11))


def dial(x0, y0, s, label, ticks, a0, a1, needle, red=None, sub=''):
    k = 3
    im = Image.new('RGB', (s * k, s * k), (10, 10, 11))
    d = ImageDraw.Draw(im)
    c = s * k / 2
    d.ellipse((4, 4, s * k - 4, s * k - 4), fill=(16, 16, 18), outline=(70, 70, 72), width=k * 3)
    n = len(ticks)
    pt = lambda a, r: (c + math.sin(a) * r * c, c - math.cos(a) * r * c)
    if red:
        d.arc((c - 0.9 * c, c - 0.9 * c, c + 0.9 * c, c + 0.9 * c), math.degrees(a0 + (a1 - a0) * red) - 90, math.degrees(a1) - 90, fill=(205, 30, 24), width=int(s * k * 0.03))
    for i in range((n - 1) * 5 + 1):
        a = a0 + (a1 - a0) * i / ((n - 1) * 5)
        d.line([pt(a, 0.82 if i % 5 else 0.74), pt(a, 0.91)], fill=(232, 228, 214), width=k * (3 if i % 5 == 0 else 1))
    f = font(int(s * k * (0.085 if n > 8 else 0.1)))
    for i, t in enumerate(ticks):
        a = a0 + (a1 - a0) * i / (n - 1)
        d.text(pt(a, 0.58), t, font=f, fill=(240, 236, 222), anchor='mm')
    d.text((c, c + 0.30 * c), label, font=font(int(s * k * 0.065)), fill=(226, 196, 80), anchor='mm')
    if sub:
        d.text((c, c + 0.50 * c), sub, font=font(int(s * k * 0.045)), fill=(150, 148, 140), anchor='mm')
    a = a0 + (a1 - a0) * needle
    if not GAME:
        d.polygon([pt(a, 0.86), pt(a + 1.62, 0.05), pt(a + math.pi, 0.2), pt(a - 1.62, 0.05)], fill=(240, 240, 232))
    d.ellipse((c - 0.09 * c, c - 0.09 * c, c + 0.09 * c, c + 0.09 * c), fill=(30, 30, 32), outline=(150, 150, 150), width=k * 2)
    atlas.paste(im.resize((s, s), Image.LANCZOS), (x0, y0))


A = math.radians
dial(0, 0, 512, 'GIRI x 100', ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90', '100', '110', '120'], A(-140), A(140), 0.29, red=0.875, sub='ESFERAIR')
dial(512, 0, 256, 'OLIO kg', ['0', '2', '4', '6', '8', '10'], A(-130), A(130), 0.62)
dial(768, 0, 256, 'ACQUA °C', ['40', '60', '80', '100', '120'], A(-120), A(120), 0.55, red=0.82)
dial(512, 256, 256, 'OLIO °C', ['50', '70', '90', '110', '130'], A(-120), A(120), 0.48)
dial(768, 256, 256, 'BENZINA', ['0', '0.5', '1', '1.5', '2'], A(-110), A(110), 0.66)
atlas.save(os.path.join(OUT, 'gauges.png'), optimize=True)

# ------------------------------------------------------------------ gear gate, intake gauze, leather grain
gate = Image.new('RGB', (256, 256), (196, 198, 200))
gd = ImageDraw.Draw(gate)
for y in range(0, 256, 2):
    gd.line([(0, y), (255, y)], fill=tuple([int(190 + 22 * rng.random())] * 3))
for x in (68, 128, 188):
    gd.rounded_rectangle((x - 9, 52, x + 9, 204), 9, fill=(12, 12, 12))
gd.rounded_rectangle((60, 118, 196, 138), 9, fill=(12, 12, 12))
for t, x, y in (('R', 68, 30), ('2', 128, 30), ('4', 188, 30), ('1', 68, 228), ('3', 128, 228), ('5', 188, 228)):
    gd.text((x, y), t, font=font(26), fill=(25, 25, 25), anchor='mm')
for x, y in ((18, 18), (238, 18), (18, 238), (238, 238)):
    gd.ellipse((x - 8, y - 8, x + 8, y + 8), fill=(110, 112, 116), outline=(40, 40, 40))
gate.save(os.path.join(OUT, 'gate.jpg'), quality=92)

gz = Image.new('RGBA', (256, 256), (160, 162, 166, 0))
g2 = ImageDraw.Draw(gz)
for i in range(-256, 512, 22):
    g2.line([(i, 0), (i + 256, 256)], fill=(178, 180, 184, 255), width=5)
    g2.line([(i, 256), (i + 256, 0)], fill=(148, 150, 155, 255), width=5)
gz.save(os.path.join(OUT, 'gauze.png'), optimize=True)

n = rng.normal(0, 1, (256, 256))
grain = np.asarray(Image.fromarray(((n * 40) + 128).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1)), dtype=float)
save(normal_map((grain - 128) / 128 * 0.0009, 0.0008, 0.0008), 'grain_n.png')
print('textures ->', OUT)
