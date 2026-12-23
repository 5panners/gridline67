# Paints the Brabant BT24's textures (system Python with numpy + Pillow):  python3 bt24_tex.py <out-dir> [race-number]
# The intake gauze, gear gate and leather grain are shared with the Esferair (esf_tex.py); body, tyres and dials are
# painted here. With an empty race number (the game's version) the discs stay blank and the dials have no needles.
import sys, os, math, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bt24_body as B

OUT = sys.argv[1]
NUMBER = sys.argv[2] if len(sys.argv) > 2 else '2'
GAME = NUMBER == ''
subprocess.run([sys.executable, os.path.join(HERE, 'esf_tex.py'), OUT, NUMBER], check=True, stdout=subprocess.DEVNULL)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font = lambda s: ImageFont.truetype(FONT, s)
rng = np.random.default_rng(24)


def save(a, name, q=92):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if name.endswith('.jpg'):
        im.convert('RGB').save(os.path.join(OUT, name), quality=q, subsampling=0)
    else:
        im.save(os.path.join(OUT, name), optimize=True)


def normal_map(h, du, dv, strength=1.0):
    dhdx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * du)
    dhdr = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * dv)
    n = np.dstack([-dhdx * strength, dhdr * strength, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5) * 255


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ bodywork
W, H = 2048, 1024
L = B.Z0 - B.Z1
zs = B.Z0 - (np.arange(W) + 0.5) / W * L
rings = np.array([B.ring(float(z), H) for z in zs])
X = ((rings[:, :-1, 0] + rings[:, 1:, 0]) / 2).T             # (H, W)
Y = ((rings[:, :-1, 1] + rings[:, 1:, 1]) / 2).T
Z = np.broadcast_to(zs, (H, W))
perim = np.hypot(np.diff(rings[:, :, 0], axis=1), np.diff(rings[:, :, 1], axis=1)).sum(1)
DU, DV = L / W, np.median(perim) / H
dv_col = perim / H

GREEN, GOLD, WHITE, INK = np.array([16, 56, 36]), np.array([186, 154, 88]), (236, 233, 222), (14, 14, 14)
col = np.zeros((H, W, 3)) + GREEN
col += rng.normal(0, 0.9, (H, W, 1))
height = np.zeros((H, W))


def paint(a, rgb):
    col[:] = col * (1 - a[..., None]) + np.array(rgb) * a[..., None]


# gold: the centre stripe along the top, flaring over the nose, and the ring round the mouth
flare = np.clip((Z - 1.55) / 0.40, 0, 1)
half = 0.052 + 0.165 * flare ** 2.2
top = smooth(0.0, 0.02, Y - 0.34)
paint((1 - smooth(half - 0.002, half + 0.002, np.abs(X))) * top, GOLD)
paint(smooth(1.945, 1.953, Z), GOLD)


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
    i = int(np.argmin((X[:, j] - px) ** 2 + (Y[:, j] - py) ** 2))
    ru, rv = int(r / DU) + 3, int(r / dv_col[j]) + 3
    i0, i1, j0, j1 = max(0, i - rv), min(H, i + rv + 1), max(0, j - ru), min(W, j + ru + 1)
    jj, ii = np.meshgrid(np.arange(j0, j1) - j, np.arange(i0, i1) - i)
    d = np.hypot(jj * DU, ii * dv_col[j])
    dome = np.clip(1 - (d / r) ** 2, 0, 1)
    height[i0:i1, j0:j1] += 0.0016 * np.sqrt(dome)
    col[i0:i1, j0:j1] *= (1 - 0.3 * np.exp(-((d - r * 1.15) / (r * 0.3)) ** 2))[..., None]
    col[i0:i1, j0:j1] += (dome * 22)[..., None]


for s in (1, -1):
    for y, a, b in ((0.185, 1.62, -0.46), (0.47, -0.40, -0.52)):
        for z in np.arange(b, a, 0.075):
            rivet(float(z), s * B.side_x(y, float(z)), y)
    for z, x in ((1.82, 0.15), (1.50, 0.215), (0.98, 0.19), (0.66, 0.22)):
        rivet(z, s * x, B.top_y(s * x, z), 0.007)
# panel joints: the nose cone, the scuttle, and the lower side panels
groove(Z - 1.262)
groove(Z - 0.020, mask=(Y < 0.5).astype(float))
groove(Y - 0.205, mask=((Z < 1.26) & (Z > -0.50)).astype(float))


def stamp(mask_img, u, v, inside, rgb, ru_w, ru_h, relief=0.0002):
    """flat decal: mask sampled at (u, v) metres from its centre, u right and v up as seen"""
    m = np.asarray(mask_img, dtype=float) / 255
    mh, mw = m.shape
    px = ((u / ru_w + 0.5) * (mw - 1)).astype(int)
    py = ((0.5 - v / ru_h) * (mh - 1)).astype(int)
    ok = inside & (px >= 0) & (px < mw) & (py >= 0) & (py < mh)
    a = np.zeros((H, W))
    a[ok] = m[py[ok], px[ok]]
    paint(a, rgb)
    height[:] += a * relief


def text_mask(text, w=512, h=384):
    f = font(int(h * 0.98))
    box = ImageDraw.Draw(Image.new('L', (8, 8))).textbbox((0, 0), text, font=f)
    t = Image.new('L', (box[2] - box[0] + 8, box[3] - box[1] + 8), 0)
    ImageDraw.Draw(t).text((4 - box[0], 4 - box[1]), text, font=f, fill=255)
    return t.resize((w, h), Image.LANCZOS)


def disc(dx, dy, r, inside):
    paint((1 - smooth(r - 0.003, r + 0.003, np.hypot(dx, dy))) * inside, WHITE)


# number discs: both flanks beside the driver, and on the nose
disc(Z + 0.055, Y - 0.385, 0.165, (np.abs(X) > 0.18).astype(float))
disc(X, Z - 1.585, 0.195, (Y > 0.36).astype(float))
if not GAME:
    num = text_mask(NUMBER)
    nw = 0.10 * len(NUMBER) + 0.02
    stamp(num, -(Z + 0.055), Y - 0.385, X > 0.18, INK, nw, 0.19)
    stamp(num, (Z + 0.055), Y - 0.385, X < -0.18, INK, nw, 0.19)
    stamp(num, X, -(Z - 1.585), Y > 0.36, INK, nw, 0.22)
# name plates ahead of the discs
plate = Image.new('L', (512, 96), 255)
name = text_mask('BRABANT', 476, 68)
for s in (1, -1):
    side = (s * X > 0.18)
    u = -s * (Z - 0.44)
    stamp(plate, u, Y - 0.465, side, WHITE, 0.36, 0.072)
    stamp(name, u, Y - 0.465, side, INK, 0.336, 0.052)
# own nose badge: a dark roundel with a gold ring and lettering
def circle(d=256, inset=4):
    im = Image.new('L', (d, d), 0)
    ImageDraw.Draw(im).ellipse((inset, inset, d - inset, d - inset), fill=255)
    return im


word = Image.new('L', (256, 256), 0)
word.paste(text_mask('RIPLEY', 190, 46), (33, 70))
word.paste(text_mask('BT24', 130, 52), (63, 135))
top_in = (Y > 0.35).astype(bool)
stamp(circle(), X, -(Z - 1.885), top_in, GOLD, 0.105, 0.105)
stamp(circle(inset=20), X, -(Z - 1.885), top_in, INK, 0.105, 0.105)
stamp(word, X, -(Z - 1.885), top_in, (214, 196, 110), 0.105, 0.105)
# the small round duct on the driver's right of the nose, and the slot on the stripe
d = np.hypot((X + 0.165) / 1.0, (Z - 1.30) / 1.7)
paint((1 - smooth(0.030, 0.034, d)) * (Y > 0.38), (120, 124, 122))
paint((1 - smooth(0.022, 0.026, d)) * (Y > 0.38), (5, 6, 6))
height -= (1 - smooth(0.022, 0.030, d)) * (Y > 0.38) * 0.002
slot = (1 - smooth(0.040, 0.044, np.abs(X))) * (1 - smooth(0.010, 0.013, np.abs(Z - 1.06))) * (Y > 0.4)
paint(slot, (8, 8, 7))
height -= slot * 0.0014
# road film low down
film = smooth(0.27, 0.13, Y) * (0.5 + 0.5 * rng.random((H, W)))
col = col * (1 - 0.18 * film[..., None]) + np.array([70, 52, 40]) * 0.18 * film[..., None]
save(col, 'body_col.jpg', 93)
hb = height
for ax in (0, 1):
    hb = 0.25 * np.roll(hb, 1, ax) + 0.5 * hb + 0.25 * np.roll(hb, -1, ax)
save(normal_map(hb, DU, DV, 0.9), 'body_n.png')

# ------------------------------------------------------------------ tyres: zig-zag tread blocks of the period
TW, TH = 2048, 256
tc = np.zeros((TH, TW, 3)) + 18 + rng.normal(0, 2.0, (TH, TW, 1))
th = np.zeros((TH, TW))
vv = ((np.arange(TH) + 0.5) / TH)[:, None]
uu = ((np.arange(TW) + 0.5) / TW)[None, :]
tread = smooth(0.29, 0.31, vv) * (1 - smooth(0.69, 0.71, vv))
tc += (7 * tread * np.ones((TH, TW)))[..., None]
zig = 0.012 * (2 * np.abs((uu * 90) % 1 - 0.5) - 0.5)
for g in (0.345, 0.415, 0.50, 0.585, 0.655):
    m = 1 - smooth(0.005, 0.010, np.abs(vv - g - zig * 2))
    th -= 0.0035 * m
    tc *= 1 - 0.65 * m[..., None]
cross = (1 - smooth(0.06, 0.12, np.abs((uu * 90 + (vv - 0.5) * 9) % 1 - 0.5))) * tread
th -= 0.0018 * cross
tc *= 1 - 0.4 * cross[..., None]
lettering = Image.new('L', (TW, TH), 0)
for row in (0.155, 0.845):
    strip = Image.new('L', (TW, 40), 0)
    sd = ImageDraw.Draw(strip)
    for k in range(2):
        sd.text((k * TW // 2 + 130, 0), 'G R I P M A X X', font=font(34), fill=170)
        sd.text((k * TW // 2 + 690, 7), 'R A C I N G', font=font(22), fill=110)
    if row < 0.5:
        strip = strip.transpose(Image.FLIP_TOP_BOTTOM)
    lettering.paste(strip, (0, int(row * TH) - 20))
lm = np.asarray(lettering, dtype=float)[..., None] / 255
tc = tc * (1 - lm) + np.array([214, 210, 200]) * lm
th += lm[..., 0] * 0.001
for r in (0.085, 0.245, 0.755, 0.915):
    m = (1 - smooth(0.003, 0.008, np.abs(vv - r))) * np.ones((TH, TW))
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
        d.arc((0.1 * c, 0.1 * c, 1.9 * c, 1.9 * c), math.degrees(a0 + (a1 - a0) * red) - 90, math.degrees(a1) - 90, fill=(205, 30, 24), width=int(s * k * 0.03))
    for i in range((n - 1) * 5 + 1):
        a = a0 + (a1 - a0) * i / ((n - 1) * 5)
        d.line([pt(a, 0.82 if i % 5 else 0.74), pt(a, 0.91)], fill=(232, 228, 214), width=k * (3 if i % 5 == 0 else 1))
    f = font(int(s * k * (0.085 if n > 8 else 0.1)))
    for i, t in enumerate(ticks):
        d.text(pt(a0 + (a1 - a0) * i / (n - 1), 0.58), t, font=f, fill=(240, 236, 222), anchor='mm')
    d.text((c, c + 0.30 * c), label, font=font(int(s * k * 0.065)), fill=(232, 228, 214), anchor='mm')
    if sub:
        d.text((c, c + 0.50 * c), sub, font=font(int(s * k * 0.045)), fill=(150, 148, 140), anchor='mm')
    if not GAME:
        a = a0 + (a1 - a0) * needle
        d.polygon([pt(a, 0.86), pt(a + 1.62, 0.05), pt(a + math.pi, 0.2), pt(a - 1.62, 0.05)], fill=(240, 240, 232))
    d.ellipse((c - 0.09 * c, c - 0.09 * c, c + 0.09 * c, c + 0.09 * c), fill=(30, 30, 32), outline=(150, 150, 150), width=k * 2)
    atlas.paste(im.resize((s, s), Image.LANCZOS), (x0, y0))


A = math.radians
dial(0, 0, 512, 'RPM x 100', ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90', '100'], A(-140), A(140), 0.3, red=0.85, sub='RIPLEY')
dial(512, 0, 256, 'OIL PSI', ['0', '20', '40', '60', '80', '100'], A(-130), A(130), 0.62)
dial(768, 0, 256, 'WATER °C', ['40', '60', '80', '100', '120'], A(-120), A(120), 0.55, red=0.82)
dial(512, 256, 256, 'OIL °C', ['50', '70', '90', '110', '130'], A(-120), A(120), 0.48)
dial(768, 256, 256, 'FUEL', ['0', '¼', '½', '¾', 'F'], A(-110), A(110), 0.66)
atlas.save(os.path.join(OUT, 'gauges.png'), optimize=True)
print('textures ->', OUT)
