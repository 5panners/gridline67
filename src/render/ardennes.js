// The Ardennes road circuit (Francorbois): road, verges, valley landscape, spruce forest, hedges and wire fences,
// villages, pits and stands, drawn from the surveyed track data. Everything long is cut into pieces so that only what
// is in view, and near enough not to be lost in the haze, is drawn.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { grassMaterial, tarmacMaterial } from './look.js';
import { asphalt, grass, concrete, brick, canvas, tex, rand, textBoard, scoreboard, planks, corrugated } from './textures.js';
import { makeBoards, makeSigns } from './trackmesh.js';
import { Batch, placeAt, box } from './structures.js';
import { drawCars, drawCamps, layBales, drawFlags } from './props.js';
import { tvSpots } from './cameras.js';
import { makeForest } from './trees.js';

const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
// smooth value noise on the ground plane, 0..1
const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };

// ------------------------------------------------------------------ colours of the land
function landColour(track, x, z, out) {
  const w = track.isWood(x, z), n = vn(x / 38, z / 38), m = vn(x / 7, z / 7), f = 0.86 + 0.2 * n + 0.1 * (m - 0.5);
  if (w) { out[0] = 0.40 * f; out[1] = 0.42 * f; out[2] = 0.30 * f; return true; }
  // pasture and hay meadows in fields of ~140 m, each its own shade
  const a = x * 0.88 + z * 0.47, b = z * 0.88 - x * 0.47, h = hash(Math.floor(a / 150), Math.floor(b / 120));
  const hay = h > 0.8 ? 1 : 0; out[0] = f * (hay ? 1.32 : 0.92 + 0.2 * h); out[1] = f * (hay ? 0.98 : 0.79); out[2] = f * (hay ? 0.92 : 0.82 + 0.14 * h);
  return false;
}

// Pieces of scenery that switch off beyond `far` metres from the camera
class Range {
  constructor() { this.items = []; this.t = 0; this.x = this.z = 1e9; }
  add(obj, x, z, r, far) { this.items.push({ obj, x, z, d: r + far }); }
  update(cam) {
    // every 12th frame is plenty at racing speed; at once when the camera jumps to another part of the lap
    const jump = Math.abs(cam.x - this.x) + Math.abs(cam.z - this.z) > 40; if (this.t++ % 12 && !jump) return; this.x = cam.x; this.z = cam.z;
    for (const i of this.items) i.obj.visible = (i.x - cam.x) ** 2 + (i.z - cam.z) ** 2 < i.d * i.d; }
}

// Strip along the road from s0 to s1 with lateral positions ts(col, s); one colour per vertex
function ribbon(track, s0, s1, ds, nC, ts, yFn, colFn, uvS) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / ds) + 1), P = new Float32Array(rows * nC * 3), U = new Float32Array(rows * nC * 2), C = new Float32Array(rows * nC * 3), f = {}, c3 = [1, 1, 1];
  for (let r = 0; r < rows; r++) {
    const s = s0 + (s1 - s0) * r / (rows - 1); track.frameAt(s, f);
    for (let c = 0; c < nC; c++) {
      const t = ts(c, s), x = f.x + f.rx * t, z = f.z + f.rz * t, k = r * nC + c;
      P[k * 3] = x; P[k * 3 + 1] = yFn(s, t, x, z, c); P[k * 3 + 2] = z; U[k * 2] = t * uvS; U[k * 2 + 1] = s * uvS;
      colFn(s, t, x, z, c3); C[k * 3] = c3[0]; C[k * 3 + 1] = c3[1]; C[k * 3 + 2] = c3[2];
    }
  }
  const I = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < nC - 1; c++) { const a = r * nC + c, d = a + nC; I.push(a, a + 1, d, a + 1, d + 1, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(I); g.computeVertexNormals(); return g;
}

const PIECE = 250;
function eachPiece(track, fn) { const n = Math.round(track.length / PIECE), L = track.length; for (let i = 0; i < n; i++) { const s0 = L * i / n, s1 = L * (i + 1) / n, p = track.pointAt((s0 + s1) / 2, 0, {}); fn(s0, s1, p); } }

// ------------------------------------------------------------------ road and verges
function buildRoad(scene, track, range) {
  const half = track.half, H = (s, t, x, z) => track.heightAtST(s, t, x, z);
  const mRoad = tarmacMaterial(asphalt(), half);
  const mVerge = grassMaterial(grass());
  const nR = 10, inP = (s, side) => side === track.pitSide && track.inPits(s);
  const OFF = [0, 0.18, 0.7, 1.5, 2.6, 3.8, 5.5, 8, 12, 18, 26, 36, 48, 60, 70, 76];
  eachPiece(track, (s0, s1, mid) => {
    const g = ribbon(track, s0, s1, 2.5, nR + 1, (c) => -half + 2 * half * c / nR, (s, t, x, z) => H(s, t, x, z) + 0.01, (s, t, x, z, c) => {
      const d = Math.abs(t - track.lineOffset(s)); let v = 1.02 - 0.24 * Math.exp(-d * d / 1.3);
      if (Math.abs(track.lineK(s + 50)) > 0.004) v -= 0.08 * Math.exp(-d * d / 2.5);
      v *= 0.94 + 0.1 * vn(s / 45, t / 5 + 40) + 0.04 * (hash(Math.floor(s / 190)) - 0.5);   // resurfaced lengths
      c[0] = v; c[1] = v * 0.995; c[2] = v * 0.985;
    }, 1 / 7.5);
    const m = new THREE.Mesh(g, mRoad); m.receiveShadow = true; scene.add(m); range.add(m, mid.x, mid.z, PIECE / 2, 2600);
    const pair = [];
    for (const side of [-1, 1]) {
      const n = OFF.length, reach = (s) => track.reachAt(s, side), wide = (s) => reach(s) > 76;
      const col = (c) => side > 0 ? c : n - 1 - c;
      const gv = ribbon(track, s0, s1, 4, n, (c, s) => side * Math.min(half + OFF[col(c)], reach(s) + (wide(s) ? 5 : 0.6)), (s, t, x, z, c) => {
        const q = col(c), y = H(s, t, x, z); if (q === 0) return y - 0.004;
        const lim = q === n - 1 ? (wide(s) ? -3.2 : -0.1) : 0; return y + (Math.abs(t) > half + 24 ? 0.1 : 0) + lim;
      }, (s, t, x, z, c) => {
        const a = Math.abs(t) - half, wood = landColour(track, x, z, c), e = Math.exp(-a / 0.5);
        if (wood && a < 7) { const k = 1 - smooth(3, 7, a); c[0] += (0.84 - c[0]) * k; c[1] += (0.75 - c[1]) * k; c[2] += (0.74 - c[2]) * k; }   // mown verge under the trees
        c[0] += (0.98 - c[0]) * e; c[1] += (0.86 - c[1]) * e; c[2] += (0.68 - c[2]) * e;                   // gravelly edge
        const k = track.k[track.idx(s)]; if (k * side > 0.003 && a < 1.6) { c[0] *= 1.08; c[1] *= 0.86; c[2] *= 0.72; }   // worn insides of bends
      }, 1 / 7);
      pair.push(gv);
    }
    const v = new THREE.Mesh(mergeGeometries(pair), mVerge); v.receiveShadow = true; v.renderOrder = 1; scene.add(v); range.add(v, mid.x, mid.z, PIECE / 2 + 80, 2400);
  });
  // paint: a worn broken centre line (it is a main road the rest of the year), start line and grid
  const geos = [], white = (s, t, x, z, c) => { const w = 0.62 + 0.3 * hash(Math.floor(s)); c[0] = c[1] = w; c[2] = w * 0.96; }, L = track.length, lift = (h) => (s, t, x, z) => H(s, t, x, z) + h;
  for (let s = 200; s < L - 330; s += 13) if (hash(s, 3) > 0.12) geos.push(ribbon(track, s, s + 4, 2, 2, (c) => c ? 0.06 : -0.06, lift(0.02), white, 1));
  geos.push(ribbon(track, -0.35, 0.35, 0.35, 3, (c) => half * (c - 1), lift(0.022), (s, t, x, z, c) => { c[0] = c[1] = c[2] = 1; }, 1));
  for (let i = 0; i < 21; i++) { const g = track.gridSlot(i), a = g.s - L + 2.3; geos.push(ribbon(track, a - 0.09, a + 0.09, 0.18, 2, (c) => g.t + (c ? 0.95 : -0.95), lift(0.022), white, 1)); }
  const lines = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ color: 0xf0eee6, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 })); lines.receiveShadow = true; scene.add(lines);
  // low black and white kerb stones at the three places that had them
  const kg = [];
  for (const [n, a, b, sg] of [['La Source', -4, 6, 1], ['Eau Rouge', 40, -20, 1], ['Raidillon', 0, 0, 1], ['Les Combes', 50, -40, 1]]) { const c = track.corner(n), sd = c.dir * sg; for (let s = c.s0 + a; s < c.s1 + b; s += 1.2) { const v = Math.floor(s / 1.2) % 2 ? 0.92 : 0.13; kg.push(ribbon(track, s, s + 1.2, 1.2, 2, (q) => sd * half + (q ? 0.45 : 0) * (sd > 0 ? 1 : 0) - (q ? 0 : 0.45) * (sd > 0 ? 0 : 1), lift(0.05), (s2, t, x, z, c2) => { c2[0] = c2[1] = c2[2] = v; }, 1)); } }
  const kerbs = new THREE.Mesh(mergeGeometries(kg), new THREE.MeshLambertMaterial({ vertexColors: true })); kerbs.receiveShadow = true; scene.add(kerbs);
  // pit apron
  const ps = track.pitSide, ap = ribbon(track, L - track.pitBefore, L + track.pitAfter, 2.5, 4, (c) => { const t = ps * (half + 0.02 + (track.def.pitT - half + 0.4) * c / 3); return t; }, lift(0.02), (s, t, x, z, c) => { c[0] = c[1] = c[2] = 0.9 + 0.15 * vn(s / 6, t); }, 1 / 6);
  const am = new THREE.Mesh(ap, new THREE.MeshLambertMaterial({ map: concrete(), vertexColors: true, side: THREE.DoubleSide })); am.receiveShadow = true; scene.add(am);
}

// the wood seen from a distance: tree tops, lit from one side, 60 m to the picture
function canopy() {
  const c = canvas(512, 512), g = c.getContext('2d'); g.fillStyle = '#18261a'; g.fillRect(0, 0, 512, 512);
  const B = []; for (let i = 0; i < 420; i++) B.push([rand() * 512, rand() * 512, 11 + rand() * 15, rand()]);
  for (const [x, y, r, k] of B) for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
    const X = x + ox, Y = y + oy; if (X < -30 || X > 542 || Y < -30 || Y > 542) continue;
    const q = g.createRadialGradient(X - r * 0.35, Y - r * 0.35, 1, X, Y, r), a = k < 0.7 ? [46, 66, 44] : [66, 86, 44];
    q.addColorStop(0, `rgb(${a[0] + k * 14},${a[1] + k * 14},${a[2]})`); q.addColorStop(0.6, `rgb(${a[0] * 0.66 | 0},${a[1] * 0.68 | 0},${a[2] * 0.68 | 0})`); q.addColorStop(1, 'rgba(24,38,26,0)'); g.fillStyle = q; g.fillRect(X - r, Y - r, 2 * r, 2 * r);
  }
  const t = tex(c, { repeat: true }); t.repeat.set(7 / 60, 7 / 60); return t;
}

// ------------------------------------------------------------------ the valley: hills from the elevation model
function buildLand(scene, track) {
  const T = track.ter, X1 = T.x0 + (T.nx - 1) * T.cell, Z1 = T.z0 + (T.nz - 1) * T.cell, CH = 500, mat = grassMaterial(grass()), loc = {}, c3 = [0, 0, 0], mats = [mat, new THREE.MeshLambertMaterial({ map: canopy(), vertexColors: true })];
  mat.map.repeat.set(1, 1); const big = new Map();   // drawn in 1 km squares
  for (let cx = T.x0; cx < X1 - 1; cx += CH) for (let cz = T.z0; cz < Z1 - 1; cz += CH) {
    const l = track.locate(cx + CH / 2, cz + CH / 2, -1, {}), dc = Math.hypot(track.x[l.idx] - cx - CH / 2, track.z[l.idx] - cz - CH / 2);
    const step = dc < 480 ? 20 : dc < 1200 ? 33.3333 : 50, n = Math.round(Math.min(CH, X1 - cx) / step), nz = Math.round(Math.min(CH, Z1 - cz) / step);
    const w = (n + 3), P = [], U = [], C = [], I = [], IW = [], top = [];
    for (let j = -1; j <= nz + 1; j++) for (let i = -1; i <= n + 1; i++) {
      const sk = i < 0 || j < 0 || i > n || j > nz, x = cx + Math.min(n, Math.max(0, i)) * step, z = cz + Math.min(nz, Math.max(0, j)) * step;
      let y = track.terrain(x, z); const wood = landColour(track, x, z, c3);
      let d = 999, isTop = 0; if (dc < 900) { const q = track.locate(x, z, -1, loc); d = Math.hypot(track.x[q.idx] - x, track.z[q.idx] - z); }
      if (d < 53) y -= 2.4;
      else if (wood && d > 95) {
        isTop = 1;   // beyond the first rows of trees the wood is one canopy
        y += (11 + 11 * vn(x / 34, z / 34)) * smooth(95, 140, d); const f = 0.85 + 0.3 * vn(x / 90, z / 90), sp = vn(x / 210, z / 210) > 0.42;
        c3[0] = (sp ? 0.95 : 1.5) * f; c3[1] = (sp ? 1.05 : 1.5) * f; c3[2] = (sp ? 1.05 : 1.1) * f;
      }
      if (sk) y -= 7;
      P.push(x, y, z); U.push(x / 7, z / 7); C.push(c3[0], c3[1], c3[2]); top.push(isTop);
    }
    for (let j = 0; j < nz + 2; j++) for (let i = 0; i < n + 2; i++) { const a = j * w + i; (top[a] + top[a + 1] + top[a + w] + top[a + w + 1] ? IW : I).push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    const key = `${Math.floor((cx - T.x0) / 1000)},${Math.floor((cz - T.z0) / 1000)}`, B = big.get(key) || { P: [], U: [], C: [], I: [], IW: [], near: false }, base = B.P.length / 3; big.set(key, B);
    for (const v of P) B.P.push(v); for (const v of U) B.U.push(v); for (const v of C) B.C.push(v); for (const v of I) B.I.push(v + base); for (const v of IW) B.IW.push(v + base); if (dc < 480) B.near = true;
  }
  for (const { P, U, C, I, IW, near } of big.values()) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I.concat(IW)); if (I.length) g.addGroup(0, I.length, 0); if (IW.length) g.addGroup(I.length, IW.length, 1); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mats); m.receiveShadow = near; m.renderOrder = 1; scene.add(m);
  }
  // hazy ridges beyond the edge of the data
  const W = 2048, H = 256, c = canvas(W, H), x = c.getContext('2d');
  for (let k = 0; k < 3; k++) { x.fillStyle = ['#9fb0bb', '#8b9da3', '#75897f'][k]; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= W; i += 4) { const a = i / W * Math.PI * 2; x.lineTo(i, 95 + k * 42 - 20 * Math.sin(a * 2 + k * 2.1) - 12 * Math.sin(a * 5 + k) - 7 * Math.sin(a * 11 + k * 3) - rand() * 3 * k); } x.lineTo(W, H); x.fill(); }
  const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(4700, 4700, 420, 64, 1, true), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false })); ring.renderOrder = -5; ring.frustumCulled = false; scene.add(ring);
  return ring;
}

// ------------------------------------------------------------------ forest
function buildTrees(scene, track, Q, range, keep) {
  const list = [], half = track.half, dens = { 450: 0.45, 900: 0.75 }[Q.trees] ?? 1, add = (x, z, kind, scale, y) => { if (!keep(x, z)) return; list.push({ kind, x, z, y: (y ?? track.terrain(x, z)) - 0.15, scale, turn: rand() * 6.28, variant: Math.floor(rand() * 8) }); };
  const f = {}, wood = (x, z) => { const sp = vn(x / 210, z / 210) > 0.42, r = rand(); return sp ? (r < 0.62 ? 'spruce' : r < 0.93 ? 'spruceTall' : 'beech') : (r < 0.5 ? 'beech' : r < 0.75 ? 'oak' : r < 0.9 ? 'spruce' : 'parkL'); };
  const size = (k) => k === 'spruce' ? 0.75 + rand() * 0.4 : k === 'spruceTall' ? 0.75 + rand() * 0.25 : k === 'parkL' ? 0.9 + rand() * 0.35 : k === 'spruceS' ? 0.6 + rand() * 0.6 : 0.55 + rand() * 0.28;
  // rows of trees back from the road wherever the map shows woodland
  for (const side of [-1, 1]) for (const [t0, w, ds] of [[1.6, 2.5, 6.5], [5.5, 4, 7.5], [11, 6, 9], [19, 9, 11], [31, 14, 13], [48, 20, 16], [72, 26, 20]]) for (let s = rand() * ds; s < track.length; s += ds / dens * (0.6 + rand() * 0.8)) {
    const b = track.boundaryAt(s, side), t = Math.max(half + 5.5, b + t0) + rand() * w; if (t > track.reachAt(s, side) + (track.reachAt(s, side) > 76 ? 30 : -2)) continue;
    track.frameAt(s, f); const x = f.x + f.rx * side * t, z = f.z + f.rz * side * t; if (!track.isWood(x, z)) continue;
    const k = t0 < 2 && rand() < 0.3 ? 'spruceS' : wood(x, z); add(x, z, k, size(k), t < 45 ? track.heightAtST(s, side * t, x, z) : undefined);
  }
  // edges of the woods seen across the valley, and lone trees and hedgerow trees in the fields
  const W = track.wood, loc = {};
  for (let j = 1; j < W.nz - 1; j++) for (let i = 1; i < W.nx - 1; i++) {
    const x = W.x0 + (i + 0.5) * W.cell, z = W.z0 + (j + 0.5) * W.cell, w0 = track.isWood(x, z), edge = w0 && (!track.isWood(x + 20, z) || !track.isWood(x - 20, z) || !track.isWood(x, z + 20) || !track.isWood(x, z - 20));
    if (!edge && (w0 || hash(i, j) > 0.012)) continue;
    const q = track.locate(x, z, -1, loc), d = Math.hypot(track.x[q.idx] - x, track.z[q.idx] - z); if (d < 80 && edge || d < 30 || d > 750) continue; if (rand() > dens) continue;
    const xx = x + (rand() - 0.5) * 16, zz = z + (rand() - 0.5) * 16, k = edge ? wood(x, z) : ['oak', 'parkL', 'parkM', 'beech'][Math.floor(rand() * 4)]; add(xx, zz, k, k === 'parkM' ? 1 : size(k));
  }
  const group = makeForest(list, { chunk: 220, soft: !!Q.antialias }); scene.add(group);
  for (const m of group.children) { const b = m.geometry.boundingSphere; range.add(m, b.center.x, b.center.z, b.radius, 950); }
  return list.length;
}

// ------------------------------------------------------------------ hedges, wire fences, poles
function buildRoadside(scene, track, range) {
  const half = track.half, L = track.length;
  const hc = canvas(256, 128), hx = hc.getContext('2d'); hx.fillStyle = '#2d4a1d'; hx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 5200; i++) { const g = 60 + rand() * 75; hx.fillStyle = `rgb(${g * 0.55 | 0},${g | 0},${g * 0.32 | 0})`; hx.fillRect(rand() * 256, rand() * 128, 1 + rand() * 4, 1 + rand() * 3); }
  const mHedge = new THREE.MeshLambertMaterial({ color: 0xd8c8d0, map: tex(hc, { repeat: true }), vertexColors: true });
  const wc = canvas(256, 64), wx = wc.getContext('2d'); wx.clearRect(0, 0, 256, 64); wx.fillStyle = '#6f675a'; for (const y of [8, 28, 48]) wx.fillRect(0, y, 256, 2);
  const mWire = new THREE.MeshLambertMaterial({ map: tex(wc, { repeat: true }), alphaTest: 0.35, side: THREE.DoubleSide }), mPost = new THREE.MeshLambertMaterial({ color: 0x6a5a45 });
  const kindAt = (s, side) => {   // changes every ~90 m; hedges in open country, wire in the woods, nothing where the pits or a house stand
    if (side === track.pitSide && track.inPits(s)) return null;
    for (const b of track.blocksAt(s)) if (track.inSpan(s, b.s0 - 2, b.s1 + 2) && Math.sign(b.t0 + b.t1) === side && Math.min(Math.abs(b.t0), Math.abs(b.t1)) < track.boundaryAt(s, side) + 1.5) return null;
    const p = track.pointAt(s, side * (track.boundaryAt(s, side) + 8), {}); if (track.isWood(p.x, p.z)) return 'wire';
    return hash(Math.floor(s / 90), side) < 0.55 ? 'hedge' : 'wire';
  };
  eachPiece(track, (s0, s1, mid) => {
    const hedge = [], wire = [], post = [], n = Math.round((s1 - s0) / 5), ds = (s1 - s0) / n;
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
      const a = s0 + i * ds, b = a + ds, k = kindAt(a + ds / 2, side); if (!k) continue;
      const pt = (s, o) => track.pointAt(s, side * (track.boundaryAt(s, side) + o), {});
      if (k === 'wire') { const p = pt(a, 0), q = pt(b, 0); wire.push([p, q]); const g = new THREE.BoxGeometry(0.09, 1.25, 0.09); g.translate(p.x, p.y + 0.55, p.z); post.push(g); }
      else hedge.push([pt(a, -0.1), pt(b, -0.1), pt(a, 1.0), pt(b, 1.0), a, b, side]);
    }
    const put = (g, m, far, cast) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; scene.add(o); range.add(o, mid.x, mid.z, PIECE / 2, far); };
    if (hedge.length) {
      const P = [], U = [], C = [], I = []; let v = 0;
      for (const [p, q, r, t, a, b] of hedge) {
        const hh = (s) => 1.25 + 0.5 * vn(s / 9, 7) + 0.25 * vn(s / 2.3, 3), ha = hh(a), hb = hh(b), w = 0.16;
        // front face, rounded shoulder, top, back
        const prof = (A, B, h) => [[A.x, A.y - 0.1, A.z, 0.55], [A.x + (B.x - A.x) * w, A.y + h * 0.8, A.z + (B.z - A.z) * w, 0.95], [A.x + (B.x - A.x) * 0.4, A.y + h, A.z + (B.z - A.z) * 0.4, 1.25], [B.x, B.y + h * 0.85, B.z, 1.1], [B.x, B.y - 0.1, B.z, 0.6]];
        for (const [row, s] of [[prof(p, r, ha), a], [prof(q, t, hb), b]]) row.forEach((e, i) => { P.push(e[0], e[1], e[2]); U.push(s / 2.6, i * 0.42); C.push(e[3], e[3], e[3]); });
        for (let i = 0; i < 4; i++) I.push(v + i, v + 5 + i, v + 1 + i, v + 1 + i, v + 5 + i, v + 6 + i); v += 10;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); mHedge.side = THREE.DoubleSide; put(g, mHedge, 1100, true);
    }
    if (wire.length) {
      const P = [], U = [], I = []; wire.forEach(([p, q], i) => { P.push(p.x, p.y, p.z, q.x, q.y, q.z, p.x, p.y + 1.15, p.z, q.x, q.y + 1.15, q.z); U.push(0, 0, 2, 0, 0, 1, 2, 1); const v = i * 4; I.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); put(g, mWire, 260, false); put(mergeGeometries(post), mPost, 420, false);
    }
  });
  // electricity and telephone poles just behind the fence, all the way round, with their wires
  const pg = mergeGeometries([[0.13, 9, 0.13, 0, 0, 0], [0.1, 0.1, 1.5, 0, 8.3, 0], [0.1, 0.1, 1.1, 0, 7.6, 0]].map(([a, b, c, x, y, z]) => box(a, b, c, x, y, z).toNonIndexed())), poles = [], mP = new THREE.MeshLambertMaterial({ color: 0x43372a }), mW = new THREE.LineBasicMaterial({ color: 0x1d1d1d, transparent: true, opacity: 0.55 });
  for (let s = 240, i = 0; s < L - 330; s += 45, i++) { const side = Math.floor(s / 1700) % 2 ? 1 : -1, p = track.pointAt(s, side * (track.boundaryAt(s, side) + 1.0), {}), f = track.frameAt(s, {}); poles.push({ x: p.x, y: p.y, z: p.z, h: f.h, rx: f.rx, rz: f.rz, side }); }
  for (let a = 0; a < poles.length; a += 6) {
    const sub = poles.slice(a, a + 6), g = mergeGeometries(sub.map((p) => { const q = pg.clone(); q.rotateY(-p.h); q.translate(p.x, p.y - 0.2, p.z); return q; })), m = new THREE.Mesh(g, mP); m.castShadow = true; scene.add(m); range.add(m, sub[0].x, sub[0].z, 280, 900);
    const w = []; for (let i = a; i < Math.min(a + 6, poles.length - 1); i++) { const p = poles[i], q = poles[i + 1]; if (p.side !== q.side) continue; for (const [o, h] of [[-0.7, 8.35], [0.7, 8.35], [-0.5, 7.65], [0.5, 7.65]]) for (let k = 0; k < 6; k++) { const e = (u) => [p.x + p.rx * o + (q.x + q.rx * o - p.x - p.rx * o) * u, p.y + h + (q.y - p.y) * u - 3 * u * (1 - u), p.z + p.rz * o + (q.z + q.rz * o - p.z - p.rz * o) * u]; w.push(...e(k / 6), ...e((k + 1) / 6)); } }
    if (w.length) { const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(w, 3)); const l = new THREE.LineSegments(wg, mW); scene.add(l); range.add(l, sub[0].x, sub[0].z, 280, 450); }
  }
}

// ------------------------------------------------------------------ houses
// One wall texture per style: a 3.6 m bay, 2.8 m storey: window with shutters (upper half of the picture), door (lower half)
function facade(style) {
  const c = canvas(512, 512), g = c.getContext('2d'), S = 512 / 3.6;   // px per metre across; each half is one storey
  for (const [y0, door] of [[0, false], [256, true]]) {
    const V = 256 / 2.8, base = { white: '#e4dfd0', cream: '#d9cba4', stone: '#8c867a', brick: '#8d4b36', timber: '#e9e2cf' }[style]; g.fillStyle = base; g.fillRect(0, y0, 512, 256);
    for (let i = 0; i < 900; i++) { const a = rand(); g.fillStyle = a < 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.06)'; g.fillRect(rand() * 512, y0 + rand() * 256, 3 + rand() * 30, 1 + rand() * 6); }
    if (style === 'stone') for (let y = 0; y < 256; y += 17) for (let x = -rand() * 30; x < 512;) { const w = 22 + rand() * 42, v = 105 + rand() * 60; g.fillStyle = `rgb(${v},${v * 0.96 | 0},${v * 0.87 | 0})`; g.fillRect(x + 1, y0 + y + 1, w - 2, 15); x += w; }
    if (style === 'brick') { for (let y = 0; y < 256; y += 8) for (let x = (y / 8 % 2) * -10; x < 512; x += 20) { const v = rand() * 26; g.fillStyle = `rgb(${128 + v | 0},${66 + v * 0.8 | 0},${46 + v * 0.6 | 0})`; g.fillRect(x + 1, y0 + y + 1, 18, 6); } }
    if (style === 'timber') { g.fillStyle = '#3a2a1c'; for (const x of [0, 128, 384, 498]) g.fillRect(x, y0, 14, 256); g.fillRect(0, y0, 512, 13); g.fillRect(0, y0 + 122, 512, 11); g.save(); g.beginPath(); g.rect(14, y0 + 13, 114, 110); g.clip(); g.lineWidth = 12; g.strokeStyle = '#3a2a1c'; g.beginPath(); g.moveTo(14, y0 + 123); g.lineTo(128, y0 + 13); g.stroke(); g.restore(); }
    const W = 1.05 * S, x = 256 - W / 2, top = y0 + 0.55 * V, h = (door ? 2.25 : 1.35) * V, sh = ['#2f5136', '#5a2f22', '#38506b'][Math.floor(rand() * 3)];
    g.fillStyle = style === 'stone' || style === 'brick' ? '#b9b2a2' : '#cfc6b2'; g.fillRect(x - 9, top - 12, W + 18, h + 20); g.fillStyle = '#f1ede2'; g.fillRect(x, top, W, h);
    if (door) { g.fillStyle = sh; g.fillRect(x + 8, top + 8, W - 16, h - 8); g.fillStyle = '#1b242b'; g.fillRect(x + 26, top + 22, W - 52, 46); }
    else { g.fillStyle = '#26323a'; g.fillRect(x + 8, top + 8, W - 16, h - 16); g.fillStyle = 'rgba(190,215,235,.25)'; g.fillRect(x + 8, top + 8, (W - 16) / 2, h * 0.4); g.fillStyle = '#f1ede2'; g.fillRect(x + W / 2 - 4, top, 8, h); g.fillRect(x, top + h * 0.42, W, 6); g.fillStyle = 'rgba(240,235,225,.55)'; g.fillRect(x + 10, top + h * 0.5, W - 20, h * 0.38);
      g.fillStyle = sh; for (const u of [x - 74, x + W + 8]) { g.fillRect(u, top - 2, 66, h + 4); g.fillStyle = 'rgba(0,0,0,.22)'; for (let q = top + 6; q < top + h - 4; q += 9) g.fillRect(u + 6, q, 54, 3); g.fillStyle = sh; } }
  }
  return tex(c, { repeat: true });
}
function buildHouses(scene, track, range) {
  const styles = ['white', 'stone', 'cream', 'timber', 'brick'], mats = Object.fromEntries(styles.map((s) => [s, new THREE.MeshLambertMaterial({ map: facade(s) })]));
  const rc = canvas(256, 256), r = rc.getContext('2d'); r.fillStyle = '#39404a'; r.fillRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 16) for (let x = (y / 16 % 2) * -12; x < 256; x += 24) { const v = 46 + rand() * 30; r.fillStyle = `rgb(${v | 0},${v * 1.06 | 0},${v * 1.18 | 0})`; r.fillRect(x + 1, y + 1, 22, 14); }
  mats.slate = new THREE.MeshLambertMaterial({ map: tex(rc, { repeat: true }), side: THREE.DoubleSide }); mats.chim = new THREE.MeshLambertMaterial({ map: brick() });
  const cells = new Map();
  for (const h of track.houses) {
    const k = Math.floor(h.x / 260) + ',' + Math.floor(h.z / 260); if (!cells.has(k)) cells.set(k, Object.fromEntries([...styles, 'slate', 'chim'].map((s) => [s, { P: [], U: [], N: [] }])));
    const G = cells.get(k), r1 = hash(h.x, h.z), st = styles[r1 < 0.42 ? 0 : r1 < 0.66 ? 1 : r1 < 0.8 ? 2 : r1 < 0.9 ? 3 : 4], L = h.l / 2, W = h.w / 2, fl = h.l * h.w > 70 ? 2 : 1 + Math.round(hash(h.z)), H = fl * 2.8, rise = W * (0.72 + 0.25 * hash(h.x)), y0 = h.y - 0.1, ca = Math.cos(h.yaw), sa = Math.sin(h.yaw);
    const quad = (b, pts, uv) => { const w = pts.map(([x, y, z]) => new THREE.Vector3(h.x + x * ca - z * sa, y0 + y, h.z + x * sa + z * ca)), n = new THREE.Vector3().subVectors(w[1], w[0]).cross(new THREE.Vector3().subVectors(w[2], w[0])).normalize(); for (const i of pts.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]) { b.P.push(w[i].x, w[i].y, w[i].z); b.U.push(uv[i][0], uv[i][1]); b.N.push(n.x, n.y, n.z); } };
    const wall = (a, b, len) => { const n = Math.max(1, Math.round(len / 3.6)), dr = Math.floor(hash(len, h.x) * n);
      quad(G[st], [[a[0], -1.6, a[1]], [b[0], -1.6, b[1]], [b[0], 0, b[1]], [a[0], 0, a[1]]], [[0.02, 0.44], [0.2, 0.44], [0.2, 0.5], [0.02, 0.5]]);   // plinth on the slope
      for (let f = 0; f < fl; f++) for (let i = 0; i < n; i++) { const u0 = i / n, u1 = (i + 1) / n, P = (u, y) => [a[0] + (b[0] - a[0]) * u, y, a[1] + (b[1] - a[1]) * u], v = f === 0 && i === dr ? 0 : 0.5; quad(G[st], [P(u0, f * 2.8), P(u1, f * 2.8), P(u1, (f + 1) * 2.8), P(u0, (f + 1) * 2.8)], [[0, v], [1, v], [1, v + 0.5], [0, v + 0.5]]); } };
    wall([L, W], [-L, W].map((v) => v), h.l); wall([-L, -W], [L, -W], h.l); wall([L, -W], [L, W], h.w); wall([-L, W], [-L, -W], h.w);
    for (const s of [-1, 1]) quad(G[st], [[s * L, H, -s * W], [s * L, H, s * W], [s * L, H + rise, 0]], [[0.02, 0.52], [0.2, 0.52], [0.11, 0.6]]);
    const o = 0.45, e = rise / W * o, sl = Math.hypot(W + o, rise + e) / 2.5; for (const s of [-1, 1]) quad(G.slate, [[-s * -(L + o), H - e, s * (W + o)], [-s * (L + o), H - e, s * (W + o)], [-s * (L + o), H + rise, 0], [-s * -(L + o), H + rise, 0]], [[0, 0], [h.l / 2.5, 0], [h.l / 2.5, sl], [0, sl]]);
    for (const s of h.l > 9 ? [-0.7, 0.62] : [0.6]) { const x = s * L, c = 0.36, y1 = H + rise + 0.9, y2 = H + rise * 0.6; for (const [p, q] of [[[-c, c], [c, c]], [[c, c], [c, -c]], [[c, -c], [-c, -c]], [[-c, -c], [-c, c]]]) quad(G.chim, [[x + p[0], y2, p[1]], [x + q[0], y2, q[1]], [x + q[0], y1, q[1]], [x + p[0], y1, p[1]]], [[0, 0], [0.3, 0], [0.3, 0.6], [0, 0.6]]); }
  }
  for (const [k, G] of cells) { const [i, j] = k.split(',').map(Number); for (const [m, b] of Object.entries(G)) if (b.P.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.U, 2)); const o = new THREE.Mesh(g, mats[m]); mats[m].side = THREE.DoubleSide; o.castShadow = o.receiveShadow = true; scene.add(o); range.add(o, (i + 0.5) * 260, (j + 0.5) * 260, 190, 1900); } }
}

// ------------------------------------------------------------------ pits, stands, crowd, boards, stream, cattle
function buildVenue(scene, track, crowd, tm, Q, range) {
  const B = new Batch(), L = track.length, ps = track.pitSide, half = track.half, pT = track.def.pitT, pa = [], flagSpots = [], occ = [];
  const lam = (o) => new THREE.MeshLambertMaterial(o);
  const mats = { wall: lam({ color: 0xe9e5d8 }), conc: lam({ map: concrete() }), dark: lam({ color: 0x171a1c }), glass: lam({ color: 0x24303a }), steel: lam({ color: 0x45494a }), wood: lam({ map: planks('#7d6a50') }), woodDark: lam({ map: planks('#54463a') }), roof: lam({ map: corrugated('#7b7f7a'), side: THREE.DoubleSide }), red: lam({ color: 0xa3231c }), stone: lam({ color: 0x8b867b }), yellow: lam({ color: 0xd9b13b }) };
  const P = (s, t) => track.pointAt(s, t, {}), W = (s, sd) => track.boundaryAt(s, sd);
  // no hoardings where the fence doubles back on itself inside a hairpin
  const tight = (s, side) => track.k[track.idx(s)] * side * W(s, side) > 0.3;
  const person = (s, t, up = 0, sc = 1, ex = 1) => { const p = P(s, t); crowd.add(p.x, p.y + up - 0.05, p.z, sc, ex); };
  // the long two-storey pit building beside the hill down from La Source, stepped to the slope
  for (let s = L - track.pitBefore, i = 0; s < L + track.pitAfter; s += 6, i++) {
    const m = s + 3, t = ps * pT, y = track.heightAtST(m, t, 0, 0), a = (k, g) => B.add(k, placeAt(g, track, m, t, 0, 0, y));
    a('wall', box(6.03, 1.0, 0.25, 0, 0, ps * 0.1)); a('dark', box(5.5, 2.3, 0.1, 0, 0.9, ps * 1.5)); a('wall', box(0.35, 3.3, 1.7, -2.85, 0, ps * 0.85)); a('wall', box(6.03, 3.2, 5, 0, -0.6, ps * 4.1));
    a('wall', box(6.03, 0.28, 7.6, 0, 3.2, ps * 3.1)); a('steel', box(6.03, 0.06, 0.06, 0, 4.4, ps * -0.5)); a('steel', box(6.03, 0.05, 0.05, 0, 3.95, ps * -0.5)); a('steel', box(0.07, 1.0, 0.07, 0, 3.45, ps * -0.5));
    a('glass', box(5.5, 1.5, 0.1, 0, 4.5, ps * 2.9)); a('wall', box(6.03, 3.0, 3.7, 0, 3.45, ps * 4.9)); a('red', box(6.03, 0.35, 0.12, 0, 5.95, ps * 2.98)); a('conc', box(6.1, 0.25, 6.6, 0, 6.45, ps * 4.0));
    for (let k = 0; k < 7; k++) if (rand() < 0.62) { const p = P(s + k * 0.86, t + ps * (0.1 + rand() * 2)); crowd.add(p.x, y + 3.45, p.z, 1, 0.9); }
    if (rand() < 0.65) person(s + rand() * 5, ps * (half + 4.2 + rand() * 3.4), 0, 1, 0.5);
    if (i % 2 === 0) tm.addBoard(m, t - ps * 0.06, ps, 5.6, 0.62, 2.55);
    if (i % 4 === 1) flagSpots.push([m, t + ps * 6, 9.4, ['be', 'fr', 'uk', 'it', 'de', 'nl', 'ch'][i % 7]]);
  }
  // race control and timing box over the line
  B.add('wall', placeAt(box(9, 3.6, 5.2, 0, 6.7, ps * 4.2), track, 1, ps * pT)); B.add('glass', placeAt(box(8.2, 1.5, 0.1, 0, 7.9, ps * 1.55), track, 1, ps * pT)); B.add('red', placeAt(box(9.6, 0.4, 5.8, 0, 10.3, ps * 4.2), track, 1, ps * pT)); flagSpots.push([1, ps * (pT + 4), 13.4, 'be']);
  { const p = P(1, ps * pT); pa.push(new THREE.Vector3(p.x, p.y + 9, p.z)); }
  // stands
  const stand = (s0, s1, side, { t0, rows = 10, roof = true }) => {
    for (let s = s0; s < s1; s += 6) {
      const m = s + 3, t = side * t0, y = track.heightAtST(m, t, ...(() => { const p = P(m, t); return [p.x, p.z]; })()), sl = (track.centreHeight(m + 3) - track.centreHeight(m - 3)) / 6,
        a = (k, g) => { const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) + q.getX(i) * sl); B.add(k, placeAt(g, track, m, t, 0, 0, y)); }, dep = rows * 0.85, top = 0.7 + rows * 0.42;
      const st = []; for (let r = 0; r < rows; r++) st.push(box(6.05, 1.5 + r * 0.42, 0.85, 0, -1, side * r * 0.85)); a('wood', mergeGeometries(st)); a('woodDark', box(6.05, top + 3.2, 0.25, 0, -1, side * dep));
      if (roof) { const g = new THREE.PlaneGeometry(6.1, dep + 2.4); g.rotateX(-Math.PI / 2); g.rotateX(side * -0.1); g.translate(0, top + 3, side * (dep / 2 - 0.6)); a('roof', g); a('steel', box(0.14, top + 2.6, 0.14, -3, 0, side * -0.4)); }
      for (let r = 0; r < rows; r++) for (let k = 0; k < 11; k++) if (rand() < 0.84) { const u = k * 0.55 + rand() * 0.2, p = P(s + u, side * (t0 + r * 0.85 + 0.1)); crowd.add(p.x, y + (u - 3) * sl + 0.02 + r * 0.42, p.z, 0.92, 1); }
      if (rand() < 0.85) tm.addBoard(m, side * (t0 - 0.55), side, 5.8, 0.95, 0.05);
    }
    const c = P((s0 + s1) / 2, side * (t0 + 4)); crowd.zone(c.x, c.z, (s1 - s0) * rows); occ.push([c.x, c.z, (s1 - s0) / 2 + 9]); pa.push(new THREE.Vector3(c.x, c.y + 8, c.z)); flagSpots.push([s0 + 3, side * (t0 + rows * 0.85), rows * 0.42 + 6.4, 'be'], [s1 - 3, side * (t0 + rows * 0.85), rows * 0.42 + 6.4, 'fr']);
  };
  const C = (n) => track.corner(n);
  stand(L - 90, L + 120, -ps, { t0: 15, rows: 14 });
  stand(C('La Source').s0 - 120, C('La Source').s0 - 24, -1, { t0: 16, rows: 9 });
  stand(C('Raidillon').s1 + 20, C('Raidillon').s1 + 92, 1, { t0: 15, rows: 9 });
  stand(C('Stavelot').s0 + 40, C('Stavelot').s0 + 118, -1, { t0: 21.5, rows: 7, roof: false });
  // people on the banks behind the fence: thick at the famous places, a scattering all round the lap
  const bank = (s0, s1, side, d, rows = 4) => { for (let s = s0; s < s1; s += 0.8) for (let r = 0; r < rows; r++) if (rand() < 0.6 * d * Q.crowd) { const t = side * (W(s, side) + 1.5 + r * 0.9 + rand() * 0.5), p = P(s + rand() * 0.6, t); if (occ.some(([x, z, R]) => (p.x - x) ** 2 + (p.z - z) ** 2 < R * R)) continue; crowd.add(p.x, p.y - 0.05, p.z, 1, 1); } const m = P((s0 + s1) / 2, side * (W((s0 + s1) / 2, side) + 3)); crowd.zone(m.x, m.z, (s1 - s0) * rows * d * 0.6); };
  for (const [n, a, b, o, i] of [['La Source', -260, 90, 1, 0], ['Eau Rouge', -110, 20, 1, 0.8], ['Raidillon', -30, 190, 0.9, 1], ['Kemmel', 0, 120, 0.4, 0.3], ['Les Combes', -150, 90, 1, 0.6], ['Haut de la Côte', 0, 0, 0.5, 0.3], ['Burnenville', -60, 40, 0.75, 0.25], ['Malmedy', -80, 60, 0.8, 0.4], ['Masta', -90, 40, 0.8, 0.6], ['Masta exit', 0, 80, 0.7, 0.5], ['Holowell', 0, 0, 0.5, 0.3], ['Stavelot', -60, 100, 1, 0.45], ['La Carrière', 0, 0, 0.35, 0.2], ['Blanchimont', -40, 40, 0.6, 0.3]]) { const c = C(n); bank(c.s0 + a, c.s1 + b, -c.dir, o); if (i) bank(c.s0 + a * 0.6, c.s1 + b * 0.6, c.dir, i); }
  for (let s = 260; s < L - 400; s += 14) for (const side of [-1, 1]) if (rand() < 0.3 * Q.crowd) for (let k = 0; k < 1 + rand() * 6; k++) person(s + rand() * 8, side * (W(s, side) + 1.6 + rand() * 2.5));
  // hoardings on the fence at the places the cameras went
  for (const [n, a, b, d] of [['La Source', -330, 60, 0.7], ['Eau Rouge', -60, 40, 0.6], ['Raidillon', 0, 220, 0.55], ['Les Combes', -260, 60, 0.7], ['Burnenville', -80, 40, 0.3], ['Malmedy', -120, 60, 0.5], ['Masta', -160, 0, 0.35], ['Stavelot', -140, 60, 0.6], ['Blanchimont', -60, 60, 0.35]]) { const c = C(n); for (let s = c.s0 + a; s < c.s1 + b; s += 6.6) for (const side of [-1, 1]) if (rand() < (side === -c.dir ? d : d * 0.45) && !(side === ps && track.inPits(s)) && !tight(s, side) && !tight(s + 9, side) && !tight(s - 9, side)) tm.addBoard(s, side * (W(s, side) - 0.25), side, 6, 1.1, 0.1); }
  for (let s = L - 260; s < L + 230; s += 6.4) if (rand() < 0.8) tm.addBoard(s, -ps * (W(s, -ps) - 0.25), -ps, 6, 0.95, 0.05);
  // village boards, corner names and distance markers
  const sg = makeSigns(scene, track);
  for (const [n, s] of [['BURNENVILLE', C('Burnenville').s0 - 40], ['MALMEDY', C('Malmedy').s0 - 160], ['MASTA', C('Masta').s0 - 130], ['STAVELOT', C('Holowell').s0 - 60], ['FRANCORBOIS', C('Blanchimont exit').s1 + 260]]) sg.add(n, s, 1, { w: 768, h: 192, bg: '#f3f1e8', fg: '#16161a', sw: 2.6, sh: 0.62, y0: 1.5, border: '#16161a', t: half + 3.2 });
  for (const c of track.corners) if (!c.quiet && Math.abs(c.angle) > 45) { for (const [d, l] of [[300, '300'], [200, '200'], [100, '100']]) sg.add(l, c.s0 - d, -c.dir, { w: 256, h: 192, bg: '#f4f2ea', fg: '#111', sw: 0.9, sh: 0.68, border: '#111', t: half + 2.4 }); sg.add(c.name.toUpperCase(), c.s0 - 340, -c.dir, { w: 1024, h: 192, bg: '#7d1c17', fg: '#f6efdc', sw: 4.2, sh: 0.8, y0: 1.7, border: '#f6efdc', t: W(c.s0 - 340, -c.dir) + 1.2 }); }
  sg.finish();
  // kilometre stones
  for (let k = 1; k < 14; k++) { B.add('wall', placeAt(box(0.22, 0.7, 0.42), track, k * 1000, W(k * 1000, 1) - 0.4)); B.add('yellow', placeAt(box(0.24, 0.16, 0.44, 0, 0.7, 0), track, k * 1000, W(k * 1000, 1) - 0.4)); }
  // Eau Rouge: the stream in its cutting, and the parapets of the little bridge
  { const s = 345, f = track.frameAt(s, {}), pts = []; for (const sd of [-1, 1]) { B.add('stone', placeAt(box(17, 1.3, 0.4, 0, -0.5, 0), track, s, sd * (half + 3.1))); B.add('wall', placeAt(box(17.3, 0.14, 0.52, 0, 0.8, 0), track, s, sd * (half + 3.1))); }
    const wm = new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.15, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2 }); for (const sd of [-1, 1]) { const Pp = [], I = []; for (let i = 0; i <= 14; i++) { const t = sd * (half + 3.6 + i * 3.5), w = 5 * Math.sin(i * 0.5) * (i / 14); for (const e of [-1.1, 1.1]) { const p = P(s + w + e, t); Pp.push(p.x, p.y + 0.06, p.z); } if (i) { const v = i * 2; I.push(v - 2, v - 1, v, v, v - 1, v + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3)); g.setIndex(I); g.computeVertexNormals(); wm.side = THREE.DoubleSide; scene.add(new THREE.Mesh(g, wm)); } }
  // lap scoreboard across from the pits, on the hillside above the stand
  { const s = 150, t = -ps * 27, y = P(s, t).y; B.add('woodDark', placeAt(box(17, 8.6, 0.8, 0, 4, 0), track, s, t, 0, 0, y)); for (const x of [-7.5, 7.5]) B.add('steel', placeAt(box(0.4, 5, 0.4, x, -0.5, 0), track, s, t, 0, 0, y)); const g = new THREE.PlaneGeometry(16, 8); g.rotateY(ps > 0 ? 0 : Math.PI); scene.add(new THREE.Mesh(placeAt(g, track, s, t + ps * 0.45, 8.3, 0, y), lam({ map: scoreboard() }))); const p = P(s, t); occ.push([p.x, p.z, 12]); }
  // paddock behind the pits: transporters and team cars
  const cols = [0x0d4f2b, 0x9c1b1b, 0x1d2f6b, 0x2b5d2e, 0xe8e2d0, 0x6b1f1f]; cols.forEach((c, i) => { mats['v' + i] = lam({ color: c }); });
  for (let i = 0; i < 11; i++) { const s = L - 80 + i * 21, t = ps * 30, y = P(s, t).y; B.add('v' + i % 6, placeAt(box(8.5, 2.5, 2.4, 0, 0.6, 0), track, s, t, 0, 0, y)); B.add('dark', placeAt(box(9, 0.6, 2.2, 0.4, 0, 0), track, s, t, 0, 0, y)); B.add('v' + i % 6, placeAt(box(1.9, 1.9, 2.3, 5.3, 0.6, 0), track, s, t, 0, 0, y)); for (let k = 0; k < 4; k++) person(s + rand() * 12, ps * (25 + rand() * 3), 0, 1, 0.3); }
  { const p = P(40, ps * 28); occ.push([p.x, p.z, 45]); const q = P(L - 50, ps * 28); occ.push([q.x, q.z, 45]); const r = P(130, ps * 28); occ.push([r.x, r.z, 45]); }
  // marshals with their flags, every 400 m
  for (let s = 300, k = 0; s < L - 100; s += 400, k++) { const side = k % 2 ? 1 : -1, t = side * (W(s, side) + 1.3); B.add('woodDark', placeAt(box(1.6, 2.1, 1.3), track, s, t)); B.add('roof', placeAt(box(2, 0.07, 1.7, 0, 2.1, 0), track, s, t)); person(s + 1.8, t, 0, 1, 0.4); person(s + 2.6, t, 0, 1, 0.4); }
  B.build(scene, mats);
  // spectators' cars in the fields near the popular corners; cattle in the others
  const free = (x, z, m = 24) => { if (track.isWood(x, z)) return false; const l = track.locate(x, z, -1, {}); if (Math.hypot(track.x[l.idx] - x, track.z[l.idx] - z) < m) return false; for (const [a, b, r] of occ) if ((x - a) ** 2 + (z - b) ** 2 < r * r) return false; for (const h of track.houses) if ((x - h.x) ** 2 + (z - h.z) ** 2 < 130) return false; return true; };
  const cars = [], camps = [], cows = [];
  for (let i = 0; i < Q.carLots * 1.6; i++) { const c = track.corners[Math.floor(rand() * track.corners.length)], s = c.apex + (rand() - 0.5) * 700, side = rand() < 0.5 ? -1 : 1, p = P(s, side * (30 + rand() * 60)), f = track.frameAt(s, {}), ca = Math.cos(f.h), sa = Math.sin(f.h); for (let r = 0; r < 2 + rand() * 3; r++) for (let k = 0; k < 8 + rand() * 12; k++) { const a = k * 2.7, b = side * r * 7, x = p.x + ca * a - sa * b, z = p.z + sa * a + ca * b; if (rand() < 0.85 && free(x, z) && Math.hypot(track.terrain(x + 8, z) - track.terrain(x - 8, z), track.terrain(x, z + 8) - track.terrain(x, z - 8)) < 2.2) cars.push([x, z, -f.h + Math.PI / 2 + (rand() - 0.5) * 0.12]); } }
  for (let i = 0; i < 160; i++) { const s = rand() * L, p = P(s, (rand() < 0.5 ? -1 : 1) * (32 + rand() * 60)); if (free(p.x, p.z, 28)) camps.push([p.x, p.z, rand() < 0.4 ? 0 : 1]); }
  drawCars(scene, track, cars); drawCamps(scene, track, camps);
  for (let i = 0; i < 46; i++) { const s = 2300 + rand() * 9000, side = rand() < 0.5 ? -1 : 1, p = P(s, side * (45 + rand() * 110)); for (let k = 0; k < 4 + rand() * 9; k++) { const x = p.x + (rand() - 0.5) * 50, z = p.z + (rand() - 0.5) * 50; if (free(x, z, 26)) cows.push([x, z]); } }
  if (cows.length) {
    const cg = mergeGeometries([box(1.5, 0.75, 0.6, 0, 0.7, 0), box(0.5, 0.38, 0.3, 0.98, 1.1, 0), box(0.12, 0.75, 0.12, 0.6, 0, 0.2), box(0.12, 0.75, 0.12, 0.6, 0, -0.2), box(0.12, 0.75, 0.12, -0.6, 0, 0.2), box(0.12, 0.75, 0.12, -0.6, 0, -0.2)].map((g) => g.toNonIndexed()));
    const cc = canvas(64, 64), cx = cc.getContext('2d'); cx.fillStyle = '#f2efe8'; cx.fillRect(0, 0, 64, 64); cx.fillStyle = '#1c1a19'; for (let i = 0; i < 7; i++) { cx.beginPath(); cx.ellipse(rand() * 64, rand() * 64, 6 + rand() * 10, 4 + rand() * 9, rand() * 3, 0, 7); cx.fill(); }
    const m = new THREE.InstancedMesh(cg, lam({ map: tex(cc) }), cows.length), o = new THREE.Object3D(); cows.forEach(([x, z], i) => { o.position.set(x, track.terrain(x, z), z); o.rotation.set(0, rand() * 6.28, 0); o.scale.setScalar(0.9 + rand() * 0.2); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (rand() < 0.4) m.setColorAt(i, new THREE.Color(0xb98a62)); else m.setColorAt(i, new THREE.Color(0xffffff)); }); m.castShadow = true; scene.add(m);
  }
  return { pa, flagSpots, occupied: occ };
}

export function buildArdennes(scene, track, crowd, Q) {
  const range = new Range();
  const ring = buildLand(scene, track);
  buildRoad(scene, track, range);
  const tm = makeBoards(scene, track, { pa: [], crowdBank: [] });
  const st = buildVenue(scene, track, crowd, tm, Q, range); tm.finishBoards();
  buildHouses(scene, track, range); buildRoadside(scene, track, range);
  const tv = tvSpots(track);
  const keep = (x, z) => { for (const c of tv) if ((x - c.pos.x) ** 2 + (z - c.pos.z) ** 2 < 225) return false; for (const [a, b, r] of st.occupied) if ((x - a) ** 2 + (z - b) ** 2 < r * r) return false; for (const h of track.houses) if ((x - h.x) ** 2 + (z - h.z) ** 2 < 81) return false; return true; };
  const trees = buildTrees(scene, track, Q, range, keep), bales = layBales(scene, track), flags = drawFlags(scene, track, st.flagSpots);
  return { structures: st, props: { bales, trees, update(t, cam) { flags(t); if (cam) { range.update(cam); ring.position.set(cam.x, 372, cam.z); } } } };
}
