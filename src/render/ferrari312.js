// Esferair 312/67 — built in Blender (tools/blender/esf_model.py → src/assets/esferair-312-67-game.glb), with its
// textures baked in. Built once per car definition in the same "model space" as the Linus glTF (x = car's left,
// y up, z forward, ground y = 0, front axle at z = ZF), so carmodel.js can place, steer and animate it like the Linus.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import glb from '../assets/esferair-312-67-game.glb';

export const FER = { zF: 1.2, yF: 0.287, rF: 0.287, rR: 0.318 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ materials: the model's own, lit by the game's sky
let M = null;
function mats(env) {
  if (M) return M;
  const ENV = { chrome: 1.1, alu: 0.9, mirror: 1.2, mag: 0.9, paint: 0.9, tyreF: 0.15, tyreR: 0.15, black: 0.3, rubber: 0.15, crackle: 0.25, leather: 0.3, overalls: 0.25, glove: 0.25, cloth: 0.35 };
  M = {};
  for (const k in SRC_MATS) {
    const m = SRC_MATS[k];
    m.envMap = env; m.envMapIntensity = ENV[k] ?? 0.6;
    for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 8;
    if (k === 'glass') { m.transparent = true; m.depthWrite = false; }
    M[k] = m;
  }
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
// ------------------------------------------------------------------ the model (built in Blender: tools/blender/esf_model.py)
let SRC = null;
const SRC_MATS = {};
export async function loadFerrariModel() {
  if (SRC) return SRC;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); await MeshoptDecoder.ready;
  // textures as <img> rather than fetched blobs: a strict page policy can block fetch() of blob: URLs
  const bitmap = window.createImageBitmap; window.createImageBitmap = undefined;
  const loading = loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  window.createImageBitmap = bitmap;
  const gltf = await loading;
  gltf.scene.traverse(o => { if (o.isMesh) SRC_MATS[o.material.name] = o.material; });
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
export const HELMET_CENTRE = [0, 0.75, -0.135];
export function driverHeadParts() { return collect(SRC.getObjectByName('F312_Head'), SRC); }

// ------------------------------------------------------------------ the parts list
// Returns { stat: [[geo, matKey]], wheels: {FL:{spin:[], fixed:[]}, …}, steer: {matrix, parts, wrists}, shoulders, elbows,
//           helmet: [[geo, key]], mirrors: [pos], dash: {matrix, faceZ, gauges}, dashGeo, decals }
const CACHE = new Map();
const SUBS = ['F312_Head', 'F312_Steer', 'F312_Dash', 'F312_Arms', 'F312_MirrorGlass', ...['FL', 'FR', 'RL', 'RR'].flatMap(c => ['F312_Wheel_' + c, 'F312_Upright_' + c])];
function parts(def) {
  if (CACHE.has(def.id)) return CACHE.get(def.id);
  const R = SRC, node = (n) => R.getObjectByName(n), local = (n) => { const o = node(n); return new THREE.Matrix4().copy(R.matrixWorld).invert().multiply(o.matrixWorld); };
  const out = { stat: collect(R, R, new Set(SUBS)), helmet: collect(node('F312_Head'), R), wheels: {} };
  for (const c of ['FL', 'FR', 'RL', 'RR']) out.wheels[c] = { spin: collect(node('F312_Wheel_' + c), node('F312_Wheel_' + c)), fixed: collect(node('F312_Upright_' + c), node('F312_Upright_' + c)) };
  out.mirrors = ['L', 'R'].map(s => new THREE.Vector3().setFromMatrixPosition(local('F312_Mirror_' + s)));
  // arms: shoulder, rest elbow; the wrists ride on the steering wheel (given here in its frame)
  out.shoulders = [V(0.175, 0.605, -0.19), V(-0.175, 0.605, -0.19)];
  out.elbows = [V(0.235, 0.49, -0.07), V(-0.235, 0.49, -0.07)];
  const sm = local('F312_Steer'), inv = sm.clone().invert();
  out.steer = { matrix: sm, parts: collect(node('F312_Steer'), node('F312_Steer')), wrists: [V(0.15, 0.575, 0.055).applyMatrix4(inv), V(-0.15, 0.575, 0.055).applyMatrix4(inv)] };
  // dash: the dials are printed on the model, so only live needles are added. [x, y, radius, angle at zero, angle at
  // full scale] in the panel's frame (+x is the driver's left; angles clockwise from 12 o'clock as the driver sees them)
  const D = Math.PI / 180;
  out.dash = { matrix: local('F312_Dash'), faceZ: -0.0095, printed: true,
    gauges: { tach: [0, 0.002, 0.052, -140 * D, 140 * D], oil: [0.1, 0.002, 0.030, -130 * D, 130 * D], water: [-0.1, 0.002, 0.030, -120 * D, 120 * D],
      amps: [0.169, -0.012, 0.025, -120 * D, 120 * D], fuel: [-0.169, -0.012, 0.025, -110 * D, 110 * D] } };
  out.dashGeo = collect(node('F312_Dash'), node('F312_Dash'));
  out.glass = collect(node('F312_MirrorGlass'), R);   // the player's car shows a live picture there instead
  // race numbers painted onto the tub: on the flanks and across the nose
  const tub = collect(node('F312_Tub'), R).map(([g]) => g); const body = tub.length > 1 ? mergeGeometries(tub) : tub[0];
  const bm = new THREE.Mesh(body); bm.updateMatrixWorld(true);
  const decal = (pos, dir, up, size, depth) => {
    dir.normalize(); up.addScaledVector(dir, -up.dot(dir)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir));
    const g = new DecalGeometry(bm, pos, e, V(size, size, depth)); return g.attributes.position.count ? g : null;
  };
  out.decals = [decal(V(0.36, 0.385, 0.075), V(1, 0, 0), V(0, 1, 0), 0.34, 0.16), decal(V(-0.36, 0.385, 0.075), V(-1, 0, 0), V(0, 1, 0), 0.34, 0.16),
    decal(V(0, 0.47, 1.53), V(0, 1, 0.12), V(0, 0, -1), 0.26, 0.14)].filter(Boolean);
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
  const paint = mm.paint;                      // the red, rivets and panel joints are in the texture
  const helmet = mm.helmet.clone(); helmet.color.set(livery.helmet || '#f0efe8');
  const matOf = (k) => (k === 'paint' ? paint : k === 'helmet' ? helmet : mm[k] || mm.black);
  const src = new THREE.Group(); src.name = 'F312_Root';
  const mesh = (g, k) => { const m = new THREE.Mesh(g, matOf(k)); m.castShadow = k !== 'glass' && k !== 'gauges'; return m; };
  let key = def.id;
  if (!MERGED.has(key)) MERGED.set(key, { stat: mergeBy(p.stat), helmet: mergeBy(p.helmet), steer: mergeBy(p.steer.parts), dash: mergeBy(p.dashGeo), glass: mergeBy(p.glass),
    wheels: Object.fromEntries(Object.entries(p.wheels).map(([c, w]) => [c, { spin: mergeBy(w.spin), fixed: mergeBy(w.fixed) }])) });
  const G = MERGED.get(key);
  for (const k in G.stat) src.add(mesh(G.stat[k], k));
  if (!full) for (const k in G.glass) src.add(mesh(G.glass[k], k));
  const head = new THREE.Group(); for (const k in G.helmet) head.add(mesh(G.helmet[k], k)); src.add(head);
  const rm = new THREE.MeshStandardMaterial({ map: numeralTex(livery.number || '8'), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false, envMap: env, envMapIntensity: 0.4 });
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
