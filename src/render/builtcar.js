// The cars modelled in Blender (tools/blender/*_model.py → src/assets/*-game.glb), with their textures baked in: the
// Esferair 312/67 and the Brabant BT24. Built once per car definition in the same "model space" as the Linus glTF
// (x = car's left, y up, z forward, ground y = 0), so carmodel.js can place, steer and animate them like the Linus.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import esferairGlb from '../assets/esferair-312-67-game.glb';
import brabantGlb from '../assets/brabant-bt24-game.glb';

// per model: node name prefix, where the front axle and tyres are, tach [full scale, red, amber], mirror glass size
// (w, h), the race numbers (colour, then [position, facing, up, size, depth] on the flanks and nose)
export const BUILT = {
  ferrari312: { glb: esferairGlb, prefix: 'F312', zF: 1.2, yF: 0.287, rF: 0.287, rR: 0.318, tach: [12000, 10800, 10300], mirror: [0.094, 0.065], ink: '#f7f5ee', dialX: 0.169,
    decals: [[[0.36, 0.385, 0.075], [1, 0, 0], [0, 1, 0], 0.34, 0.16], [[-0.36, 0.385, 0.075], [-1, 0, 0], [0, 1, 0], 0.34, 0.16], [[0, 0.47, 1.53], [0, 1, 0.12], [0, 0, -1], 0.26, 0.14]] },
  bt24: { glb: brabantGlb, prefix: 'BT24', zF: 1.194, yF: 0.29, rF: 0.29, rR: 0.318, tach: [10000, 8500, 8000], mirror: [0.076, 0.076], ink: '#141414', dialX: 0.163,
    decals: [[[0.32, 0.385, -0.055], [1, 0, 0], [0, 1, 0], 0.27, 0.16], [[-0.32, 0.385, -0.055], [-1, 0, 0], [0, 1, 0], 0.27, 0.16], [[0, 0.48, 1.585], [0, 1, 0.13], [0, 0, -1], 0.3, 0.14]] },
};
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ materials: the model's own, lit by the game's sky
const MATS = {};
function mats(model, env) {
  if (MATS[model]) return MATS[model];
  const ENV = { chrome: 1.1, alu: 0.9, mirror: 1.2, mag: 0.9, paint: 0.9, tyreF: 0.15, tyreR: 0.15, black: 0.3, rubber: 0.15, crackle: 0.25, leather: 0.3, overalls: 0.25, glove: 0.25, cloth: 0.35, gold: 0.9, vinyl: 0.3, wheeldark: 0.5 };
  const M = MATS[model] = {};
  for (const k in SRC_MATS[model]) {
    const m = SRC_MATS[model][k];
    m.envMap = env; m.envMapIntensity = ENV[k] ?? 0.6;
    for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 8;
    if (k === 'glass') { m.transparent = true; m.depthWrite = false; }
    M[k] = m;
  }
  return M;
}

// race numerals (condensed, period sign-writer style) on a transparent ground
export function numeralTex(num, ink = '#f7f5ee') {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.clearRect(0, 0, 256, 256); x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.save(); x.translate(128, 136); x.scale(num.length > 1 ? 0.6 : 0.78, 1.08);
  x.font = '900 220px "Arial Black","Helvetica Neue",Arial,sans-serif'; x.lineJoin = 'round'; x.strokeStyle = ink; x.lineWidth = 18; x.strokeText(num, 0, 0); x.fillText(num, 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// ------------------------------------------------------------------ the model (built in Blender: tools/blender/esf_model.py)
const SRC = {}, SRC_MATS = {};
async function loadOne(model) {
  const { glb, prefix } = BUILT[model];
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); await MeshoptDecoder.ready;
  // textures as <img> rather than fetched blobs: a strict page policy can block fetch() of blob: URLs
  const bitmap = window.createImageBitmap; window.createImageBitmap = undefined;
  const loading = loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  window.createImageBitmap = bitmap;
  const gltf = await loading;
  SRC_MATS[model] = {};
  gltf.scene.traverse(o => { if (o.isMesh) SRC_MATS[model][o.material.name] = o.material; });
  SRC[model] = gltf.scene.getObjectByName(prefix + '_Root') || gltf.scene; SRC[model].updateMatrixWorld(true);
}
let loaded = null;
export function loadBuiltCars() {
  return loaded || (loaded = (async () => { for (const model in BUILT) await loadOne(model); })());   // one at a time: each swaps createImageBitmap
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
export const HELMET_CENTRE = [0, 0.75, -0.135];
export function driverHeadParts() { const R = SRC.ferrari312; return collect(R.getObjectByName('F312_Head'), R); }

// ------------------------------------------------------------------ the parts list
// Returns { stat: [[geo, matKey]], wheels: {FL:{spin:[], fixed:[]}, …}, steer: {matrix, parts, wrists}, shoulders, elbows,
//           helmet: [[geo, key]], mirrors: [pos], dash: {matrix, faceZ, gauges}, dashGeo, decals }
const CACHE = new Map();
const subs = (P) => new Set([P + '_Head', P + '_Steer', P + '_Dash', P + '_Arms', P + '_MirrorGlass', ...['FL', 'FR', 'RL', 'RR'].flatMap(c => [P + '_Wheel_' + c, P + '_Upright_' + c])]);
function parts(def) {
  if (CACHE.has(def.id)) return CACHE.get(def.id);
  const spec = BUILT[def.model], P = spec.prefix, R = SRC[def.model], node = (n) => R.getObjectByName(P + '_' + n), local = (n) => { const o = node(n); return new THREE.Matrix4().copy(R.matrixWorld).invert().multiply(o.matrixWorld); };
  const out = { stat: collect(R, R, subs(P)), helmet: collect(node('Head'), R), wheels: {} };
  for (const c of ['FL', 'FR', 'RL', 'RR']) out.wheels[c] = { spin: collect(node('Wheel_' + c), node('Wheel_' + c)), fixed: collect(node('Upright_' + c), node('Upright_' + c)) };
  out.mirrors = ['L', 'R'].map(s => new THREE.Vector3().setFromMatrixPosition(local('Mirror_' + s)));
  // arms: shoulder, rest elbow; the wrists ride on the steering wheel (given here in its frame)
  out.shoulders = [V(0.175, 0.605, -0.19), V(-0.175, 0.605, -0.19)];
  out.elbows = [V(0.235, 0.49, -0.07), V(-0.235, 0.49, -0.07)];
  const sm = local('Steer'), inv = sm.clone().invert();
  out.steer = { matrix: sm, parts: collect(node('Steer'), node('Steer')), wrists: [V(0.15, 0.575, 0.055).applyMatrix4(inv), V(-0.15, 0.575, 0.055).applyMatrix4(inv)] };
  // dash: the dials are printed on the model, so only live needles are added. [x, y, radius, angle at zero, angle at
  // full scale] in the panel's frame (+x is the driver's left; angles clockwise from 12 o'clock as the driver sees them)
  const D = Math.PI / 180;
  out.dash = { matrix: local('Dash'), faceZ: -0.0095, printed: true,
    gauges: { tach: [0, 0.002, 0.052, -140 * D, 140 * D], oil: [0.1, 0.002, 0.030, -130 * D, 130 * D], water: [-0.1, 0.002, 0.030, -120 * D, 120 * D],
      amps: [spec.dialX, -0.012, 0.025, -120 * D, 120 * D], fuel: [-spec.dialX, -0.012, 0.025, -110 * D, 110 * D] } };
  out.dashGeo = collect(node('Dash'), node('Dash'));
  out.glass = collect(node('MirrorGlass'), R);   // the player's car shows a live picture there instead
  // race numbers painted onto the tub: on the flanks and across the nose
  const tub = collect(node('Tub'), R).map(([g]) => g); const body = tub.length > 1 ? mergeGeometries(tub) : tub[0];
  const bm = new THREE.Mesh(body); bm.updateMatrixWorld(true);
  const decal = (pos, dir, up, size, depth) => {
    dir.normalize(); up.addScaledVector(dir, -up.dot(dir)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir));
    const g = new DecalGeometry(bm, pos, e, V(size, size, depth)); return g.attributes.position.count ? g : null;
  };
  out.decals = spec.decals.map(([p, d, u, size, depth]) => decal(V(...p), V(...d), V(...u), size, depth)).filter(Boolean);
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
export function buildBuiltCar(def, livery, full, env) {
  const mm = mats(def.model, env), p = parts(def), spec = BUILT[def.model];
  const paint = mm.paint;                      // the colour, rivets and panel joints are in the texture
  const helmet = mm.helmet.clone(); helmet.color.set(livery.helmet || '#f0efe8');
  const matOf = (k) => (k === 'paint' ? paint : k === 'helmet' ? helmet : mm[k] || mm.black);
  const src = new THREE.Group(); src.name = spec.prefix + '_Root';
  const mesh = (g, k) => { const m = new THREE.Mesh(g, matOf(k)); m.castShadow = k !== 'glass' && k !== 'gauges'; return m; };
  let key = def.id;
  if (!MERGED.has(key)) MERGED.set(key, { stat: mergeBy(p.stat), helmet: mergeBy(p.helmet), steer: mergeBy(p.steer.parts), dash: mergeBy(p.dashGeo), glass: mergeBy(p.glass),
    wheels: Object.fromEntries(Object.entries(p.wheels).map(([c, w]) => [c, { spin: mergeBy(w.spin), fixed: mergeBy(w.fixed) }])) });
  const G = MERGED.get(key);
  for (const k in G.stat) src.add(mesh(G.stat[k], k));
  if (!full) for (const k in G.glass) src.add(mesh(G.glass[k], k));
  const head = new THREE.Group(); for (const k in G.helmet) head.add(mesh(G.helmet[k], k)); src.add(head);
  const rm = new THREE.MeshStandardMaterial({ map: numeralTex(livery.number || '8', spec.ink), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false, envMap: env, envMapIntensity: 0.4 });
  for (const g of p.decals) src.add(new THREE.Mesh(g, rm));
  const dash = new THREE.Group(); p.dash.matrix.decompose(dash.position, dash.quaternion, dash.scale); for (const k in G.dash) dash.add(mesh(G.dash[k], k)); src.add(dash);
  const steer = new THREE.Group(); p.steer.matrix.decompose(steer.position, steer.quaternion, steer.scale);
  for (const k in G.steer) steer.add(mesh(G.steer[k], k)); src.add(steer);
  const wrists = p.steer.wrists.map((w) => { const o = new THREE.Object3D(); o.position.copy(w); steer.add(o); return o; });   // the gloves are part of the wheel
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
