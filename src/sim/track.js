// Track builder: turns a curvature program into a closed centreline with elevation,
// provides fast surface queries for the physics, and computes an AI racing line.
import { clamp, smoothstep, noise1, noise2 } from './vec.js';

export const SURF = { TARMAC: 0, GRASS: 1, CONCRETE: 2, BANK: 3 };
// grip multiplier, rolling resistance coefficient, roughness amplitude (m)
export const SURF_PROPS = [
  { grip: 1.0, roll: 0.0, rough: 0.0 },
  { grip: 0.55, roll: 0.06, rough: 0.012 },
  { grip: 0.93, roll: 0.0, rough: 0.001 },
  { grip: 0.45, roll: 0.10, rough: 0.02 },
];

const DS = 1.0; // sample spacing (m)

function buildCurvature(def, lens) {
  // returns function arrays: for a total program, list of [sStart, sEnd, k] constant pieces with ramps
  const T = def.transition;
  const pieces = []; let s = 0;
  def.segments.forEach((seg, i) => {
    if (seg.angle === undefined) { const L = lens[i]; pieces.push({ s0: s, s1: s + L, k: 0, i }); s += L; }
    else {
      const k = Math.sign(seg.angle) / seg.radius;
      const L = Math.abs(seg.angle) * Math.PI / 180 * seg.radius; // arc length incl. transitions
      pieces.push({ s0: s, s1: s + L, k, i, name: seg.name, angle: seg.angle }); s += L;
    }
  });
  const total = s;
  // curvature with linear ramps of length T centred on each arc boundary (preserves turning angle)
  const kAt = (x) => {
    let k = 0;
    for (const p of pieces) {
      if (p.k === 0) continue;
      const a = p.s0, b = p.s1;
      if (x < a - T / 2 || x > b + T / 2) continue;
      const up = clamp((x - (a - T / 2)) / T, 0, 1);
      const dn = clamp(((b + T / 2) - x) / T, 0, 1);
      k += p.k * Math.min(up, dn);
    }
    return k;
  };
  return { pieces, total, kAt };
}

function integrate(def, lens, step = 0.5) {
  const { total, kAt, pieces } = buildCurvature(def, lens);
  let x = 0, z = 0, h = 0, s = 0;
  const n = Math.ceil(total / step);
  const st = total / n;
  for (let i = 0; i < n; i++) {
    const km = kAt(s + st / 2);
    const hm = h + km * st / 2;
    x += Math.cos(hm) * st; z += Math.sin(hm) * st;
    h += km * st; s += st;
  }
  return { x, z, h, total, pieces, kAt };
}

export class Track {
  constructor(def) {
    this.def = def;
    this.width = def.width;
    this.half = def.width / 2;
    // --- closure: adjust straights so loop closes with requested length
    const lens = def.segments.map(s => s.len || 0);
    const adj = def.adjustable;
    const err = (L) => { const r = integrate(def, L); return [r.x, r.z, r.total - def.length]; };
    for (let it = 0; it < 30; it++) {
      const e = err(lens);
      if (Math.hypot(e[0], e[1], e[2]) < 1e-4) break;
      // Jacobian by finite differences, min-norm least squares (J^T (J J^T)^-1 e)
      const J = [[], [], []];
      for (const j of adj) {
        const L2 = lens.slice(); L2[j] += 1;
        const e2 = err(L2);
        for (let r = 0; r < 3; r++) J[r].push(e2[r] - e[r]);
      }
      const JJt = [[0,0,0],[0,0,0],[0,0,0]];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < adj.length; c++) JJt[a][b] += J[a][c] * J[b][c];
      const y = solve3(JJt, e);
      adj.forEach((j, c) => { lens[j] -= J[0][c] * y[0] + J[1][c] * y[1] + J[2][c] * y[2]; });
    }
    this.segLens = lens;
    const prog = buildCurvature(def, lens);
    this.length = prog.total;
    // --- sample the centreline
    const n = Math.round(this.length / DS);
    this.n = n; this.ds = this.length / n;
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.y = new Float64Array(n);
    this.hd = new Float64Array(n); this.k = new Float64Array(n);
    this.rx = new Float64Array(n); this.rz = new Float64Array(n);
    let x = 0, z = 0, h = 0;
    const sub = 4, st = this.ds / sub;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      this.x[i] = x; this.z[i] = z; this.hd[i] = h; this.k[i] = prog.kAt(s);
      this.rx[i] = -Math.sin(h); this.rz[i] = Math.cos(h);
      for (let j = 0; j < sub; j++) {
        const km = prog.kAt(s + (j + 0.5) * st);
        const hm = h + km * st / 2;
        x += Math.cos(hm) * st; z += Math.sin(hm) * st; h += km * st;
      }
    }
    // distribute tiny closure residual
    const ex = x - this.x[0], ez = z - this.z[0];
    for (let i = 0; i < n; i++) { this.x[i] -= ex * i / n; this.z[i] -= ez * i / n; }
    // centre the circuit on the origin
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += this.x[i]; cz += this.z[i]; }
    cx /= n; cz /= n; for (let i = 0; i < n; i++) { this.x[i] -= cx; this.z[i] -= cz; }
    // elevation: the road follows a gentle global terrain (Silverstone plateau), smoothed along s
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) raw[i] = this.terrain(this.x[i], this.z[i]);
    const win = 40;
    for (let i = 0; i < n; i++) { let a = 0; for (let j = -win; j <= win; j++) a += raw[(i + j + n) % n]; this.y[i] = a / (2 * win + 1); }
    // corners and sectors
    this.corners = [];
    for (const p of prog.pieces) if (p.name) this.corners.push({ name: p.name, s0: p.s0, s1: p.s1, apex: (p.s0 + p.s1) / 2, dir: Math.sign(p.k), angle: p.angle, radius: 1 / Math.abs(p.k) });
    this.sectorS = def.sectors.map(sc => this.corner(sc.after).s1 + sc.extra);
    // coarse grid index for global nearest search
    this.boundary = def.boundary;
    this.pitSide = def.pitSide;
    this.pitBefore = def.pitBefore; this.pitAfter = def.pitAfter;
    this.computeRacingLine();
    this.buildBarriers();
  }

  corner(name) { return this.corners.find(c => c.name === name); }
  wrapS(s) { const L = this.length; return ((s % L) + L) % L; }
  idx(s) { return Math.floor(this.wrapS(s) / this.ds) % this.n; }

  // Centreline frame at arc length s (linear interpolation)
  frameAt(s, out = {}) {
    s = this.wrapS(s);
    const f = s / this.ds, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    out.x = this.x[i] + (this.x[j] - this.x[i]) * u;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * u;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * u;
    let dh = this.hd[j] - this.hd[i]; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
    out.h = this.hd[i] + dh * u;
    out.rx = -Math.sin(out.h); out.rz = Math.cos(out.h);
    out.k = this.k[i] + (this.k[j] - this.k[i]) * u;
    return out;
  }
  pointAt(s, t, out = {}) {
    const f = this.frameAt(s, out);
    out.x = f.x + f.rx * t; out.z = f.z + f.rz * t;
    out.y = this.heightAtST(s, t, out.x, out.z);
    return out;
  }

  // Nearest centreline position for a world point. hint: last known sample index (or -1)
  // starting grid, 4-3-4 rows behind the line (row pitch 11 m, staggered), pole on the inside of Copse
  // Starting grid: rows of three (up to 7 rows for 21 cars), 4.5 m between cars and 15 m between rows, the middle car
  // of each row 4 m further back so nobody launches wheel to wheel. Pole is on the inside of Copse. The back row is
  // ~104 m behind the line, well inside the 170 m straight.
  gridSlot(i) {
    const row = Math.floor(i / 3), k = i % 3;
    return { s: this.length - 10 - row * 15 - (k === 1 ? 4 : 0), t: [4.5, 0, -4.5][k] };
  }

  // Straw-bale walls (solid for the physics, drawn from the same list): outside of every corner, at the
  // apexes, and around the footbridge piers. Each: s0..s1 along the track, centre offset t, height h (m).
  buildBarriers() {
    const B = this.boundary, half = this.half, list = [];
    for (const c of this.corners) {
      list.push({ s0: c.s0 - 30, s1: c.s1 + 60, t: -c.dir * (B - 2.4), h: 0.9, layers: 2 });
      list.push({ s0: c.apex - 25, s1: c.apex + 25, t: c.dir * (half + 2.0), h: 0.45, layers: 1 });
    }
    list.push({ s0: 114, s1: 126, t: -(half + 3.2), h: 1.35, layers: 3 }, { s0: 114, s1: 126, t: half + 3.2, h: 1.35, layers: 3 });
    // perimeter fence (chestnut paling at B-1 with hoardings just inside it): one continuous wall each side,
    // its contact face 0.25 m inside b.t, i.e. on the front of the hoardings. Open along the pit road.
    for (const side of [-1, 1]) {
      const t = side * (B - 1.35 + 0.1);
      if (side === this.pitSide) list.push({ s0: this.pitAfter, s1: this.length - this.pitBefore, t, h: 1.2, fence: true });
      else list.push({ s0: 0, s1: this.length, t, h: 1.2, fence: true });
    }
    this.barriers = list;
    // solid buildings at the roadside, as (s, t) rectangles: the pit counter and garage block. Hit from any side,
    // their faces push only horizontally; the outer brickwork crumbles under a hard hit (car.js)
    const ps = this.pitSide, tIn = ps * (21.5 - 0.37), tOut = ps * 29;
    this.blocks = [{ s0: this.length - this.pitBefore, s1: this.length + this.pitAfter, t0: Math.min(tIn, tOut), t1: Math.max(tIn, tOut), h: 3.4 }];
    // 10 m bins for fast lookup
    const nb = Math.ceil(this.length / 10); this.barrierBins = Array.from({ length: nb }, () => []);
    for (const b of list) for (let s = Math.floor(b.s0 / 10) * 10; s <= b.s1 + 10; s += 10) {
      const k = Math.floor(this.wrapS(s) / 10) % nb; if (!this.barrierBins[k].includes(b)) this.barrierBins[k].push(b);
    }
  }
  barriersAt(s) { return this.barrierBins[Math.floor(this.wrapS(s) / 10) % this.barrierBins.length]; }
  // is s inside [s0, s1] (with wrap-around)?
  inSpan(s, s0, s1) { const L = this.length; let d = this.wrapS(s - s0); return d <= s1 - s0; }

  locate(px, pz, hint, out) {
    const n = this.n;
    let best = hint;
    if (best < 0 || best >= n) {
      let bd = Infinity;
      for (let i = 0; i < n; i += 4) { const dx = this.x[i] - px, dz = this.z[i] - pz, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
    }
    const X = this.x, Z = this.z;
    let bd = (X[best] - px) ** 2 + (Z[best] - pz) ** 2;
    for (let iter = 0; iter < 200; iter++) {
      const a = best + 1 === n ? 0 : best + 1, b = best === 0 ? n - 1 : best - 1;
      const da = (X[a] - px) ** 2 + (Z[a] - pz) ** 2, db = (X[b] - px) ** 2 + (Z[b] - pz) ** 2;
      if (da < bd) { best = a; bd = da; } else if (db < bd) { best = b; bd = db; } else break;
    }
    // project onto local tangent
    const h = this.hd[best];
    const tx = Math.cos(h), tz = Math.sin(h);
    const dx = px - this.x[best], dz = pz - this.z[best];
    const along = dx * tx + dz * tz;
    out.idx = best;
    out.s = this.wrapS(best * this.ds + along);
    out.t = dx * this.rx[best] + dz * this.rz[best];
    return out;
  }

  boundaryAt(s, side) {
    // distance from centreline to the earth bank / wall on given side (+1 right, -1 left)
    const L = this.length;
    if (side === this.pitSide && this.inPits(s)) return 21.5; // pit buildings
    return this.boundary;
  }

  inPits(s) { return s > this.length - this.pitBefore || s < this.pitAfter; }

  // Global smooth terrain height (m) — gentle undulation of the airfield plateau
  terrain(x, z) {
    const e = this.def.elevation;
    return e[0].amp * noise2(x / 900 + e[0].phase, z / 900) + e[1].amp * noise2(x / 320 + e[1].phase, z / 320 + 7.1) + e[2].amp * noise2(x / 90, z / 90 + 3.3);
  }

  // Earth bank cross-section beyond the boundary: rise, crest for spectators, fall away
  bankProfile(a, side, s) {
    if (a <= 0) return 0;
    if (side === this.pitSide && this.inPits(s)) return 0;   // pit counter & garages: solid blocks (this.blocks), not a ground step
    if (a < 2.2) return a * 1.1;
    if (a < 5.5) return 2.42;
    if (a < 10) return 2.42 * (1 - smoothstep(5.5, 10, a));
    return 0;
  }

  centreHeight(s) {
    const f = this.wrapS(s) / this.ds, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    return this.y[i] + (this.y[j] - this.y[i]) * u;
  }

  // Height of the ground at track coords (s,t) with world x,z for noise
  heightAtST(s, t, x, z) {
    const yc = this.centreHeight(s);
    const at = Math.abs(t), half = this.half;
    if (at <= half) {
      return yc - this.def.crown * at + 0.0035 * noise1(s * 0.31) + 0.0015 * noise2(s * 1.3, t * 0.8);
    }
    const yEdge = yc - this.def.crown * half - 0.03;
    const far = this.terrain(x, z);
    let y = yEdge + (far - yEdge) * smoothstep(half + 2, half + 55, at);
    y += 0.025 * noise2(x * 0.6, z * 0.6) * smoothstep(half, half + 2, at);
    const side = t >= 0 ? 1 : -1;
    const B = this.boundaryAt(s, side);
    if (at > B) y += this.bankProfile(at - B, side, s);
    return y;
  }

  surfaceType(s, t) {
    const at = Math.abs(t);
    if (at <= this.half) return SURF.TARMAC;
    if (Math.sign(t) === this.pitSide && at < 20.5 && this.inPits(s)) return SURF.CONCRETE;
    if (at > this.boundaryAt(s, t >= 0 ? 1 : -1)) return SURF.BANK;
    return SURF.GRASS;
  }

  // Full surface query used by the tyre model. out: {y, nx, ny, nz, surf, idx, s, t}
  surface(px, pz, hint, out) {
    this.locate(px, pz, hint, out);
    const s = out.s, t = out.t;
    // derivatives in s and t
    const e = 0.25;
    const h0 = this.heightAtST(s, t, px, pz);
    const ht = this.heightAtST(s, t + e, px + this.rx[out.idx] * e, pz + this.rz[out.idx] * e);
    const tx = Math.cos(this.hd[out.idx]), tz = Math.sin(this.hd[out.idx]);
    const hs = this.heightAtST(s + e, t, px + tx * e, pz + tz * e);
    const dYds = (hs - h0) / e, dYdt = (ht - h0) / e;
    // tangent vectors: Ts = (tx, dYds, tz), Tt = (rx, dYdt, rz); normal = Tt x Ts (points up)
    const rx = this.rx[out.idx], rz = this.rz[out.idx];
    let nx = dYdt * tz - rz * dYds, ny = rz * tx - rx * tz, nz = rx * dYds - dYdt * tx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz);
    out.y = h0; out.nx = nx / l; out.ny = ny / l; out.nz = nz / l;
    out.surf = this.surfaceType(s, t);
    return out;
  }

  // ---------------------------------------------------------------- racing line
  computeRacingLine() {
    const step = 4, m = Math.round(this.length / step), st = this.length / m;
    const cx = new Float64Array(m), cz = new Float64Array(m), rx = new Float64Array(m), rz = new Float64Array(m);
    const f = {};
    for (let i = 0; i < m; i++) { this.frameAt(i * st, f); cx[i] = f.x; cz[i] = f.z; rx[i] = f.rx; rz[i] = f.rz; }
    const lim = this.half - 1.25;
    const o = new Float64Array(m);
    // Minimum-curvature line: Gauss-Seidel on the biharmonic (sum of squared second differences)
    // energy, constrained to the usable track width. Mild membrane term keeps it well-conditioned.
    const px = (i) => cx[i] + rx[i] * o[i], pz = (i) => cz[i] + rz[i] * o[i];
    for (let it = 0; it < 9000; it++) {
      for (let i = 0; i < m; i++) {
        const a1 = (i - 1 + m) % m, b1 = (i + 1) % m, a2 = (i - 2 + m) % m, b2 = (i + 2) % m;
        const tx = (4 * (px(a1) + px(b1)) - (px(a2) + px(b2))) / 6;
        const tz = (4 * (pz(a1) + pz(b1)) - (pz(a2) + pz(b2))) / 6;
        const mx = (px(a1) + px(b1)) / 2, mz = (pz(a1) + pz(b1)) / 2;
        const gx = 0.97 * tx + 0.03 * mx, gz = 0.97 * tz + 0.03 * mz;
        const target = (gx - cx[i]) * rx[i] + (gz - cz[i]) * rz[i];
        o[i] = clamp(o[i] + (target - o[i]) * 0.9, -lim, lim);
      }
    }
    // curvature of line
    const lx = new Float64Array(m), lz = new Float64Array(m);
    for (let i = 0; i < m; i++) { lx[i] = cx[i] + rx[i] * o[i]; lz[i] = cz[i] + rz[i] * o[i]; }
    let k = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const a = (i - 2 + m) % m, b = (i + 2) % m;
      const ax = lx[i] - lx[a], az = lz[i] - lz[a], bx = lx[b] - lx[i], bz = lz[b] - lz[i];
      const cr = ax * bz - az * bx;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), lc = Math.hypot(lx[b] - lx[a], lz[b] - lz[a]);
      k[i] = 2 * cr / (la * lb * lc);
    }
    const k2 = new Float64Array(m);
    for (let i = 0; i < m; i++) { let acc = 0; for (let j = -2; j <= 2; j++) acc += k[(i + j + m) % m]; k2[i] = acc / 5; }
    // arc length along line
    const ls = new Float64Array(m); let acc = 0;
    for (let i = 0; i < m; i++) { ls[i] = acc; const b = (i + 1) % m; acc += Math.hypot(lx[b] - lx[i], lz[b] - lz[i]); }
    this.line = { m, st, off: o, k: k2, x: lx, z: lz, ls, length: acc };
  }
  lineOffset(s) {
    const L = this.line, f = this.wrapS(s) / L.st, i = Math.floor(f) % L.m, j = (i + 1) % L.m, u = f - Math.floor(f);
    return L.off[i] + (L.off[j] - L.off[i]) * u;
  }
  lineK(s) {
    const L = this.line, f = this.wrapS(s) / L.st, i = Math.floor(f) % L.m, j = (i + 1) % L.m, u = f - Math.floor(f);
    return L.k[i] + (L.k[j] - L.k[i]) * u;
  }
}

function solve3(A, b) {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
