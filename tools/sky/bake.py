"""Fair-weather cumulus for the game's sky, ray-marched once and shipped as a picture (src/assets/sky.webp).
A 25.6 km tile of cloud is grown from noise on a 3-D grid, lit by the sun through its own shadow, and seen from the
ground in every direction from the horizon up. Rows go from the zenith (top) to the horizon (bottom), columns once round;
the sun stands at column 0. RGB is the finished sky without the sun's disc.   python bake.py <out.webp> [width] [seed]"""
import sys, numpy as np
from multiprocessing import Pool
from scipy.ndimage import map_coordinates, zoom
from PIL import Image
out = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 4096; H = W // 4; seed = int(sys.argv[3]) if len(sys.argv) > 3 else 5
N, NZ, CELL, BASE = 640, 44, 40.0, 1150.0            # grid, metres per cell, cloud base
SUN_EL = np.radians(51)
rng = np.random.default_rng(seed)

def noise(n, nz, f):                                  # periodic smooth noise, f lumps across the tile
    fz = max(2, round(f * nz / n)); g = rng.random((f, f, fz + 1)).astype(np.float32)
    x = np.arange(n) / n * f; z = np.linspace(0, fz - 0.001, nz); s = lambda u: u * u * (3 - 2 * u)
    i = x.astype(int); u = s(x - i); k = z.astype(int); w = s(z - k); i1 = (i + 1) % f
    a = g[i][:, :, :] * (1 - u)[:, None, None] + g[i1][:, :, :] * u[:, None, None]
    b = a[:, i] * (1 - u)[None, :, None] + a[:, i1] * u[None, :, None]
    return b[:, :, k] * (1 - w) + b[:, :, k + 1] * w

z = np.linspace(0, 1, NZ)[None, None, :]
where = 0.5 * noise(N, NZ, 10)[:, :, :1] + 0.5 * noise(N, NZ, 23)[:, :, :1]     # which parts of the sky have cloud
where = (where - where.min()) / (where.max() - where.min())
lump = sum(a * noise(N, NZ, f) for a, f in ((0.42, 22), (0.27, 47), (0.18, 101), (0.13, 211), (0.09, 317)))
lump = (lump - lump.mean()) / lump.std()
gx = np.minimum(np.arange(N), N - np.arange(N)) * CELL; near = np.hypot(gx[:, None], gx[None, :])[:, :, None]
sx = BASE / np.tan(SUN_EL) / CELL; ax = np.abs(np.arange(N) - sx); ax = np.minimum(ax, N - ax) * CELL; sun = np.hypot(ax[:, None], gx[None, :])[:, :, None]
where = where - 0.16 * np.exp(-(near / 1900) ** 2) - 0.5 * np.exp(-(sun / 900) ** 2)                              # open sky overhead
top = np.clip((where - 0.62) / 0.32, 0, 1) ** 0.75                               # how tall each cloud grows
shape = top * 1.55 - z * 1.15 + 0.30 * lump * (0.35 + 0.65 * np.minimum(1, z * 5)) - 0.16
dens = np.clip(shape * 2.3, 0, 1) * np.clip(z * 14, 0, 1)                      # flat, crisp bases
dens = dens.astype(np.float32)
# light reaching each cell: march the shadow down through the slab, a layer at a time, shifted towards the sun
dz = 1.0; shift = 1 / np.tan(SUN_EL); T = np.ones((N, N), np.float32); light = np.ones_like(dens); K = 0.019 * CELL / np.sin(SUN_EL)
for k in range(NZ - 1, -1, -1):
    T = map_coordinates(T, np.meshgrid(np.arange(N) + shift, np.arange(N), indexing='ij'), order=1, mode='grid-wrap')
    light[:, :, k] = T; T = T * np.exp(-dens[:, :, k] * K)

def rows(js):
    az = (np.arange(W) + 0.5) / W * 2 * np.pi; res = []
    for j in js:
        el = (1 - (j + 0.5) / H) ** 1.35 * np.pi / 2                             # finer steps near the horizon
        d = np.stack([np.cos(el) * np.cos(az), np.cos(el) * np.sin(az), np.full(W, np.sin(el))])
        cosu = np.clip(d[0] * np.cos(SUN_EL) + d[2] * np.sin(SUN_EL), 0, 1); y = np.sin(el)
        zen, hor = np.array([.085, .205, .50]), np.array([.46, .60, .76])
        sky = hor[:, None] + (zen - hor)[:, None] * y ** 0.48
        sky = sky + np.array([1., .88, .66])[:, None] * (0.20 * cosu ** 9 + 0.35 * cosu ** 90)
        t0 = BASE / max(y, .012); steps = 80 if y > .1 else 420; jit = np.random.default_rng(j).random(W); t1 = (BASE + NZ * CELL) / max(y, .012); dt = (t1 - t0) / steps
        tr = np.ones(W); acc = np.zeros(W); amb = np.zeros(W)
        for s in range(steps):
            t = t0 + (s + jit) * dt; p = [d[0] * t / CELL, d[1] * t / CELL, (y * t - BASE) / CELL]
            q = map_coordinates(dens, p, order=1, mode='grid-wrap'); m = q > .01
            if not m.any(): continue
            L = map_coordinates(light, p, order=1, mode='grid-wrap'); a = 1 - np.exp(-q * .030 * dt); powder = 1 - .55 * np.exp(-q * 5)
            acc += tr * a * L * powder; amb += tr * a * (.35 + .65 * p[2] / NZ); tr *= 1 - a
        ph = 0.86 + 0.9 * cosu ** 6
        c = np.array([1.30, 1.22, 1.10])[:, None] * acc * ph + np.array([.62, .70, .82])[:, None] * amb
        far = np.exp(-t0 / 16000.); c = c * far + (sky + .06) * (1 - tr) * (1 - far)     # distance haze
        col = sky * tr + c
        haze = np.exp(-y * 13) * .62; col = col * (1 - haze) + np.array([.60, .69, .78])[:, None] * haze
        res.append(col.T)
    return np.stack(res)

if __name__ == '__main__':
    with Pool(4) as p: img = np.concatenate(p.map(rows, np.array_split(np.arange(H), 32)))
    img = np.clip(img / 1.45, 0, 1); s = np.where(img < .0031308, img * 12.92, 1.055 * img ** (1 / 2.4) - .055)     # stored at 1/1.45 so bright cloud survives
    Image.fromarray((s * 255 + .5).astype(np.uint8)).save(out, quality=88, method=6); print(img.shape, 'cloud cover', float((top > .05).mean()))
