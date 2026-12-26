// Minimal, allocation-light 3D math for the simulation core (independent of three.js).
export class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  addScaled(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  scale(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  len() { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  normalize() { const l = this.len() || 1; return this.scale(1 / l); }
  crossVectors(a, b) {
    const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x;
    this.x = x; this.y = y; this.z = z; return this;
  }
}

// Quaternion (w, x, y, z), body -> world rotation.
export class Quat {
  constructor(w = 1, x = 0, y = 0, z = 0) { this.w = w; this.x = x; this.y = y; this.z = z; }
  setAxisAngle(ax, ay, az, a) {
    const s = Math.sin(a / 2); this.w = Math.cos(a / 2); this.x = ax * s; this.y = ay * s; this.z = az * s; return this;
  }
  normalize() {
    const l = Math.hypot(this.w, this.x, this.y, this.z) || 1;
    this.w /= l; this.x /= l; this.y /= l; this.z /= l; return this;
  }
  // rotate body vector v into world: out = q v q*
  rotate(v, out) {
    const { w, x, y, z } = this;
    const ix = w * v.x + y * v.z - z * v.y;
    const iy = w * v.y + z * v.x - x * v.z;
    const iz = w * v.z + x * v.y - y * v.x;
    const iw = -x * v.x - y * v.y - z * v.z;
    out.x = ix * w + iw * -x + iy * -z - iz * -y;
    out.y = iy * w + iw * -y + iz * -x - ix * -z;
    out.z = iz * w + iw * -z + ix * -y - iy * -x;
    return out;
  }
  // rotate world vector into body: out = q* v q
  invRotate(v, out) {
    const w = this.w, x = -this.x, y = -this.y, z = -this.z;
    const ix = w * v.x + y * v.z - z * v.y;
    const iy = w * v.y + z * v.x - x * v.z;
    const iz = w * v.z + x * v.y - y * v.x;
    const iw = -x * v.x - y * v.y - z * v.z;
    out.x = ix * w + iw * -x + iy * -z - iz * -y;
    out.y = iy * w + iw * -y + iz * -x - ix * -z;
    out.z = iz * w + iw * -z + ix * -y - iy * -x;
    return out;
  }
  // integrate body-frame angular velocity w over dt
  integrateBody(wx, wy, wz, dt) {
    const { w, x, y, z } = this, h = 0.5 * dt;
    // q' = q * (0, w_body) / 2
    this.w = w + h * (-x * wx - y * wy - z * wz);
    this.x = x + h * (w * wx + y * wz - z * wy);
    this.y = y + h * (w * wy + z * wx - x * wz);
    this.z = z + h * (w * wz + x * wy - y * wx);
    return this.normalize();
  }
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// piecewise-linear table lookup: table = [[x0,y0],[x1,y1],...]
export function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  const n = table.length - 1;
  if (x >= table[n][0]) return table[n][1];
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (table[m][0] <= x) lo = m; else hi = m; }
  const a = table[lo], b = table[hi];
  return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
}

// Deterministic value noise (1D/2D) for surfaces & terrain
export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
export function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
// The lattice values are asked for thousands of times a frame by the tyres, nearly always the same few: remember them
const N2 = 1 << 14, kx = new Int32Array(N2).fill(0x7fffffff), ky = new Int32Array(N2), kv = new Float64Array(N2);
function lat2(i, j) {
  const h = (i * 73 + j * 1997) & (N2 - 1); if (kx[h] === i && ky[h] === j) return kv[h];
  kx[h] = i; ky[h] = j; return kv[h] = hash2(i, j);
}
const N1 = 1 << 12, k1 = new Int32Array(N1).fill(0x7fffffff), v1 = new Float64Array(N1);
function lat1(i) { const h = i & (N1 - 1); if (k1[h] === i) return v1[h]; k1[h] = i; return v1[h] = hash1(i); }
export function noise1(x) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(lat1(i), lat1(i + 1), u) * 2 - 1;
}
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = lat2(ix, iy), b = lat2(ix + 1, iy), c = lat2(ix, iy + 1), d = lat2(ix + 1, iy + 1);
  return (lerp(lerp(a, b, ux), lerp(c, d, ux), uy)) * 2 - 1;
}
