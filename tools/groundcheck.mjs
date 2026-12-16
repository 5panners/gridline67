// verifies the ground mesh (same construction as render/environment.js buildGround) stays below the road everywhere
import tdef from '../src/data/tracks/silverstone1967.js';
import { Track } from '../src/sim/track.js';
const track = new Track(tdef);
for (const seg of [170, 210, 260]) {
  const size = 3600, c = size / seg, n = seg + 1, Y = new Float64Array(n * n), loc = {}, reach = track.boundary + 11;
  for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
    const x = -size / 2 + ix * c, z = -size / 2 + iy * c;
    track.locate(x, z, -1, loc);
    let y = track.terrain(x, z); const at = Math.abs(loc.t);
    const road = Math.min(track.heightAtST(loc.s, -track.half, x, z), track.heightAtST(loc.s, track.half, x, z), track.heightAtST(loc.s, 0, x, z)) - 0.8;
    if (at < reach) y = Math.min(road, track.heightAtST(loc.s, loc.t, x, z) - 0.6);
    else if (at < reach + 25) { const u = (at - reach) / 25; y = Math.min(road, track.heightAtST(loc.s, loc.t, x, z) - 0.6) * (1 - u) + y * u; }
    Y[iy * n + ix] = y;
  }
  const groundAt = (x, z) => {
    const fx = (x + size / 2) / c, fz = (z + size / 2) / c, ix = Math.floor(fx), iy = Math.floor(fz), u = fx - ix, v = fz - iy;
    const a = Y[iy * n + ix], b = Y[(iy + 1) * n + ix], d = Y[iy * n + ix + 1], e = Y[(iy + 1) * n + ix + 1];
    return u + v <= 1 ? a + (d - a) * u + (b - a) * v : e + (b - e) * (1 - u) + (d - e) * (1 - v);
  };
  let worst = -1e9, where = null, bad = 0;
  for (let s = 0; s < track.length; s += 1) for (let t = -track.half; t <= track.half; t += 1.5) {
    const p = track.pointAt(s, t, {}), ry = track.heightAtST(s, t, p.x, p.z), gy = groundAt(p.x, p.z);
    const d = gy - ry; if (d > -0.05) bad++; if (d > worst) { worst = d; where = [s, t]; }
  }
  console.log('seg', seg, 'worst ground-minus-road', worst.toFixed(2), 'at', where, 'points above road', bad);
}
