// Ferrari 312/67 — procedural model (no source mesh). Built once per car definition in the same
// "model space" as the Lotus glTF (x = car's left, y up, z forward, ground y = 0, front axle at z = ZF),
// so carmodel.js can place, steer and animate it exactly like the Lotus.
//
// Features modelled from period photographs: slim riveted cigar tub with the oval nose intake and
// polished ring, wraparound screen, chrome roll hoop, exposed 60° V12 with silver cam covers, inlet
// trumpets outboard and the white "spaghetti" exhausts inside the vee, magnesium gearbox, rocker-arm
// front suspension, wishbones/radius rods and coil-overs at the rear, cast magnesium wheels with
// three-eared spinners, wood-rimmed three-spoke wheel and a black crackle dash.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { roundel, tyreTread } from './textures.js';

export const FER = { zF: 1.2, yF: 0.287, rF: 0.287, rR: 0.318 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ materials (shared; paint/helmet per car)
let M = null;
function mats(env) {
  if (M) return M;
  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ envMap: env, envMapIntensity: 0.8 }, o));
  const tread = tyreTread(); tread.wrapS = tread.wrapT = THREE.RepeatWrapping; tread.repeat.set(1, 6);
  M = {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xc2141b, vertexColors: true, roughness: 0.38, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.12, envMap: env, envMapIntensity: 1 }),
    black: std({ color: 0x141414, roughness: 0.7, metalness: 0.1, envMapIntensity: 0.3 }),
    crackle: std({ color: 0x1a1a1a, roughness: 0.9, metalness: 0, envMapIntensity: 0.2 }),
    chrome: std({ color: 0xe6e6e6, roughness: 0.12, metalness: 1, envMapIntensity: 1.2 }),
    alu: std({ color: 0xb4b6b8, roughness: 0.38, metalness: 0.9 }),
    cam: std({ color: 0xa9aaa6, roughness: 0.55, metalness: 0.75 }),       // sand-cast cam covers
    block: std({ color: 0x6e6f6c, roughness: 0.6, metalness: 0.6 }),
    mag: std({ color: 0xc8993c, roughness: 0.4, metalness: 0.45, side: THREE.DoubleSide }),        // gold-finished magnesium castings
    exhaust: std({ color: 0xbdbdb6, roughness: 0.62, metalness: 0.35, envMapIntensity: 0.6 }), // grey ceramic-coated pipes
    steel: std({ color: 0x55575a, roughness: 0.45, metalness: 0.85 }),
    spring: std({ color: 0xc8102e, roughness: 0.4, metalness: 0.3 }),
    tyre: std({ color: 0xffffff, map: tread, roughness: 0.9, metalness: 0, envMapIntensity: 0.15 }),
    tyreF: std({ color: 0xffffff, map: tyreTex(0.2, 0.287), roughness: 0.88, metalness: 0, envMapIntensity: 0.2 }),
    tyreR: std({ color: 0xffffff, map: tyreTex(0.32, 0.318), roughness: 0.88, metalness: 0, envMapIntensity: 0.2 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9b8b4, transparent: true, opacity: 0.14, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide, envMap: env }),
    wood: std({ color: 0x6a3a1a, roughness: 0.45, metalness: 0, envMapIntensity: 0.5 }),
    overalls: std({ color: 0x3f6aa8, roughness: 0.85, metalness: 0, envMapIntensity: 0.2 }),
    skin: std({ color: 0xc98f6e, roughness: 0.7, metalness: 0, envMapIntensity: 0.2 }),
    glove: std({ color: 0x8a5a2b, roughness: 0.8, metalness: 0, envMapIntensity: 0.2 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: 0xf0efe8, roughness: 0.3, clearcoat: 0.8, envMap: env }),
    mirrorBack: std({ color: 0x1a1a1a, roughness: 0.4, metalness: 0.5 }),
  };
  for (const k in M) M[k].name = k;
  return M;
}

// white race numerals (condensed, period sign-writer style) on a transparent ground
export function numeralTex(num) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.clearRect(0, 0, 256, 256); x.fillStyle = '#f7f5ee'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.save(); x.translate(128, 136); x.scale(num.length > 1 ? 0.6 : 0.78, 1.08);
  x.font = '900 220px "Arial Black","Helvetica Neue",Arial,sans-serif'; x.lineJoin = 'round'; x.strokeStyle = '#f7f5ee'; x.lineWidth = 18; x.strokeText(num, 0, 0); x.fillText(num, 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// cross-ply tyre: tread blocks across the crown, sidewall lettering (u = around, v = along the lathe profile)
function tyreTex(W, R) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#151515'; x.fillRect(0, 0, 2048, 256);
  const v = (j) => j / 11 * 256;            // profile point j → texture row
  // tread: blocks with zig-zag circumferential grooves and lateral sipes
  x.fillStyle = '#202020'; x.fillRect(0, v(4), 2048, v(7) - v(4));
  x.strokeStyle = '#070707'; x.lineWidth = 3;
  const ribs = W > 0.25 ? 6 : 4;
  for (let r = 1; r < ribs; r++) { const y = v(4) + (v(7) - v(4)) * r / ribs; x.beginPath(); for (let u = 0; u <= 2048; u += 16) x.lineTo(u, y + ((u / 16) % 2 ? 3 : -3)); x.stroke(); }
  x.lineWidth = 2; for (let u = 0; u < 2048; u += 11) { x.beginPath(); x.moveTo(u, v(4)); x.lineTo(u + 4, v(7)); x.stroke(); }
  // sidewall lettering, twice round each side
  x.fillStyle = '#e9e6dc'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const band = (j0, j1, flip) => {
    const yc = (v(j0) + v(j1)) / 2, hgt = (v(j1) - v(j0)) * 0.9;
    for (const u of [512, 1536]) { x.save(); x.translate(u, yc); if (flip) x.scale(-1, -1); x.scale(1, 1); x.font = `bold ${hgt}px "Gill Sans",Futura,Arial,sans-serif`; x.fillText('GRIPMAXX', 0, 0); x.restore(); }
  };
  band(1, 3, false); band(8, 10, true);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ------------------------------------------------------------------ geometry helpers (all in model space)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _y = V(0, 1, 0);
function put(geo, pos, rot, scale) {
  _q.setFromEuler(new THREE.Euler(...(rot || [0, 0, 0])));
  _m.compose(pos || V(0, 0, 0), _q, scale ? V(...scale) : _s);
  return geo.applyMatrix4(_m);
}
// cylinder (or capsule) from a to b
function rod(a, b, r, capsule = false, seg = 8) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const g = capsule ? new THREE.CapsuleGeometry(r, Math.max(0.001, L - 2 * r), 3, seg) : new THREE.CylinderGeometry(r, r, L, seg, 1);
  _q.setFromUnitVectors(_y, d.normalize());
  _m.compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), _q, _s);
  return g.applyMatrix4(_m);
}
function pipe(points, r, seg = 24, radial = 7) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, radial, false);
}
function helix(a, b, R, r, turns) {
  const pts = [], d = new THREE.Vector3().subVectors(b, a), L = d.length(); d.normalize();
  const u = new THREE.Vector3(1, 0, 0); if (Math.abs(u.dot(d)) > 0.9) u.set(0, 0, 1);
  const v1 = new THREE.Vector3().crossVectors(d, u).normalize(), v2 = new THREE.Vector3().crossVectors(d, v1);
  for (let i = 0; i <= turns * 16; i++) { const t = i / (turns * 16), a2 = t * turns * Math.PI * 2; pts.push(a.clone().addScaledVector(d, t * L).addScaledVector(v1, Math.cos(a2) * R).addScaledVector(v2, Math.sin(a2) * R)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 16, r, 5, false);
}
// Lofted tub: superellipse sections; inside the cockpit the top is cut away at the rim down to a dark floor.
function loft(st, n, cockpit) {
  const P = [], C = [], I = [];
  const ring = (s) => {
    const out = [];
    for (let j = 0; j < n; j++) {
      const th = j / n * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), e = 2 / s[4];
      let x = s[2] * Math.sign(c) * Math.pow(Math.abs(c), e), y = s[1] + s[3] * Math.sign(sn) * Math.pow(Math.abs(sn), e);
      let k = 1;
      const rim = cockpit(s[0]);
      if (rim !== null && y > rim) { y = 0.3; x *= 0.86; k = 0.05; }   // open cockpit: drop to the floor
      out.push([x, y, s[0], k]);
    }
    return out;
  };
  const rings = st.map(ring);
  for (const r of rings) for (const [x, y, z, k] of r) { P.push(x, y, z); C.push(k, k, k); }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n;
    I.push(a, c, b, b, c, d);
  }
  // caps: nose (dark intake) and tail
  const cap = (ri, dark, flip) => {
    const s = st[ri], ci = P.length / 3; P.push(0, s[1], s[0]); C.push(dark ? 0.03 : 1, dark ? 0.03 : 1, dark ? 0.03 : 1);
    for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + (j + 1) % n; flip ? I.push(ci, a, b) : I.push(ci, b, a); }
  };
  cap(0, true, true); cap(rings.length - 1, false, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

// ------------------------------------------------------------------ the parts list
// Returns { stat: [[geo, matKey]], wheels: {FL:{spin:[], fixed:[]}, …}, steer: {pos, rot, parts}, wrists, shoulders, elbows,
//           helmet: [[geo, key]], mirrors: [pos], dash: {pos, rot, faceZ, layout}, bodyGeo }
const CACHE = new Map();
function parts(def) {
  if (CACHE.has(def.id)) return CACHE.get(def.id);
  const out = { stat: [], wheels: {}, helmet: [] };
  const add = (g, k) => out.stat.push([g, k]);
  const tF = def.trackF / 2, tR = def.trackR / 2, ZF = FER.zF, ZR = FER.zF - def.wheelbase;

  // --- tub: [z, centre y, half width, half height, squareness]. Slab-sided monocoque with a low, flat
  // nose: the oval intake sits only ~0.6 m ahead of the front axle; the top line climbs straight to the scuttle.
  const sec = (z, top, bot, w, e) => [z, (top + bot) / 2, w, (top - bot) / 2, e];
  const st = [
    sec(1.83, 0.3, 0.165, 0.205, 2.7), sec(1.8, 0.318, 0.15, 0.228, 3.1), sec(1.7, 0.346, 0.133, 0.248, 3.5), sec(1.5, 0.392, 0.12, 0.264, 3.8),
    sec(1.25, 0.448, 0.115, 0.277, 3.9), sec(1.0, 0.502, 0.112, 0.289, 3.9), sec(0.75, 0.553, 0.11, 0.3, 3.7), sec(0.575, 0.588, 0.11, 0.308, 3.6),
    // panel step: the scuttle/cowl section sits proud of the nose panel just ahead of the mirrors
    sec(0.56, 0.592, 0.108, 0.311, 3.6), sec(0.55, 0.622, 0.108, 0.318, 3.4), sec(0.45, 0.655, 0.109, 0.322, 3.3),
    sec(0.3, 0.675, 0.11, 0.33, 3.4), sec(0.285, 0.675, 0.11, 0.332, 3.4), sec(0.05, 0.665, 0.11, 0.342, 5.2), sec(-0.25, 0.655, 0.11, 0.345, 5.2), sec(-0.45, 0.635, 0.115, 0.338, 4.2), sec(-0.475, 0.632, 0.116, 0.336, 4.2),
    sec(-0.58, 0.6, 0.12, 0.33, 4.0), sec(-0.72, 0.52, 0.125, 0.31, 3.8), sec(-0.86, 0.44, 0.135, 0.27, 3.4), sec(-0.96, 0.37, 0.15, 0.22, 2.8), sec(-1.0, 0.33, 0.17, 0.17, 2.4),
  ];
  const RIM = 0.645;
  // the panel line around that step (upper half of the section, just proud of the paint)
  { const sc = st.find(q => q[0] === 0.55), e = 2 / sc[4], pl = [];
    for (let j = 0; j <= 40; j++) { const th = j / 40 * Math.PI, c = Math.cos(th), sn = Math.sin(th);
      pl.push(V(1.012 * sc[2] * Math.sign(c) * Math.pow(Math.abs(c), e), sc[1] + 1.03 * sc[3] * Math.pow(sn, e) - 0.004, 0.556)); }
    add(pipe(pl, 0.0035, 40, 4), 'black'); }
  const body = loft(st, 52, (z) => (z < 0.29 && z > -0.47 ? RIM : null));
  out.bodyGeo = body; add(body, 'paint');
  // cockpit surround: padded black rim, dark seat and bulkhead
  const lip = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; lip.push(V(Math.sin(t) * 0.27 * (1 - 0.12 * Math.max(0, Math.cos(t))), RIM + 0.012, -0.09 + Math.cos(t) * 0.37)); }
  add(pipe(lip, 0.011, 64, 6), 'black');
  add(put(new THREE.BoxGeometry(0.4, 0.2, 0.05), V(0, RIM - 0.03, -0.43), [0.28, 0, 0]), 'black');
  // nose: recessed oval intake with a thin polished lip
  add(put(new THREE.TorusGeometry(1, 0.05, 6, 40), V(0, 0.233, 1.832), [0, 0, 0], [0.18, 0.058, 0.12]), 'paint');
  add(put(new THREE.CircleGeometry(1, 32), V(0, 0.233, 1.79), [0, 0, 0], [0.178, 0.056, 1]), 'crackle');
  // small black brake-cooling vents on the nose flanks, ahead of the front wheels
  for (const s of [1, -1]) add(put(new THREE.BoxGeometry(0.012, 0.03, 0.11), V(s * 0.266, 0.42, 1.32), [0.22, 0, s * 0.3]), 'crackle');
  // panel seam and rivet line along the flanks
  for (const s of [1, -1]) add(pipe([V(s * 0.264, 0.33, 1.5), V(s * 0.29, 0.36, 1.0), V(s * 0.312, 0.37, 0.5), V(s * 0.347, 0.37, -0.2), V(s * 0.33, 0.36, -0.55)], 0.0035, 18, 4), 'black');
  // fuel filler on the scuttle
  add(put(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 16), V(0, 0.6, 0.72), [0.2, 0, 0]), 'chrome');
  // low wraparound screen on a polished frame
  add(put(new THREE.CylinderGeometry(0.21, 0.24, 0.075, 24, 1, true, -1.25, 2.5), V(0, 0.705, 0.12), [-0.45, 0, 0]), 'glass');
  add(put(new THREE.TorusGeometry(0.24, 0.005, 4, 24, 2.5), V(0, 0.67, 0.12), [Math.PI / 2 - 0.45, 0, Math.PI / 2 - 1.25 + Math.PI]), 'chrome');
  // small roll hoop and its rear braces
  add(pipe([V(0.16, RIM, -0.47), V(0.15, 0.76, -0.49), V(0.08, 0.85, -0.5), V(0, 0.865, -0.5), V(-0.08, 0.85, -0.5), V(-0.15, 0.76, -0.49), V(-0.16, RIM, -0.47)], 0.015, 32, 7), 'chrome');
  for (const s of [1, -1]) add(rod(V(s * 0.07, 0.85, -0.51), V(s * 0.15, 0.56, -0.9), 0.01, false, 6), 'chrome');
  // mirrors faired into the cowl: a painted blister rising out of the scuttle into a teardrop head,
  // open at the back for the glass
  out.mirrors = [];
  for (const s of [1, -1]) {
    const x = s * 0.262, p = V(x, 0.7, 0.33);
    add(put(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), V(x, 0.6, 0.41), [0, 0, 0], [0.05, 0.09, 0.15]), 'paint');
    add(put(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI), p, [0, 0, 0], [0.05, 0.032, 0.1]), 'paint');
    add(put(new THREE.TorusGeometry(1, 0.08, 4, 20), p, [0, 0, 0], [0.05, 0.032, 0.05]), 'chrome');
    out.mirrors.push(p);
  }

  // --- engine: 60° V12 between the tub and the gearbox
  const e0 = -0.6, e1 = -1.15, ec = (e0 + e1) / 2, eL = e0 - e1;
  add(put(new THREE.BoxGeometry(0.32, 0.2, eL), V(0, 0.3, ec)), 'block');
  add(put(new THREE.BoxGeometry(0.24, 0.08, eL - 0.06), V(0, 0.17, ec)), 'block');          // sump
  for (const s of [1, -1]) {
    add(put(new THREE.BoxGeometry(0.14, 0.1, eL - 0.02), V(s * 0.115, 0.43, ec), [0, 0, -s * 0.52]), 'alu');   // heads
    add(put(new THREE.CapsuleGeometry(0.042, eL - 0.1, 3, 10), V(s * 0.14, 0.495, ec), [Math.PI / 2, 0, 0], [1.3, 1, 0.7]), 'cam'); // cam covers
    // injection: black inlet plate outboard of each bank, six polished trumpet mouths set into it
    const plate = V(s * 0.235, 0.5, ec);
    add(put(new THREE.BoxGeometry(0.1, 0.05, eL - 0.04), plate, [0, 0, -s * 0.5]), 'crackle');
    for (let k = 0; k < 6; k++) {
      const z = e0 - 0.05 - k * (eL - 0.1) / 5;
      add(put(new THREE.TorusGeometry(0.027, 0.007, 5, 14), V(s * 0.248, 0.528, z), [Math.PI / 2, 0, -s * 0.5]), 'chrome');
      add(put(new THREE.CircleGeometry(0.027, 12), V(s * 0.246, 0.524, z), [-Math.PI / 2, 0, -s * 0.5]), 'black');
    }
    // grey exhaust primaries: rise out of the vee, knot over the cam covers, run back in two
    // three-into-one collectors per bank to long tailpipes beyond the rear wheels
    for (let k = 0; k < 6; k++) {
      const z = e0 - 0.05 - k * (eL - 0.1) / 5, grp = k < 3 ? 0 : 1, cx = s * (grp ? 0.075 : 0.155);
      add(pipe([V(s * 0.04, 0.46, z), V(s * 0.03, 0.6, z - 0.02), V(s * (0.06 + 0.03 * (k % 3)), 0.675, z - 0.1), V(cx, 0.67, Math.min(z - 0.25, -1.12))], 0.021, 10, 6), 'exhaust');
    }
    for (const cx of [0.075, 0.155]) {
      const x = s * cx;
      add(pipe([V(x, 0.67, -1.1), V(x, 0.672, -1.4), V(x * 1.05, 0.69, -1.65), V(x * 1.08, 0.7, -1.86)], 0.032, 10, 9), 'exhaust');
      add(put(new THREE.TorusGeometry(0.032, 0.005, 4, 12), V(x * 1.08, 0.7, -1.86), [0.1, 0, 0]), 'exhaust');
    }
  }
  add(put(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 14), V(0, 0.3, e0 + 0.02), [Math.PI / 2, 0, 0]), 'alu');  // timing cover
  // gearbox and bell housing (magnesium), oil tank, rear crossmember
  add(put(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 16), V(0, 0.28, -1.2), [Math.PI / 2, 0, 0]), 'alu');
  add(put(new THREE.BoxGeometry(0.24, 0.2, 0.38), V(0, 0.28, -1.43)), 'alu');
  add(put(new THREE.BoxGeometry(0.17, 0.08, 0.12), V(0, 0.42, -1.43)), 'alu');
  add(rod(V(-0.32, 0.32, -1.18), V(0.32, 0.32, -1.18), 0.013), 'alu');

  // --- suspension: polished tubes (uprights/calipers move with the wheels)
  for (const s of [1, -1]) {
    const hx = s * (tF - 0.075);
    add(rod(V(hx, 0.17, ZF), V(s * 0.17, 0.18, ZF + 0.16), 0.011, false, 6), 'alu');
    add(rod(V(hx, 0.17, ZF), V(s * 0.17, 0.18, ZF - 0.16), 0.011, false, 6), 'alu');
    add(rod(V(hx, 0.4, ZF), V(s * 0.2, 0.47, ZF + 0.02), 0.017, false, 8), 'alu');   // top rocker into the tub
    add(rod(V(hx, 0.24, ZF + 0.08), V(s * 0.16, 0.25, ZF + 0.12), 0.008, false, 6), 'alu');
    const rx = s * (tR - 0.09);
    add(rod(V(rx, 0.18, ZR), V(s * 0.12, 0.16, ZR + 0.16), 0.012, false, 6), 'alu');
    add(rod(V(rx, 0.18, ZR), V(s * 0.12, 0.16, ZR - 0.16), 0.012, false, 6), 'alu');
    add(rod(V(rx, 0.44, ZR), V(s * 0.14, 0.46, ZR - 0.1), 0.011, false, 6), 'alu');
    add(rod(V(rx, 0.21, ZR + 0.03), V(s * 0.3, 0.26, -0.62), 0.011, false, 6), 'alu');
    add(rod(V(rx, 0.42, ZR + 0.03), V(s * 0.3, 0.44, -0.64), 0.011, false, 6), 'alu');
    const c0 = V(s * (tR - 0.17), 0.22, ZR + 0.02), c1 = V(s * 0.19, 0.55, ZR + 0.12);
    add(rod(c0, c1, 0.016, false, 8), 'black'); add(helix(c0.clone().lerp(c1, 0.12), c0.clone().lerp(c1, 0.85), 0.03, 0.006, 6), 'spring');
    add(rod(V(s * 0.12, 0.28, ZR - 0.03), V(rx, FER.rR, ZR), 0.018, false, 8), 'steel');
  }

  // --- wheels: cast magnesium five-spoke stars (gold), deep dish; cross-ply tyres with tread blocks and
  // sidewall lettering (spin about model x; outer face toward ±x)
  for (const c of ['FL', 'FR', 'RL', 'RR']) {
    const front = c[0] === 'F', s = c[1] === 'L' ? 1 : -1;
    const R = front ? FER.rF : FER.rR, W = front ? 0.2 : 0.32, hw = W / 2, rim = 0.19;
    const spin = [], fixed = [];
    const prof = [[rim, -hw * 0.98], [rim + 0.03, -hw * 1.02], [R - 0.05, -hw * 1.04], [R - 0.022, -hw * 0.98], [R - 0.006, -hw * 0.82], [R, -hw * 0.5],
      [R, hw * 0.5], [R - 0.006, hw * 0.82], [R - 0.022, hw * 0.98], [R - 0.05, hw * 1.04], [rim + 0.03, hw * 1.02], [rim, hw * 0.98]].map(([r, y]) => new THREE.Vector2(r, y));
    spin.push([put(new THREE.LatheGeometry(prof, 40), null, [0, 0, -Math.PI / 2]), front ? 'tyreF' : 'tyreR']);
    spin.push([put(new THREE.CylinderGeometry(rim, rim, W * 0.94, 24, 1, true), null, [0, 0, Math.PI / 2]), 'mag']);
    const fx = s * hw * 0.62;
    const SPOKE = new THREE.Shape([new THREE.Vector2(0.04, -0.05), new THREE.Vector2(0.186, -0.03), new THREE.Vector2(0.186, 0.03), new THREE.Vector2(0.04, 0.05)]);                      // wheel face, set into the rim
    spin.push([put(new THREE.RingGeometry(0.15, rim + 0.002, 24, 1), V(fx + s * 0.002, 0, 0), [0, s * Math.PI / 2, 0]), 'mag']);
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2, b = a + 0.2;
      // broad tapered spoke: wide at the hub, narrowing to the rim, set back into the dish
      const g = new THREE.ExtrudeGeometry(SPOKE, { depth: 0.032, bevelEnabled: false });
      g.rotateY(-Math.PI / 2); g.rotateX(a); g.translate(fx + (s > 0 ? 0.006 : 0.026), 0, 0);
      spin.push([g, 'mag']);
    }
    spin.push([put(new THREE.CylinderGeometry(0.06, 0.07, 0.06, 15), V(fx + s * 0.01, 0, 0), [0, 0, Math.PI / 2]), 'mag']);
    spin.push([put(new THREE.CylinderGeometry(0.03, 0.036, 0.04, 6), V(fx + s * 0.05, 0, 0), [0, 0, Math.PI / 2]), 'mag']);   // hex nut
    spin.push([put(new THREE.CylinderGeometry(0.125, 0.125, 0.012, 24), V(-s * hw * 0.4, 0, 0), [0, 0, Math.PI / 2]), 'steel']);
    spin.push([put(new THREE.CylinderGeometry(0.188, 0.188, 0.004, 24), V(-s * hw * 0.05, 0, 0), [0, 0, Math.PI / 2]), 'black']);   // shadowed wheel well behind the spokes
    fixed.push([put(new THREE.BoxGeometry(0.05, 0.09, 0.07), V(-s * hw * 0.4, 0.1, -0.06), [0.6, 0, 0]), 'black']);
    fixed.push([put(new THREE.BoxGeometry(0.05, 0.25, 0.07), V(-s * (hw * 0.45 + 0.05), 0.02, 0)), 'alu']);
    out.wheels[c] = { spin, fixed };
  }

  // --- driver (static parts) and helmet
  add(put(new THREE.CapsuleGeometry(0.13, 0.18, 4, 12), V(0, 0.53, -0.2), [0.35, 0, 0], [1.3, 1, 1]), 'overalls');
  add(rod(V(0.18, 0.665, -0.16), V(-0.18, 0.665, -0.16), 0.072, true, 12), 'overalls');
  add(rod(V(0, 0.68, -0.15), V(0, 0.76, -0.11), 0.05, false, 10), 'skin');
  out.helmet.push([put(new THREE.SphereGeometry(0.128, 24, 16), V(0, 0.815, -0.1), [0, 0, 0], [1, 1.02, 1.08]), 'helmet']);
  out.helmet.push([put(new THREE.SphereGeometry(0.1, 16, 12), V(0, 0.79, -0.045)), 'skin']);
  out.helmet.push([put(new THREE.TorusGeometry(0.112, 0.022, 6, 24, Math.PI * 0.9), V(0, 0.82, -0.08), [0, 0, Math.PI * 0.05]), 'black']);   // goggle strap
  for (const s of [1, -1]) out.helmet.push([put(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 14), V(s * 0.043, 0.818, 0.03), [Math.PI / 2, 0, 0]), 'chrome']);   // goggles
  out.helmet.push([put(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), V(0, 0.89, 0.0), [0.45, 0, 0], [0.11, 0.012, 0.1]), 'helmet']);  // peak
  // arms: shoulder, rest elbow; wrists are on the steering wheel (see steer)
  out.shoulders = [V(0.18, 0.665, -0.15), V(-0.18, 0.665, -0.15)];
  out.elbows = [V(0.25, 0.55, 0.03), V(-0.25, 0.55, 0.03)];

  // --- steering wheel (rotates about its local z, the column axis)
  out.steer = { pos: V(0, 0.585, 0.15), rot: [0.42, 0, 0], parts: [], wrists: [V(0.16, 0.03, -0.012), V(-0.16, 0.03, -0.012)] };
  const sp = out.steer.parts;
  sp.push([new THREE.TorusGeometry(0.165, 0.013, 8, 40), 'wood']);
  for (const a of [0, Math.PI, -Math.PI / 2]) sp.push([put(new THREE.BoxGeometry(0.15, 0.022, 0.004), V(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.01), [0, 0, a]), 'alu']);
  sp.push([put(new THREE.CylinderGeometry(0.035, 0.04, 0.04, 16), V(0, 0, 0.025), [Math.PI / 2, 0, 0]), 'black']);
  sp.push([put(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 10), V(0, 0, 0.14), [Math.PI / 2, 0, 0]), 'black']);  // column
  // --- dash: black crackle panel; gauges laid on its face (faceZ in the panel's frame)
  out.dash = { pos: V(0, 0.655, 0.25), rot: [0.45, 0, 0], faceZ: -0.012,
    gauges: { tach: [0, 0.008, 0.042], oil: [0.1, 0.004, 0.027], water: [-0.1, 0.004, 0.027], fuel: [0.172, 0.0, 0.021], amps: [-0.172, 0.0, 0.021] } };
  out.dashGeo = [[new THREE.BoxGeometry(0.46, 0.1, 0.02), 'crackle']];

  // --- race numbers painted straight onto the body: big on the flanks, across the nose
  const bm = new THREE.Mesh(body); bm.updateMatrixWorld(true);
  const decal = (pos, dir, up, size, depth) => {
    dir.normalize(); up.addScaledVector(dir, -up.dot(dir)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir));
    const g = new DecalGeometry(bm, pos, e, V(size, size, depth)); return g.attributes.position.count ? g : null;
  };
  out.decals = [decal(V(0.345, 0.39, 0.02), V(1, 0, 0), V(0, 1, 0), 0.5, 0.2), decal(V(-0.345, 0.39, 0.02), V(-1, 0, 0), V(0, 1, 0), 0.5, 0.2),
    decal(V(0, 0.42, 1.38), V(0, 1, 0.3), V(1, 0, 0), 0.4, 0.12)].filter(Boolean);
  CACHE.set(def.id, out);
  return out;
}

function mergeBy(list) {
  const by = {};
  for (const [g, k] of list) {
    const gg = g.index ? g.toNonIndexed() : g.clone();
    for (const a of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) gg.deleteAttribute(a);
    if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    if (!gg.attributes.normal) gg.computeVertexNormals();
    if (!gg.attributes.color) { const c = new Float32Array(gg.attributes.position.count * 3).fill(1); gg.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); }
    (by[k] = by[k] || []).push(gg);
  }
  const out = {}; for (const k in by) out[k] = mergeGeometries(by[k]); return out;
}
const MERGED = new Map();

// Build the visual for one car. Returns pieces for carmodel.buildCar to wire up.
export function buildFerrari(def, livery, full, env) {
  const mm = mats(env), p = parts(def);
  const paint = mm.paint.clone(); paint.color.set(livery.body || '#b3120e');
  const helmet = mm.helmet.clone(); helmet.color.set(livery.helmet || '#f0efe8');
  const matOf = (k) => (k === 'paint' ? paint : k === 'helmet' ? helmet : mm[k]);
  const src = new THREE.Group(); src.name = 'F312_Root';
  const mesh = (g, k) => { const m = new THREE.Mesh(g, matOf(k)); m.castShadow = k !== 'glass'; return m; };
  let key = def.id;
  if (!MERGED.has(key)) MERGED.set(key, { stat: mergeBy(p.stat), helmet: mergeBy(p.helmet), steer: mergeBy(p.steer.parts), dash: mergeBy(p.dashGeo),
    wheels: Object.fromEntries(Object.entries(p.wheels).map(([c, w]) => [c, { spin: mergeBy(w.spin), fixed: mergeBy(w.fixed) }])) });
  const G = MERGED.get(key);
  for (const k in G.stat) src.add(mesh(G.stat[k], k));
  const head = new THREE.Group(); for (const k in G.helmet) head.add(mesh(G.helmet[k], k)); src.add(head);
  const rm = new THREE.MeshStandardMaterial({ map: numeralTex(livery.number || '8'), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false, envMap: env, envMapIntensity: 0.4 });
  for (const g of p.decals) src.add(new THREE.Mesh(g, rm));
  const dash = new THREE.Group(); dash.position.copy(p.dash.pos); dash.rotation.set(...p.dash.rot); for (const k in G.dash) dash.add(mesh(G.dash[k], k)); src.add(dash);
  const steer = new THREE.Group(); steer.position.copy(p.steer.pos); steer.rotation.set(...p.steer.rot);
  for (const k in G.steer) steer.add(mesh(G.steer[k], k)); src.add(steer);
  const wrists = p.steer.wrists.map((w, i) => {
    const o = new THREE.Object3D(); o.position.copy(w); steer.add(o);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), mm.glove); glove.scale.set(1, 0.8, 1.2); o.add(glove);
    return o;
  });
  const wheels = {};
  for (const c in G.wheels) {
    const spin = new THREE.Group(), fixed = new THREE.Group();
    for (const k in G.wheels[c].spin) spin.add(mesh(G.wheels[c].spin[k], k));
    for (const k in G.wheels[c].fixed) fixed.add(mesh(G.wheels[c].fixed[k], k));
    wheels[c] = { spin, fixed };
  }
  const mirrors = p.mirrors.map(pos => pos.clone());
  return { src, head, steer, wrists, wheels, mirrors, shoulders: p.shoulders, elbows: p.elbows, dash, dashSpec: p.dash, overalls: mm.overalls, full };
}
