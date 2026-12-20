// Esferair 312/67 — modelled in Blender (tools/blender/ferrari312.py → src/assets/ferrari312.glb). Built once per car definition in the same
// "model space" as the Linus glTF (x = car's left, y up, z forward, ground y = 0, front axle at z = ZF),
// so carmodel.js can place, steer and animate it exactly like the Linus.
//
// Features modelled from period photographs: slim riveted cigar tub with the oval nose intake and
// polished ring, wraparound screen, chrome roll hoop, exposed 60° V12 with silver cam covers, inlet
// trumpets outboard and the white "spaghetti" exhausts inside the vee, magnesium gearbox, rocker-arm
// front suspension, wishbones/radius rods and coil-overs at the rear, cast magnesium wheels with
// three-eared spinners, wood-rimmed three-spoke wheel and a black crackle dash.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { roundel, tyreTread } from './textures.js';
import glb from '../assets/ferrari312.glb';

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
    magdark: std({ color: 0x4a3618, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide }),    // weathered bronze star spokes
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
    lens: std({ color: 0x1b2226, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.2 }),   // smoked goggle lens
    leather: std({ color: 0x1c1816, roughness: 0.72, metalness: 0, envMapIntensity: 0.3 }),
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
  // sidewall: a thin gold ring near the bead and gold lettering, twice round each side
  x.fillStyle = '#c9a24a'; x.fillRect(0, v(1.2) - 1.5, 2048, 3); x.fillRect(0, v(9.8) - 1.5, 2048, 3);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const band = (j0, j1, flip) => {
    const yc = (v(j0) + v(j1)) / 2, hgt = (v(j1) - v(j0)) * 0.95;
    for (const u of [512, 1536]) { x.save(); x.translate(u, yc); if (flip) x.scale(-1, -1); x.scale(1, 1); x.font = `bold ${hgt}px "Gill Sans",Futura,Arial,sans-serif`; x.fillText('GRIPMAXX', 0, 0); x.restore(); }
  };
  band(1.5, 2.9, false); band(8.1, 9.5, true);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ------------------------------------------------------------------ the model (built in Blender: tools/blender/ferrari312.py)
let SRC = null;
export async function loadFerrariModel() {
  if (SRC) return SRC;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); await MeshoptDecoder.ready;
  const gltf = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  SRC = gltf.scene.getObjectByName('F312_Root') || gltf.scene; SRC.updateMatrixWorld(true);
  return SRC;
}
// a mesh's geometry in `ref`'s space as plain float attributes (the packed file stores quantised integers)
const _inv = new THREE.Matrix4(), _mm = new THREE.Matrix4();
function geomIn(mesh, ref) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const a = src.attributes[k]; if (!a) continue;
    const arr = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) { arr[i * n] = a.getX(i); arr[i * n + 1] = a.getY(i); if (n > 2) arr[i * n + 2] = a.getZ(i); }
    g.setAttribute(k, new THREE.BufferAttribute(arr, n));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  _inv.copy(ref.matrixWorld).invert(); _mm.multiplyMatrices(_inv, mesh.matrixWorld); g.applyMatrix4(_mm);
  return g;
}
// [geometry, material key] for every mesh under `node` (skipping the named sub-assemblies in `skip`), in ref's space
function collect(node, ref, skip = null) {
  const out = [];
  const walk = (o) => {
    if (skip && o !== node && skip.has(o.name)) return;
    if (o.isMesh) out.push([geomIn(o, ref), o.material.name]);
    for (const c of o.children) walk(c);
  };
  walk(node); return out;
}

// The driver's head (open-face helmet, face, goggles) as [geo, materialKey] in model space, centred on the
// helmet: shared with the Linus so both drivers wear the same kit.
export const HELMET_CENTRE = [0, 0.79, -0.1];
export function driverHeadParts() { return collect(SRC.getObjectByName('F312_Head'), SRC); }

// ------------------------------------------------------------------ the parts list
// Returns { stat: [[geo, matKey]], wheels: {FL:{spin:[], fixed:[]}, …}, steer: {matrix, parts, wrists}, shoulders, elbows,
//           helmet: [[geo, key]], mirrors: [pos], dash: {matrix, faceZ, gauges}, dashGeo, decals }
const CACHE = new Map();
const SUBS = ['F312_Head', 'F312_Steer', 'F312_Dash', ...['FL', 'FR', 'RL', 'RR'].flatMap(c => ['F312_Wheel_' + c, 'F312_Upright_' + c])];
function parts(def) {
  if (CACHE.has(def.id)) return CACHE.get(def.id);
  const R = SRC, node = (n) => R.getObjectByName(n), local = (n) => { const o = node(n); return new THREE.Matrix4().copy(R.matrixWorld).invert().multiply(o.matrixWorld); };
  const out = { stat: collect(R, R, new Set(SUBS)), helmet: collect(node('F312_Head'), R), wheels: {} };
  for (const c of ['FL', 'FR', 'RL', 'RR']) out.wheels[c] = { spin: collect(node('F312_Wheel_' + c), node('F312_Wheel_' + c)), fixed: collect(node('F312_Upright_' + c), node('F312_Upright_' + c)) };
  out.mirrors = ['L', 'R'].map(s => new THREE.Vector3().setFromMatrixPosition(local('F312_Mirror_' + s)));
  // arms: shoulder, rest elbow; wrists are on the steering wheel (in its frame)
  out.shoulders = [V(0.18, 0.665, -0.15), V(-0.18, 0.665, -0.15)];
  out.elbows = [V(0.25, 0.55, 0.03), V(-0.25, 0.55, 0.03)];
  out.steer = { matrix: local('F312_Steer'), parts: collect(node('F312_Steer'), node('F312_Steer')), wrists: [V(0.16, 0.03, -0.012), V(-0.16, 0.03, -0.012)] };
  // dash: gauges laid on its face (faceZ in the panel's frame)
  out.dash = { matrix: local('F312_Dash'), faceZ: -0.012,
    gauges: { tach: [0, 0.008, 0.042], oil: [0.1, 0.004, 0.027], water: [-0.1, 0.004, 0.027], fuel: [0.172, 0.0, 0.021], amps: [-0.172, 0.0, 0.021] } };
  out.dashGeo = collect(node('F312_Dash'), node('F312_Dash'));
  // race numbers painted straight onto the tub: big on the flanks, across the nose
  const tub = collect(node('F312_Tub'), R).map(([g]) => g); const body = tub.length > 1 ? mergeGeometries(tub) : tub[0];
  const bm = new THREE.Mesh(body); bm.updateMatrixWorld(true);
  const decal = (pos, dir, up, size, depth) => {
    dir.normalize(); up.addScaledVector(dir, -up.dot(dir)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir));
    const g = new DecalGeometry(bm, pos, e, V(size, size, depth)); return g.attributes.position.count ? g : null;
  };
  out.decals = [decal(V(0.342, 0.37, 0.05), V(1, 0, 0), V(0, 1, 0), 0.40, 0.2), decal(V(-0.342, 0.37, 0.05), V(-1, 0, 0), V(0, 1, 0), 0.40, 0.2),
    decal(V(0, 0.43, 1.62), V(0, 1, 0.25), V(0, 0, -1), 0.30, 0.12)].filter(Boolean);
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
  const matOf = (k) => (k === 'paint' ? paint : k === 'helmet' ? helmet : mm[k] || mm.black);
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
  const dash = new THREE.Group(); p.dash.matrix.decompose(dash.position, dash.quaternion, dash.scale); for (const k in G.dash) dash.add(mesh(G.dash[k], k)); src.add(dash);
  const steer = new THREE.Group(); p.steer.matrix.decompose(steer.position, steer.quaternion, steer.scale);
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
