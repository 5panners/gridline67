// The starter: a 1960s race official (navy blazer with an armband, grey flannels, flat cap, moustache) at the side of
// the road just ahead of the front row. In 1967 there were no lights: he raised the Union flag for the last seconds
// and dropped it to start the race; at the finish the chequered flag was waved at the winner and each car after.
//
// Built from a jointed skeleton (pelvis, spine, chest, neck, head, shoulders, elbows, wrists, hips, knees, ankles),
// each bone's parts merged into one vertex-coloured mesh. Every joint angle is driven by a damped spring toward the
// pose of the moment, so movements accelerate, overshoot a touch and settle like a person's. The flag is a cloth
// simulation (Verlet particles with stretch, shear and bend constraints, gravity, wind and air pressure on each
// face) pinned along the staff, so it swishes, trails and flutters from the real motion of his arm.
// A small inset camera shows him close up at the start and the finish (drawn by main.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flag } from './textures.js';

const C = {
  blazer: 0x1b2438, blazerDk: 0x121827, flannel: 0x6c6d70, shirt: 0xf0efe8, tie: 0x6e1420, tieStripe: 0xb59a52,
  skin: 0xd6a184, skinDk: 0xbd8a6e, lip: 0xa86a5e, hair: 0x9a958c, brow: 0x6d665c, eye: 0x1c1a18, white: 0xf4f2ea,
  shoe: 0x17110c, cap: 0x55503f, capDk: 0x403c30, brass: 0xc9a54a, sock: 0x26272b, staff: 0x6b4a2a,
};

// ------------------------------------------------------------------ geometry helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function place(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  return geo.applyMatrix4(_m);
}
function tint(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') geo.deleteAttribute(k);
  return geo.index ? geo : geo.setIndex([...Array(n).keys()]);
}
const sph = (r, w = 14, h = 10, ...a) => new THREE.SphereGeometry(r, w, h, ...a);
const cyl = (r0, r1, h, n = 14, open = false) => new THREE.CylinderGeometry(r0, r1, h, n, 1, open);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cap = (r, l, n = 12) => new THREE.CapsuleGeometry(r, l, 4, n);
// a body shell from a profile of [radius, y] pairs (lathe about y), flattened front-to-back by sz
const shell = (prof, sz, n = 20) => place(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), n), 0, 0, 0, 0, 0, 0, 1, 1, sz);

function armbandTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#f2efe6'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#b2172a'; x.font = 'bold 34px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('STARTER', 128, 34);
  x.fillRect(0, 4, 256, 4); x.fillRect(0, 56, 256, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1); return t;
}

// ------------------------------------------------------------------ spring-driven joint channels
class Spring {
  constructor(v = 0) { this.v = v; this.vel = 0; }
  step(target, k, dt) { const c = 2 * Math.sqrt(k) * 0.82; this.vel += (k * (target - this.v) - c * this.vel) * dt; this.v += this.vel * dt; }
}

// ------------------------------------------------------------------ cloth (the flag)
class Cloth {
  constructor(scene, w, h, nx, ny) {
    this.nx = nx; this.ny = ny; const n = (nx + 1) * (ny + 1);
    this.geo = new THREE.PlaneGeometry(w, h, nx, ny);
    const P0 = this.geo.attributes.position.array.slice();
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3);
    this.rest = { dx: w / nx, dy: h / ny };
    const C = [], id = (i, j) => j * (nx + 1) + i, add = (a, b, k) => C.push(a, b, Math.hypot(P0[a * 3] - P0[b * 3], P0[a * 3 + 1] - P0[b * 3 + 1]), k);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      if (i < nx) add(id(i, j), id(i + 1, j), 1);
      if (j < ny) add(id(i, j), id(i, j + 1), 1);
      if (i < nx && j < ny) { add(id(i, j), id(i + 1, j + 1), 0.7); add(id(i + 1, j), id(i, j + 1), 0.7); }
      if (i < nx - 1) add(id(i, j), id(i + 2, j), 0.25);
      if (j < ny - 1) add(id(i, j), id(i, j + 2), 0.25);
    }
    this.c = new Float32Array(C);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    scene.add(this.mesh);
    this.pin = new Float32Array((ny + 1) * 3); this.pinOld = new Float32Array((ny + 1) * 3);
    this.A = new Float32Array(n * 3);
    this.ready = false; this.t = 0; this.floor = -1e9;
  }
  // the hoist edge (column 0, top to bottom) follows the staff: a = top of the flag (staff tip), b = bottom of the hoist
  setPins(a, b) {
    this.pinOld.set(this.pin);
    for (let j = 0; j <= this.ny; j++) { const u = j / this.ny; this.pin[j * 3] = a.x + (b.x - a.x) * u; this.pin[j * 3 + 1] = a.y + (b.y - a.y) * u; this.pin[j * 3 + 2] = a.z + (b.z - a.z) * u; }
    if (!this.ready) {   // lay it out flat beside the staff, then let it settle
      this.pinOld.set(this.pin);
      for (let j = 0; j <= this.ny; j++) for (let i = 0; i <= this.nx; i++) {
        const k = (j * (this.nx + 1) + i) * 3;
        this.p[k] = this.pin[j * 3] + i * this.rest.dx; this.p[k + 1] = this.pin[j * 3 + 1] - i * 0.01; this.p[k + 2] = this.pin[j * 3 + 2];
      }
      this.o.set(this.p); this.ready = true;
      for (let k = 0; k < 120; k++) this.sub(1 / 240, 1);
    }
  }
  sub(h, f) {
    const P = this.p, O = this.o, nx = this.nx, ny = this.ny, N = (nx + 1) * (ny + 1), A = this.A;
    // a breeze across the airfield, with gusts
    const t = (this.t += h), g = 1 + 0.45 * Math.sin(t * 1.3) + 0.25 * Math.sin(t * 3.7 + 1);
    const wx = 4.2 * g, wy = 0.3 * Math.sin(t * 2.1), wz = 2.4 * g;
    // air pressure on each quad, from its normal and the air speed relative to the cloth there
    A.fill(0);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = (j * (nx + 1) + i) * 3, b = a + 3, c = a + (nx + 1) * 3, d = c + 3;
      const ux = P[d] - P[a], uy = P[d + 1] - P[a + 1], uz = P[d + 2] - P[a + 2], vx = P[c] - P[b], vy = P[c + 1] - P[b + 1], vz = P[c + 2] - P[b + 2];
      let nxx = uy * vz - uz * vy, nyy = uz * vx - ux * vz, nzz = ux * vy - uy * vx; const l = Math.hypot(nxx, nyy, nzz) || 1; nxx /= l; nyy /= l; nzz /= l;
      const vcx = (P[a] - O[a] + P[d] - O[d]) / (2 * h), vcy = (P[a + 1] - O[a + 1] + P[d + 1] - O[d + 1]) / (2 * h), vcz = (P[a + 2] - O[a + 2] + P[d + 2] - O[d + 2]) / (2 * h);
      const rx = wx - vcx, ry = wy - vcy, rz = wz - vcz, k = 8 * (rx * nxx + ry * nyy + rz * nzz);
      for (const q of [a, b, c, d]) { A[q] += nxx * k + rx * 0.25; A[q + 1] += nyy * k + ry * 0.25; A[q + 2] += nzz * k + rz * 0.25; }
    }
    const h2 = h * h, damp = 0.992;
    for (let q = 0; q < N * 3; q += 3) {
      const x = P[q], y = P[q + 1], z = P[q + 2];
      P[q] += (x - O[q]) * damp + A[q] * 0.25 * h2; P[q + 1] += (y - O[q + 1]) * damp + (A[q + 1] * 0.25 - 9.8) * h2; P[q + 2] += (z - O[q + 2]) * damp + A[q + 2] * 0.25 * h2;
      O[q] = x; O[q + 1] = y; O[q + 2] = z;
      if (P[q + 1] < this.floor) P[q + 1] = this.floor;   // lies on the grass rather than through it
    }
    const Cn = this.c, pin = this.pin, pinO = this.pinOld, W = nx + 1;
    for (let it = 0; it < 4; it++) {
      for (let j = 0; j <= ny; j++) { const q = j * W * 3, r = j * 3; P[q] = pinO[r] + (pin[r] - pinO[r]) * f; P[q + 1] = pinO[r + 1] + (pin[r + 1] - pinO[r + 1]) * f; P[q + 2] = pinO[r + 2] + (pin[r + 2] - pinO[r + 2]) * f; }
      for (let k = 0; k < Cn.length; k += 4) {
        const ia = Cn[k], ib = Cn[k + 1], a = ia * 3, b = ib * 3, L = Cn[k + 2], st = Cn[k + 3];
        const ma = ia % W === 0 ? 0 : 1, mb = ib % W === 0 ? 0 : 1, w = ma + mb; if (!w) continue;   // pinned points don't move
        const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], d = Math.hypot(dx, dy, dz) || 1e-6;
        const corr = (d - L) / d * st / w;
        P[a] += dx * corr * ma; P[a + 1] += dy * corr * ma; P[a + 2] += dz * corr * ma;
        P[b] -= dx * corr * mb; P[b + 1] -= dy * corr * mb; P[b + 2] -= dz * corr * mb;
      }
    }
  }
  step(dt) {
    const n = Math.min(12, Math.max(1, Math.ceil(dt * 240))), h = dt / n;
    for (let k = 1; k <= n; k++) this.sub(h, k / n);
    this.geo.attributes.position.needsUpdate = true; this.geo.computeVertexNormals();
  }
}

// ------------------------------------------------------------------ the man
export class Starter {
  constructor(scene, track) {
    const L = track.length, side = -track.pitSide || 1;   // the side away from the pits
    const s = L - 2.5, t = side * (track.half + 0.9);
    const p = track.pointAt(s, t, {}), f = track.frameAt(s, {});
    const root = this.root = new THREE.Group();
    root.position.set(p.x, p.y, p.z);
    // faces back down the grid, turned a little toward the middle of the road
    const fx = -Math.cos(f.h) - f.rx * side * 0.45, fz = -Math.sin(f.h) - f.rz * side * 0.45;
    this.baseYaw = root.rotation.y = Math.atan2(fx, fz);
    scene.add(root);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
    this.build();
    // the flag: cloth on the staff; Union flag at the start, chequered at the finish
    this.cloth = new Cloth(scene, 0.92, 0.56, 16, 9);
    this.flagTex = { nat: flag(track.def.flag || 'uk'), chq: flag('chequered') };
    this.cloth.mat.map = this.flagTex.nat; this.flagKind = 'nat'; this.cloth.floor = p.y + 0.02;
    // inset camera: low and to one side, looking past him down the grid
    const fw = { x: Math.cos(f.h), z: Math.sin(f.h) };
    this.cam = new THREE.PerspectiveCamera(36, 1.5, 0.3, 400);
    this.cam.position.set(p.x + fw.x * 2.6 + f.rx * side * 4.2, p.y + 1.2, p.z + fw.z * 2.6 + f.rz * side * 4.2);
    this.cam.lookAt(p.x - fw.x * 2.2 - f.rx * side * 0.9, p.y + 1.55, p.z - fw.z * 2.2 - f.rz * side * 0.9);
    this.state = 'idle'; this.t = 0; this.time = 0;
    this.ch = {}; this.lookYaw = new Spring(0); this.lookPitch = new Spring(0); this.rootDrop = new Spring(0); this.yaw = new Spring(0);
    this._tip = new THREE.Vector3(); this._low = new THREE.Vector3(); this._tgt = new THREE.Vector3();
  }

  build() {
    const bones = this.bones = {};
    const B = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); (parent ? bones[parent] : this.root).add(g); bones[name] = g; g.userData.parts = []; };
    const part = (bone, geo, col) => bones[bone].userData.parts.push(tint(geo, col));
    // skeleton (metres; the model faces +z, his right is +x)
    B('pelvis', null, 0, 0.955, 0);
    B('spine', 'pelvis', 0, 0.06, 0); B('chest', 'spine', 0, 0.21, 0); B('neck', 'chest', 0, 0.29, 0.005); B('head', 'neck', 0, 0.085, 0.01);
    for (const [sd, sx] of [['L', -1], ['R', 1]]) {
      B('sh' + sd, 'chest', sx * 0.185, 0.235, -0.005); B('el' + sd, 'sh' + sd, 0, -0.3, 0); B('wr' + sd, 'el' + sd, 0, -0.265, 0);
      B('hip' + sd, 'pelvis', sx * 0.093, -0.03, 0); B('kn' + sd, 'hip' + sd, 0, -0.445, 0); B('an' + sd, 'kn' + sd, 0, -0.42, 0);
    }
    // --- legs: flannel trousers with turn-ups, dark socks, polished black shoes
    for (const sd of ['L', 'R']) {
      part('hip' + sd, place(cyl(0.083, 0.064, 0.47), 0, -0.22, 0), C.flannel);
      part('hip' + sd, sph(0.083, 14, 8), C.flannel);
      part('kn' + sd, sph(0.064, 12, 8), C.flannel);
      part('kn' + sd, place(cyl(0.062, 0.058, 0.4), 0, -0.2, 0.004), C.flannel);
      part('kn' + sd, place(cyl(0.064, 0.064, 0.025), 0, -0.39, 0.004), C.flannel);   // turn-up
      part('an' + sd, place(cyl(0.042, 0.045, 0.06, 10), 0, 0.01, 0), C.sock);
      part('an' + sd, place(sph(0.055), 0, -0.035, 0.045, 0, 0, 0, 0.92, 0.62, 2.0), C.shoe);
      part('an' + sd, place(box(0.1, 0.022, 0.27), 0, -0.064, 0.045), C.shoe);           // sole
    }
    // --- torso: blazer (shell, shoulders, skirt, lapels), shirt, tie, brass buttons, pocket square
    part('pelvis', shell([[0.0, -0.12], [0.165, -0.12], [0.175, -0.02], [0.168, 0.07], [0.0, 0.07]], 0.68), C.flannel);
    part('pelvis', shell([[0.177, -0.2], [0.176, -0.08], [0.17, 0.04], [0.16, 0.09]], 0.7, 24), C.blazer);
    part('spine', shell([[0.0, -0.02], [0.158, -0.02], [0.152, 0.08], [0.162, 0.2], [0.0, 0.22]], 0.68), C.blazer);
    part('chest', shell([[0.0, -0.02], [0.166, -0.02], [0.183, 0.1], [0.19, 0.19], [0.17, 0.25], [0.11, 0.3], [0.0, 0.31]], 0.66), C.blazer);
    for (const sx of [-1, 1]) part('chest', place(sph(0.072), sx * 0.178, 0.228, -0.005, 0, 0, 0, 1, 0.9, 1), C.blazer);
    part('chest', place(box(0.11, 0.2, 0.012), 0, 0.2, 0.118), C.shirt);
    for (const sx of [-1, 1]) {
      part('chest', place(box(0.085, 0.27, 0.018), sx * 0.062, 0.16, 0.12, -0.08, 0, sx * 0.42), C.blazerDk);   // lapels
      part('neck', place(box(0.05, 0.035, 0.012), sx * 0.028, -0.01, 0.052, 0, sx * 0.5, -sx * 0.5), C.shirt); // collar points
    }
    part('neck', place(new THREE.TorusGeometry(0.052, 0.014, 8, 18), 0, -0.012, 0.004, Math.PI / 2), C.shirt);
    part('chest', place(box(0.036, 0.2, 0.008), 0, 0.19, 0.127, 0.02), C.tie);
    part('chest', place(box(0.042, 0.03, 0.022), 0, 0.282, 0.124), C.tie);
    for (const y of [0.16, 0.22]) part('chest', place(box(0.038, 0.006, 0.009), 0, y, 0.132, 0, 0, 0.6), C.tieStripe);
    part('chest', place(sph(0.011, 8, 6), 0.012, 0.03, 0.116), C.brass);
    part('spine', place(sph(0.011, 8, 6), 0.012, 0.17, 0.112), C.brass);
    part('chest', place(box(0.06, 0.012, 0.012), -0.1, 0.2, 0.117), C.blazerDk);
    part('chest', place(box(0.04, 0.02, 0.008), -0.1, 0.213, 0.12, 0, 0, 0.2), C.white);
    // --- neck & head: face, ears, moustache, eyes, brows; grey hair under a tweed flat cap
    part('neck', place(cyl(0.048, 0.052, 0.1, 12), 0, 0.03, 0), C.skin);
    part('head', place(sph(0.1, 20, 14), 0, 0.09, 0, 0, 0, 0, 0.88, 1.08, 0.98), C.skin);
    part('head', place(sph(0.075, 16, 10), 0, 0.035, 0.028, 0, 0, 0, 0.98, 0.95, 1.0), C.skin);
    part('head', place(sph(0.03, 10, 8), 0, 0.0, 0.07, 0, 0, 0, 1.2, 0.8, 0.9), C.skin);
    part('head', place(new THREE.ConeGeometry(0.018, 0.045, 8), 0, 0.085, 0.104, Math.PI / 2 + 0.35, 0, 0), C.skinDk);
    part('head', place(sph(0.017, 8, 6), 0, 0.068, 0.108, 0, 0, 0, 1.15, 0.8, 1), C.skinDk);
    part('head', place(box(0.06, 0.012, 0.018), 0, 0.054, 0.1, 0.15), C.hair);     // moustache
    part('head', place(box(0.04, 0.006, 0.01), 0, 0.036, 0.094), C.lip);
    for (const sx of [-1, 1]) {
      part('head', place(sph(0.024, 10, 8), sx * 0.089, 0.085, -0.005, 0, 0, 0, 0.45, 1, 0.8), C.skinDk);
      part('head', place(sph(0.011, 8, 6), sx * 0.034, 0.105, 0.087, 0, 0, 0, 1.2, 0.8, 0.6), C.white);
      part('head', place(sph(0.0065, 8, 6), sx * 0.034, 0.105, 0.094), C.eye);
      part('head', place(box(0.032, 0.007, 0.01), sx * 0.035, 0.122, 0.092, 0, 0, sx * -0.12), C.brow);
      part('head', place(box(0.012, 0.05, 0.05), sx * 0.083, 0.11, -0.01), C.hair);
    }
    part('head', place(sph(0.094, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), 0, 0.12, -0.012, 0, 0, 0, 1.0, 0.55, 1.08), C.hair);
    part('head', place(sph(0.108, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.152, 0.004, -0.1, 0, 0, 1.0, 0.42, 1.12), C.cap);
    part('head', place(cyl(0.104, 0.108, 0.022, 20), 0, 0.153, 0.004, -0.1), C.capDk);
    part('head', place(sph(0.07, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.152, 0.11, -0.12, 0, 0, 1.25, 0.14, 0.85), C.capDk);
    // --- arms: blazer sleeves with cuffs, shirt cuffs, hands
    for (const sd of ['L', 'R']) {
      part('sh' + sd, place(cap(0.058, 0.2), 0, -0.15, 0), C.blazer);
      part('el' + sd, sph(0.052, 12, 8), C.blazer);
      part('el' + sd, place(cyl(0.05, 0.047, 0.23, 12), 0, -0.115, 0), C.blazer);
      part('el' + sd, place(cyl(0.049, 0.049, 0.02, 12), 0, -0.226, 0), C.blazerDk);
      part('el' + sd, place(cyl(0.037, 0.037, 0.022, 10), 0, -0.24, 0), C.shirt);
      part('wr' + sd, place(cyl(0.028, 0.03, 0.04, 10), 0, 0.0, 0), C.skin);
    }
    // right hand: a fist round the staff (the staff runs along the hand's -y)
    part('wrR', place(box(0.075, 0.085, 0.07), 0, -0.065, 0.004), C.skin);
    for (let i = 0; i < 4; i++) part('wrR', place(cap(0.012, 0.03, 6), -0.03 + i * 0.02, -0.075, 0.042, 0, 0, Math.PI / 2), C.skinDk);
    part('wrR', place(cap(0.012, 0.03, 6), 0.03, -0.045, 0.03, 0.6, 0, 0.3), C.skin);
    // left hand: open, fingers together
    part('wrL', place(box(0.078, 0.09, 0.026), 0, -0.06, 0), C.skin);
    for (let i = 0; i < 4; i++) part('wrL', place(cap(0.0095, 0.05 - Math.abs(i - 1.5) * 0.008, 6), -0.027 + i * 0.018, -0.13, 0.002), C.skin);
    part('wrL', place(cap(0.011, 0.035, 6), 0.045, -0.06, 0.012, 0.3, 0, -0.6), C.skin);
    // the staff: varnished wood with a brass finial, held in the right fist
    part('wrR', place(cyl(0.011, 0.011, 0.86, 8), 0, -0.4, 0.004), C.staff);
    part('wrR', place(sph(0.017, 8, 6), 0, -0.835, 0.004), C.brass);
    for (const name in bones) {
      const ps = bones[name].userData.parts; if (!ps.length) continue;
      const m = new THREE.Mesh(mergeGeometries(ps), this.mat); m.castShadow = true; m.receiveShadow = true; bones[name].add(m);
    }
    // armband on the left sleeve
    const band = new THREE.Mesh(cyl(0.061, 0.061, 0.075, 18, true), new THREE.MeshStandardMaterial({ map: armbandTex(), roughness: 0.8, side: THREE.DoubleSide }));
    band.position.set(0, -0.11, 0); band.rotation.y = Math.PI * 0.55; bones.shL.add(band);
    // the flag's hoist runs along the staff's outer part (hand space)
    this.hoistTop = new THREE.Vector3(0.012, -0.83, 0.004); this.hoistLow = new THREE.Vector3(0.012, -0.27, 0.004);
  }

  // 'idle' (flag furled up in front of him), 'raised' (flag aloft, left palm to the grid), 'drop' (the start),
  // 'chequer' (waving at the line)
  set(state) { if (state !== this.state) { this.state = state; this.t = 0; } }

  pose(st, t) {
    // joint targets (radians), name_axis. Shoulder z>0 raises the right arm out sideways (z<0 the left), shoulder
    // x<0 swings an arm forward, elbow x<0 bends, spine/chest x>0 lean forward, hip x<0 lifts a leg forward, knee x>0 bends.
    const breath = Math.sin(this.time * 1.7) * 0.018, sway = Math.sin(this.time * 0.45);
    const P = { chest_x: breath, pelvis_z: sway * 0.018, spine_z: -sway * 0.012, hipL_z: -0.03, hipR_z: 0.03,
      knL_x: 0.05 + Math.max(0, sway) * 0.06, knR_x: 0.05 + Math.max(0, -sway) * 0.06, shL_z: -0.1, elL_x: -0.25, shR_z: 0.12 };
    if (st === 'idle') Object.assign(P, { shR_x: -0.15, shR_z: 0.32, elR_x: -1.25, wrR_x: -1.5, wrR_z: 0.45, shL_x: 0.05 });   // furled flag held upright at his right side
    else if (st === 'raised') {
      const shiver = Math.sin(this.time * 23) * 0.01;   // held at full stretch
      Object.assign(P, { shR_z: 2.72 + shiver, shR_x: -0.12, elR_x: -0.12, wrR_x: 0.08, wrR_z: 0.1,
        shL_x: -1.38, shL_z: -0.12, elL_x: -0.12, wrL_x: 1.2, spine_x: -0.05, chest_x: -0.06 + breath, hipL_x: -0.05, knL_x: 0.04 });
    } else if (st === 'drop') {
      if (t < 0.09) Object.assign(P, { shR_z: 2.95, shR_x: 0.1, elR_x: -0.05, wrR_x: 0.25, shL_x: -1.35, shL_z: -0.1, elL_x: -0.1, wrL_x: 1.1, chest_x: -0.1 });
      else if (t < 1.3) Object.assign(P, { shR_z: 0.32, shR_x: -1.25, elR_x: -0.15, wrR_x: -0.55, wrR_z: 0.2,
        shL_x: 0.55, shL_z: -0.45, elL_x: -0.4, spine_x: 0.22, chest_x: 0.14, hipR_x: -0.45, knR_x: 0.55, hipL_x: 0.25, knL_x: 0.25, anR_x: -0.1 });
      else Object.assign(P, { shR_x: -0.3, elR_x: -1.3, wrR_x: -1.2, shR_z: 0.15, shL_z: -0.12, spine_x: 0.04 });
    } else if (st === 'chequer') {
      const w = t * 7.5;   // a vigorous figure-of-eight above his head
      Object.assign(P, { shR_z: 2.45 + Math.sin(w) * 0.42, shR_x: -0.25 + Math.cos(w) * 0.32, elR_x: -0.35 - Math.sin(w * 2) * 0.22, wrR_z: Math.sin(w - 0.9) * 0.6, wrR_x: Math.cos(w - 0.9) * 0.3,
        shL_z: -0.35, shL_x: -0.2, elL_x: -0.8, spine_z: Math.sin(w) * 0.04, chest_x: -0.05, knL_x: 0.12 + Math.sin(w * 2) * 0.05, knR_x: 0.12 - Math.sin(w * 2) * 0.05 });
    }
    return P;
  }

  update(dt, cars, camPos, close) {
    dt = Math.min(dt, 0.05); this.t += dt; this.time += dt;
    const near = close || !camPos || camPos.distanceToSquared(this.root.position) < 180 * 180;
    if (!near && this.cloth.ready) return;   // nobody can see him: skip the work
    const st = this.state, P = this.pose(st, this.t);
    const k = st === 'drop' ? (this.t < 1.3 ? 260 : 60) : st === 'chequer' ? 220 : st === 'raised' ? 70 : 40;   // quick, decisive moves are stiffer
    const n = Math.max(1, Math.ceil(dt / 0.006)), h = dt / n;
    for (const key in P) if (!this.ch[key]) this.ch[key] = new Spring(0);
    for (const key in this.ch) {
      const s = this.ch[key], tg = P[key] || 0;
      for (let i = 0; i < n; i++) s.step(tg, k, h);
      const u = key.indexOf('_'), b = this.bones[key.slice(0, u)]; if (b) b.rotation[key.slice(u + 1)] = s.v;
    }
    // a little crouch for the drop, a bounce while waving
    const crouch = st === 'drop' && this.t > 0.09 && this.t < 1.3 ? 0.07 : st === 'chequer' ? 0.03 + Math.sin(this.t * 15) * 0.012 : 0;
    for (let i = 0; i < n; i++) this.rootDrop.step(crouch, 120, h);
    this.bones.pelvis.position.y = 0.955 - this.rootDrop.v;
    // he watches the nearest car (the nearest moving one once the race is on)
    let tgtYaw = 0, tgtPitch = 0;
    if (cars && cars.length) {
      let best = null, bd = 90 * 90;
      for (const c of cars) { const d = (c.pos.x - this.root.position.x) ** 2 + (c.pos.z - this.root.position.z) ** 2; if (d < bd && (c.speed > 2 || st === 'idle' || st === 'raised')) { bd = d; best = c; } }
      if (best) {
        this._tgt.set(best.pos.x, best.pos.y + 0.4, best.pos.z); this.root.worldToLocal(this._tgt);
        tgtYaw = Math.max(-1.5, Math.min(1.5, Math.atan2(this._tgt.x, this._tgt.z)));
        tgtPitch = Math.max(-0.4, Math.min(0.2, -Math.atan2(this._tgt.y - 1.65, Math.hypot(this._tgt.x, this._tgt.z))));
      }
    }
    for (let i = 0; i < n; i++) { this.lookYaw.step(tgtYaw, 30, h); this.lookPitch.step(tgtPitch, 30, h); this.yaw.step(Math.abs(tgtYaw) > 1.0 ? tgtYaw * 0.35 : 0, 6, h); }
    this.root.rotation.y = this.baseYaw + this.yaw.v;   // the whole body turns when the car gets far round
    const ly = this.lookYaw.v - this.yaw.v;
    this.bones.neck.rotation.y = ly * 0.55; this.bones.head.rotation.y = ly * 0.35; this.bones.chest.rotation.y = ly * 0.1;
    this.bones.head.rotation.x = this.lookPitch.v;
    // the flag: pin the cloth along the staff, then step the cloth
    const want = st === 'chequer' ? 'chq' : 'nat';
    if (want !== this.flagKind) { this.flagKind = want; this.cloth.mat.map = this.flagTex[want]; this.cloth.mat.needsUpdate = true; }
    this.root.updateMatrixWorld(true);
    const hand = this.bones.wrR;
    this._tip.copy(this.hoistTop).applyMatrix4(hand.matrixWorld); this._low.copy(this.hoistLow).applyMatrix4(hand.matrixWorld);
    this.cloth.setPins(this._tip, this._low);
    this.cloth.step(dt);
  }
}
