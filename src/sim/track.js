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
    if (def.survey) { this.fromSurvey(def); return; }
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
    // elevation: the road follows a gentle global terrain (Silverwood plateau), smoothed along s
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

  // Surveyed road circuit: centreline, curvature, heights, terrain grid and roadside widths come as data (5 m points)
  fromSurvey(def) {
    const D = def.survey, N = D.N, i16 = (b) => new Int16Array(bytes(b).buffer), u8 = bytes;
    this.length = D.L;
    const n = this.n = Math.round(D.L / DS); this.ds = D.L / n;
    const dx = i16(D.DX), dz = i16(D.DZ), X = new Float64Array(N), Z = new Float64Array(N);
    for (let i = 0, x = D.x0, z = D.z0; i < N; i++) { x += dx[i]; z += dz[i]; X[i] = x / 1000; Z[i] = z / 1000; }
    const f = (a, sc, off = 0) => Float64Array.from(a, (v) => v / sc + off);
    const Y = f(i16(D.Y), 300, 380), K = f(i16(D.K), 4e5);
    const wide = [f(u8(D.WL), 2), f(u8(D.WR), 2)], edge = [f(u8(D.BL), 8), f(u8(D.BR), 8)];
    const mk = () => new Float64Array(n);
    this.x = mk(); this.z = mk(); this.y = mk(); this.hd = mk(); this.k = mk(); this.rx = mk(); this.rz = mk(); this.bank = mk();
    this.reach = [mk(), mk()]; this.edge = [mk(), mk()];
    const cr = (a, i, u) => { const p = a[(i - 1 + N) % N], q = a[i], r = a[(i + 1) % N], t = a[(i + 2) % N]; return q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - t + u * (3 * (q - r) + t - p))); };
    const li = (a, i, u) => a[i] + (a[(i + 1) % N] - a[i]) * u;
    for (let i = 0; i < n; i++) {
      const g = i / n * N, j = Math.floor(g), u = g - j;
      this.x[i] = cr(X, j, u); this.z[i] = cr(Z, j, u); this.y[i] = cr(Y, j, u); this.k[i] = li(K, j, u);
      for (const q of [0, 1]) { this.reach[q][i] = li(wide[q], j, u); this.edge[q][i] = li(edge[q], j, u); }
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n, h = Math.atan2(this.z[b] - this.z[a], this.x[b] - this.x[a]);
      this.hd[i] = h; this.rx[i] = -Math.sin(h); this.rz[i] = Math.cos(h);
      let m = 0; for (let d = -20; d <= 20; d += 4) m += this.k[(i + d + n) % n]; m /= 11;
      this.bank[i] = clamp(m * def.bankK, -def.bankMax, def.bankMax);   // camber: falls toward the inside of the bend
    }
    const T = D.TERRAIN; this.ter = { x0: T.x0, z0: T.z0, cell: T.cell, nx: T.nx, nz: T.nz, y: Float32Array.from(i16(T.d), (v) => v / 100 + 380) };
    const F = D.FOREST; this.wood = { x0: F.x0, z0: F.z0, cell: F.cell, nx: F.nx, nz: F.nz, b: bytes(F.d) };
    const H = i16(D.HOUSES); this.houses = [];
    for (let i = 0; i < H.length; i += 5) this.houses.push({ x: H[i] / 4, z: H[i + 1] / 4, l: H[i + 2] / 10, w: H[i + 3] / 10, yaw: H[i + 4] / 5000 });
    this.corners = def.corners.map((c) => ({ ...c, apex: (c.s0 + c.s1) / 2, dir: Math.sign(c.angle) }));
    this.sectorS = def.sectors.map((sc) => this.corner(sc.after).s1 + sc.extra);
    this.boundary = def.boundary; this.pitSide = def.pitSide; this.pitBefore = def.pitBefore; this.pitAfter = def.pitAfter;
    // coarse buckets for the global nearest-point search (the lap is 14 km long)
    this.cells = new Map();
    for (let i = 0; i < n; i += 4) { const k = Math.floor(this.x[i] / 100) * 1000 + Math.floor(this.z[i] / 100); if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(i); }
    this.computeRacingLine(def.line);
    this.placeHouses();
    this.buildBarriers();
  }
  // Houses beside the road, in track coordinates, moved back where a present-day outline would touch the 1967 road
  placeHouses() {
    this.blocks = [];
    this.houses = this.houses.filter((h) => {
      const l = this.locate(h.x, h.z, -1, {}), i = l.idx, side = l.t >= 0 ? 1 : -1;
      const a = h.yaw - this.hd[i], ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
      const hs = (h.l * ca + h.w * sa) / 2, ht = (h.l * sa + h.w * ca) / 2, min = this.half + 2.6;
      if (this.inPits(l.s) && side === this.pitSide) return false;
      let t = Math.abs(l.t);
      if (t - ht < min) { const d = min - (t - ht); if (d > 9) return false; h.x += this.rx[i] * side * d; h.z += this.rz[i] * side * d; t += d; }
      h.s = l.s; h.t = side * t; h.y = this.terrain(h.x, h.z);
      if (t < 40) h.y = this.heightAtST(l.s, side * (t - ht), h.x, h.z);
      if (t - ht < 24) this.blocks.push({ s0: l.s - hs, s1: l.s + hs, t0: h.t - ht, t1: h.t + ht, h: 6, house: true });
      return true;
    });
    // low parapets (the stream bridge): [s0, s1, distance from the road's edge, thickness, height]
    for (const [s0, s1, d, w, h] of this.def.walls || []) for (const sd of [-1, 1]) { const a = sd * (this.half + d), b = sd * (this.half + d + w); this.blocks.push({ s0, s1, t0: Math.min(a, b), t1: Math.max(a, b), h }); }
  }
  isWood(x, z) { const w = this.wood, i = Math.floor((x - w.x0) / w.cell), j = Math.floor((z - w.z0) / w.cell); if (i < 0 || j < 0 || i >= w.nx || j >= w.nz) return false; const k = j * w.nx + i; return (w.b[k >> 3] >> (k & 7) & 1) === 1; }
  // how far the detailed ground beside the road reaches at s (half way to another leg of the lap, 80 m at most)
  reachAt(s, side) { return this.reach ? this.reach[side > 0 ? 1 : 0][this.idx(s)] : this.boundary + 11; }

  corner(name) { return this.corners.find(c => c.name === name); }
  wrapS(s) { const L = this.length; if (s >= 0 && s < L) return s; return ((s % L) + L) % L; }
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
    if (this.def.grid === '323') {   // rows of three and two in turn, 14 m apart, pole on the right
      const q = Math.floor(i / 5), r = i % 5, row = q * 2 + (r > 2 ? 1 : 0);
      return { s: this.length - 8 - row * 14 - (r === 1 ? 3 : 0), t: [3.1, 0, -3.1, 1.7, -1.7][r] };
    }
    const row = Math.floor(i / 3), k = i % 3;
    return { s: this.length - 10 - row * 15 - (k === 1 ? 4 : 0), t: [4.5, 0, -4.5][k] };
  }

  // Straw-bale walls (solid for the physics, drawn from the same list): outside of every corner, at the
  // apexes, and around the footbridge piers. Each: s0..s1 along the track, centre offset t, height h (m).
  buildBarriers() {
    const B = this.boundary, half = this.half, list = [];
    if (this.def.survey) this.roadsideBarriers(list);
    else {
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
    }
    this.barriers = list;
    // 10 m bins for fast lookup
    const bn = Math.ceil(this.length / 10); this.blockBins = Array.from({ length: bn }, () => []);
    for (const b of this.blocks) for (let s = Math.floor(b.s0 / 10) * 10; s <= b.s1 + 10; s += 10) { const k = Math.floor(this.wrapS(s) / 10) % bn; if (!this.blockBins[k].includes(b)) this.blockBins[k].push(b); }
    const nb = Math.ceil(this.length / 10); this.barrierBins = Array.from({ length: nb }, () => []);
    for (const b of list) for (let s = Math.floor(b.s0 / 10) * 10; s <= b.s1 + 10; s += 10) {
      const k = Math.floor(this.wrapS(s) / 10) % nb; if (!this.barrierBins[k].includes(b)) this.barrierBins[k].push(b);
    }
  }
  // Road circuit: hedge or wire fence each side at the surveyed distance, straw bales only at the few places that had them
  roadsideBarriers(list) {
    const ps = this.pitSide, L = this.length, half = this.half;
    for (const side of [-1, 1]) {
      const b = { t: side * (this.boundary - 0.3), tAt: (s) => side * (this.boundaryAt(s, side) - 0.3), h: 1.2, fence: true };
      if (side === ps) list.push({ ...b, s0: this.pitAfter, s1: L - this.pitBefore }); else list.push({ ...b, s0: 0, s1: L });
    }
    const bale = (s0, s1, side, inset = 1.4) => { for (let s = s0; s < s1; s += 12) { const e = Math.min(s1, s + 12); let m = 99; for (let q = s; q <= e; q += 3) m = Math.min(m, this.boundaryAt(q, side)); list.push({ s0: s, s1: e, t: side * (m - inset), h: 0.9, layers: 2 }); } };
    for (const [n, a, b] of [['Eau Rouge', -70, 40], ['Raidillon', -10, 60], ['Les Combes', 0, 60], ['Malmedy', 20, 40], ['Masta', 0, 30], ['Masta exit', 0, 40], ['Stavelot', 20, 0]]) { const c = this.corner(n); bale(c.s0 + a, c.s1 + b, -c.dir); }
    // La Source: the outside of the hairpin
    const c = this.corner('La Source'); bale(c.s0 - 10, c.s1 + 14, -c.dir, 2.5);
    // bales against the corners of houses that stand right at the road
    for (const k of this.blocks) { const side = k.t0 > 0 ? 1 : -1, tin = side > 0 ? k.t0 : -k.t1; if (tin < half + 6) list.push({ s0: k.s0 - 3, s1: k.s0, t: side * (tin + 0.6), h: 0.9, layers: 2 }); }
    const a = ps * this.def.pitT, d = ps * (this.def.pitT + this.def.pitDepth);
    this.blocks.push({ s0: L - this.pitBefore, s1: L + this.pitAfter, t0: Math.min(a, d), t1: Math.max(a, d), h: 6 });
  }
  blocksAt(s) { return this.blockBins[Math.floor(this.wrapS(s) / 10) % this.blockBins.length]; }
  barriersAt(s) { return this.barrierBins[Math.floor(this.wrapS(s) / 10) % this.barrierBins.length]; }
  // is s inside [s0, s1] (with wrap-around)?
  inSpan(s, s0, s1) { const L = this.length; let d = this.wrapS(s - s0); return d <= s1 - s0; }

  locate(px, pz, hint, out) {
    const n = this.n;
    let best = hint;
    if (best < 0 || best >= n) {
      let bd = Infinity;
      if (this.cells) {   // search outward ring by ring through the 100 m buckets
        const ci = Math.floor(px / 100), cj = Math.floor(pz / 100); best = -1;
        for (let r = 0; r < 60 && (best < 0 || (r - 1) * 100 < Math.sqrt(bd)); r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b += (Math.abs(a) === r ? 1 : 2 * r || 1)) {
          const c = this.cells.get((ci + a) * 1000 + cj + b); if (!c) continue;
          for (const i of c) { const dx = this.x[i] - px, dz = this.z[i] - pz, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
        }
        if (best < 0) best = 0;
      } else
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
    const tx = this.rz[best], tz = -this.rx[best];   // the tangent: cos and sin of the heading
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
    if (this.edge) return side === this.pitSide && this.inPits(s) ? this.def.pitT : this.edge[side > 0 ? 1 : 0][this.idx(s)];
    if (side === this.pitSide && this.inPits(s)) return 21.5; // pit buildings
    return this.boundary;
  }

  inPits(s) { return s > this.length - this.pitBefore || s < this.pitAfter; }

  // Global smooth terrain height (m) — gentle undulation of the airfield plateau
  terrain(x, z) {
    if (this.ter) {
      const T = this.ter, u = clamp((x - T.x0) / T.cell, 0, T.nx - 1.001), v = clamp((z - T.z0) / T.cell, 0, T.nz - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * T.nx + i, Y = T.y;
      return (Y[k] * (1 - a) + Y[k + 1] * a) * (1 - b) + (Y[k + T.nx] * (1 - a) + Y[k + T.nx + 1] * a) * b;
    }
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
    if (this.ter) return this.roadsideHeight(s, t, x, z, yc, at, half);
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

  // Surveyed circuit: cambered road, a shallow ditch in the verge, then the lie of the land
  roadsideHeight(s, t, x, z, yc, at, half) {
    const f = this.wrapS(s) / this.ds, i = Math.floor(f) % this.n, j = (i + 1) % this.n, bk = this.bank[i] + (this.bank[j] - this.bank[i]) * (f - Math.floor(f));
    const cr = this.def.crown * Math.max(0, 1 - Math.abs(bk) / 0.03);   // a crowned road on the straights, one plane in the bends
    if (at <= half) return yc - cr * at - bk * t + 0.0035 * noise1(s * 0.31) + 0.0015 * noise2(s * 1.3, t * 0.8);
    const side = t >= 0 ? 1 : -1, pit = side === this.pitSide && this.inPits(s), edge = yc - cr * half - bk * half * side;
    if (pit) return edge - 0.012 * (Math.min(at, 24) - half) - 0.02;
    const y = edge - 0.03 - 0.16 * Math.exp(-(((at - half - 2.6) / 1.1) ** 2));
    return y + (this.terrain(x, z) - y) * smoothstep(half + 3, half + 40, at) + 0.03 * noise2(x * 0.5, z * 0.5) * smoothstep(half, half + 2, at);
  }

  surfaceType(s, t) {
    const at = Math.abs(t);
    if (this.edge) return at <= this.half ? SURF.TARMAC : Math.sign(t) === this.pitSide && this.inPits(s) && at < this.def.pitT + 1 ? SURF.CONCRETE : SURF.GRASS;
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
    const tx = this.rz[out.idx], tz = -this.rx[out.idx];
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
  computeRacingLine(given) {
    const step = 4, m = Math.round(this.length / step), st = this.length / m;
    const cx = new Float64Array(m), cz = new Float64Array(m), rx = new Float64Array(m), rz = new Float64Array(m);
    const f = {};
    for (let i = 0; i < m; i++) { this.frameAt(i * st, f); cx[i] = f.x; cz[i] = f.z; rx[i] = f.rx; rz[i] = f.rz; }
    const lim = this.half - 1.25;
    const o = new Float64Array(m);
    if (given && given.length === m) for (let i = 0; i < m; i++) o[i] = given[i] / 25;   // solved ahead of time (tools/spa/line.mjs)
    // Minimum-curvature line: Gauss-Seidel on the biharmonic (sum of squared second differences)
    // energy, constrained to the usable track width. Mild membrane term keeps it well-conditioned.
    const px = (i) => cx[i] + rx[i] * o[i], pz = (i) => cz[i] + rz[i] * o[i];
    for (let it = 0; it < (given && given.length === m ? 0 : 9000); it++) {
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
  // gradient, vertical curvature and camber (in the driver's favour) along the racing line; null on a flat airfield
  hills() {
    if (!this.edge) return null; if (this._hills) return this._hills;
    const L = this.line, m = L.m, g = new Float64Array(m), kv = new Float64Array(m), camber = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const s = i * L.st, h = 14, a = this.centreHeight(s - h), b = this.centreHeight(s), c = this.centreHeight(s + h);
      g[i] = (c - a) / (2 * h); kv[i] = (a - 2 * b + c) / (h * h); camber[i] = this.bank[this.idx(s)] * Math.sign(L.k[i]);
    }
    return (this._hills = { g, kv, camber });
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

const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

function solve3(A, b) {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
