// Tyre marks: rubber laid on tarmac/concrete when a tyre slides past its grip peak, locks or spins;
// flattened ruts on grass. One ring buffer of quads (oldest overwritten), one draw call for the field.
import * as THREE from 'three';

// How hard a tyre is sliding, 0..1: past-the-peak combined slip, plus lock-up and wheelspin.
export function slideOf(w, speed) {
  if (w.Fz <= 30 || !w.st) return 0;
  const past = Math.max(0, (w.rho - 1.05) / 1.1);
  const k = Math.abs(w.st.kappa), lock = Math.max(0, (k - 0.16) / 0.35);
  const load = Math.min(1.2, w.Fz / 1800);
  return Math.min(1, Math.max(past, lock) * (0.5 + 0.5 * load) * Math.min(1, (speed + Math.abs(w.st.vsx || 0)) / 4));
}

const MAX = 7000, STEP = 0.32, _v = new THREE.Vector3(), _q = new THREE.Quaternion();
export class SkidMarks {
  constructor(scene) {
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 4 * 3); this.col = new Float32Array(MAX * 4 * 4); this.uv = new Float32Array(MAX * 4 * 2);
    const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) { const v = i * 4, o = i * 6; idx[o] = v; idx[o + 1] = v + 2; idx[o + 2] = v + 1; idx[o + 3] = v + 1; idx[o + 4] = v + 2; idx[o + 5] = v + 3; }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aUv = new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('color', this.aCol); g.setAttribute('uv', this.aUv);
    g.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, alphaMap: treadAlpha(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -2;
    scene.add(this.mesh);
    this.head = 0; this.count = 0; this.trails = new Map(); this.dirtyLo = Infinity; this.dirtyHi = -1;
  }
  dispose(scene) { scene.remove(this.mesh); this.geo.dispose(); this.mesh.material.dispose(); }
  clear() { this.head = 0; this.count = 0; this.trails.clear(); this.geo.setDrawRange(0, 0); }

  update(cars) {
    for (const c of cars) {
      let tr = this.trails.get(c); if (!tr) { tr = c.wheels.map(() => ({ on: false, p: new THREE.Vector3(), l: new THREE.Vector3(), r: new THREE.Vector3(), a: 0, v: 0 })); this.trails.set(c, tr); }
      const q = c.q, sp = c.speed;
      c.wheels.forEach((w, i) => {
        const t = tr[i];
        const surf = w.surf ?? 0, soft = surf === 1 || surf === 3;
        let a = slideOf(w, sp);
        let r = 0.02, gg = 0.02, b = 0.02, alpha = Math.min(0.85, a * 0.95);
        if (soft) { a = w.Fz > 30 && sp > 2.5 ? Math.max(0.35, a) : 0; r = 0.13; gg = 0.1; b = 0.05; alpha = a * 0.55; }
        if (alpha < 0.03 || w.Fz <= 30) { t.on = false; return; }
        // tyre's lateral axis in the world (steered for fronts), laid flat-ish on the road
        const s = Math.sin(w.steer || 0), cs = Math.cos(w.steer || 0);
        const lx = -s, lz = cs;                                    // body-frame right of the wheel plane
        _v.set(lx, 0, lz).applyQuaternion(_q.set(q.x, q.y, q.z, q.w));
        const rx = _v.x, ry = _v.y, rz = _v.z;
        const hw = w.width * 0.5 * (soft ? 1.1 : 0.92);
        const cx = w.contact.x, cy = w.contact.y + 0.012, cz = w.contact.z;
        const Lx = cx - rx * hw, Ly = cy - ry * hw, Lz = cz - rz * hw, Rx = cx + rx * hw, Ry = cy + ry * hw, Rz = cz + rz * hw;
        if (!t.on) { t.on = true; t.p.set(cx, cy, cz); t.l.set(Lx, Ly, Lz); t.r.set(Rx, Ry, Rz); t.a = alpha; t.v = 0; return; }
        const d = Math.hypot(cx - t.p.x, cz - t.p.z);
        if (d > 9) { t.p.set(cx, cy, cz); t.l.set(Lx, Ly, Lz); t.r.set(Rx, Ry, Rz); t.a = alpha; return; } // reset/teleport
        if (d < STEP) return;
        const v1 = t.v + d / (w.width * 4);
        this.quad(t.l, t.r, Lx, Ly, Lz, Rx, Ry, Rz, t.a, alpha, t.v, v1, r, gg, b);
        t.p.set(cx, cy, cz); t.l.set(Lx, Ly, Lz); t.r.set(Rx, Ry, Rz); t.a = alpha; t.v = v1 % 64;
      });
    }
    this.flush();
  }
  quad(l, r, Lx, Ly, Lz, Rx, Ry, Rz, a0, a1, v0, v1, cr, cg, cb) {
    const i = this.head, p = i * 12, c = i * 16, u = i * 8;
    const P = this.pos, C = this.col, U = this.uv;
    P[p] = l.x; P[p + 1] = l.y; P[p + 2] = l.z; P[p + 3] = r.x; P[p + 4] = r.y; P[p + 5] = r.z;
    P[p + 6] = Lx; P[p + 7] = Ly; P[p + 8] = Lz; P[p + 9] = Rx; P[p + 10] = Ry; P[p + 11] = Rz;
    const j = 0.85 + Math.random() * 0.15; // patchy rubber
    for (let k = 0; k < 4; k++) { C[c + k * 4] = cr; C[c + k * 4 + 1] = cg; C[c + k * 4 + 2] = cb; C[c + k * 4 + 3] = (k < 2 ? a0 : a1) * j; }
    U[u] = 0; U[u + 1] = v0; U[u + 2] = 1; U[u + 3] = v0; U[u + 4] = 0; U[u + 5] = v1; U[u + 6] = 1; U[u + 7] = v1;
    this.dirtyLo = Math.min(this.dirtyLo, i); this.dirtyHi = Math.max(this.dirtyHi, i);
    this.head = (i + 1) % MAX; this.count = Math.min(MAX, this.count + 1);
    if (this.head === 0) { this.flush(); }
  }
  flush() {
    if (this.dirtyHi < 0) return;
    const lo = this.dirtyLo, n = this.dirtyHi - lo + 1;
    for (const [a, sz] of [[this.aPos, 12], [this.aCol, 16], [this.aUv, 8]]) { a.clearUpdateRanges(); a.addUpdateRange(lo * sz, n * sz); a.needsUpdate = true; }
    this.geo.setDrawRange(0, this.count * 6);
    this.dirtyLo = Infinity; this.dirtyHi = -1;
  }
}

// Tread pattern across the mark (u) — cross-ply grooves, repeated along it (v).
function treadAlpha() {
  const W = 64, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgb(0,0,0)'); g.addColorStop(0.12, 'rgb(200,200,200)'); g.addColorStop(0.5, 'rgb(255,255,255)'); g.addColorStop(0.88, 'rgb(200,200,200)'); g.addColorStop(1, 'rgb(0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(0,0,0,0.55)';
  for (const f of [0.3, 0.5, 0.7]) x.fillRect(f * W - 2, 0, 4, H);   // circumferential grooves
  for (let y = 0; y < H; y += 8) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, y, W, 2); }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  return t;
}
