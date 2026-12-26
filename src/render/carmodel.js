// Linus 49 visual from the supplied glTF model. The player's car uses the full-detail model
// (textures, clearcoat paint, live steering wheel, arms, gauges, mirrors); rival cars share merged
// geometry (a handful of draw calls each) with their own paint, helmet and number roundels.
//
// Model space (glTF): x = car's left, y up, z forward, ground at y = 0.
// Body space (physics): x forward, y up, z right, origin at the CG.
import * as THREE from 'three';
import { loadSky, skyTexture, SKY_VERT, SKY_FRAG } from './environment.js';
import { HAZE } from './look.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { roundel, tachFace, smallGauge } from './textures.js';
import glb from '../assets/lotus49.glb';
import { buildBuiltCar, BUILT, loadBuiltCars, driverHeadParts, HELMET_CENTRE } from './builtcar.js';
import { addFarModel, updateLod, lodReady } from './carlod.js';

const MODEL = { zF: 1.2065, yF: 0.303, rF: 0.302, rR: 0.333 };
const CORNERS = ['FL', 'FR', 'RL', 'RR'];
const LIVERY_MATS = new Set(['L49_Paint', 'L49_Yellow', 'L49_Helmet', 'L49_HelmetBand']);
let P = null;

// ------------------------------------------------------------------ loading
export async function loadCarModel(renderer) {
  if (P) return P;
  await lodReady;
  await loadBuiltCars();
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  await MeshoptDecoder.ready;
  // textures as <img> rather than fetched blobs: a strict page policy can block fetch() of blob: URLs
  const bitmap = window.createImageBitmap; window.createImageBitmap = undefined;
  const loading = loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  window.createImageBitmap = bitmap;
  const gltf = await loading;
  const scene = gltf.scene; scene.updateMatrixWorld(true);
  tightenGrip(scene);
  swapLotusHead(scene);
  const env = await makeEnv(renderer);
  const mats = {};
  scene.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material; mats[m.name] = m;
    m.envMap = env; m.envMapIntensity = m.metalness > 0.5 ? 1.0 : 0.55;
    o.castShadow = true; o.receiveShadow = false;
  });
  P = { scene, mats, env };
  P.lod = buildShared(scene, env);
  P.tex = { tach: tachFace(), oil: smallGauge('OIL', ['0', '25', '50', '75', '100']), water: smallGauge('WATER', ['40', '60', '80', '100', '120']),
    fuel: smallGauge('FUEL', ['E', '', '½', '', 'F']), amps: smallGauge('AMPS', ['-30', '', '0', '', '+30']) };
  return P;
}

// Give the Linus driver the same open-face helmet and wraparound goggles as the Esferair driver: the modelled
// helmet, face, scarf and goggles go, and the shared head is fitted to the Linus helmet's size and place.
// The goggle and strap meshes also hold harness parts lower down, so only their triangles above the
// shoulders are dropped. Done once on the source scene, so the player's car and the merged rivals both get it.
function swapLotusHead(scene) {
  const root = scene.getObjectByName('L49_Root'), head = scene.getObjectByName('L49_DriverHead'); if (!root || !head) return;
  const DROP = new Set(['L49_Helmet', 'L49_HelmetBand', 'L49_Lens', 'L49_Peak', 'L49_Skin', 'L49_Scarf']), TRIM = new Set(['L49_Goggle', 'L49_Strap']);
  const mats = {}, gone = [], toRoot = new THREE.Matrix4(), rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert(), v = new THREE.Vector3();
  head.traverse(o => {
    if (!o.isMesh) return; const n = o.material.name; mats[n] = o.material;
    if (DROP.has(n)) { gone.push(o); return; }
    if (!TRIM.has(n)) return;
    const g = o.geometry, pos = g.attributes.position, idx = g.index ? g.index.array : [...Array(pos.count).keys()], keep = [];
    toRoot.multiplyMatrices(rootInv, o.matrixWorld);
    for (let i = 0; i < idx.length; i += 3) {
      let y = 0; for (let k = 0; k < 3; k++) y += v.fromBufferAttribute(pos, idx[i + k]).applyMatrix4(toRoot).y;
      if (y / 3 < 0.655) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    o.geometry = g.clone(); o.geometry.setIndex(keep);
  });
  for (const o of gone) o.parent.remove(o);
  if (mats.L49_Skin) { mats.White = mats.L49_Skin.clone(); mats.White.color.set('#dedbd2'); }   // the white face mask
  const MAP = { helmet: 'L49_Helmet', paintplain: 'L49_HelmetBand', cloth: 'White', black: 'L49_Goggle', leather: 'L49_Goggle', lens: 'L49_Lens' };
  const [cx, cy, cz] = HELMET_CENTRE, k = 0.96;
  const fit = new THREE.Matrix4().copy(head.matrixWorld).invert().multiply(root.matrixWorld)
    .multiply(new THREE.Matrix4().makeTranslation(0, 0.75, -0.11)).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -cz));
  for (const [geo, key] of driverHeadParts()) {
    const mat = mats[MAP[key]] || mats.L49_Goggle; if (!mat) continue;
    const g = geo.clone(); g.applyMatrix4(fit);
    const m = new THREE.Mesh(g, mat); m.name = 'L49_DriverHead_New_' + key; head.add(m);
  }
  scene.updateMatrixWorld(true);
}

// Close the driver's hands around the rim: glove vertices near the rim are pulled toward the rim's
// tube (centreline radius 0.139 m, tube radius 0.011 m); wrists and cuffs further back are left alone.
function tightenGrip(scene) {
  const sw = scene.getObjectByName('L49_SteerWheel'); if (!sw) return;
  const R0 = 0.139, tube = 0.0125, k = 0.62, inner = 0.045, outer = 0.085;
  const v = new THREE.Vector3();
  for (const name of ['L49_SteerWheel_Glove', 'L49_SteerWheel_GloveBack']) {
    const node = sw.getObjectByName(name); if (!node) continue;
    node.traverse(o => {
      if (!o.isMesh) return;
      const g = flat(o, sw, { uv: true }), pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const r = Math.hypot(v.x, v.y); if (r < 1e-4) continue;
        const dr = r - R0, dz = v.z, d = Math.hypot(dr, dz);
        if (d <= tube || d >= outer) continue;
        const blend = d < inner ? 1 : 1 - (d - inner) / (outer - inner);
        const nd = tube + (d - tube) * (1 - (1 - k) * blend), f = nd / d;
        const nr = R0 + dr * f;
        pos.setXYZ(i, v.x * nr / r, v.y * nr / r, dz * f);
      }
      pos.needsUpdate = true;
      // geometry is now in the steering wheel's space: drop the mesh's own transform to match
      o.geometry = g;
      const toSw = new THREE.Matrix4().copy(o.parent.matrixWorld).invert().multiply(sw.matrixWorld);
      toSw.decompose(o.position, o.quaternion, o.scale);
    });
  }
  scene.updateMatrixWorld(true);
}

// A small outdoor environment (sky, bright horizon, grass, sun) so paint and metal have something to reflect.
async function makeEnv(renderer) {
  await loadSky();
  const s = new THREE.Scene();
  const sunDir = new THREE.Vector3(-0.42, 0.78, 0.32).normalize();
  const g = new THREE.SphereGeometry(50, 48, 24), mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: skyTexture() }, sunDir: { value: sunDir }, haze: { value: HAZE } }, vertexShader: SKY_VERT,
    fragmentShader: `${SKY_FRAG} void main(){ vec3 d = normalize(vDir), c = skyColour(d); float sd = max(dot(d, sunDir), 0.0); c += vec3(1.0, 0.93, 0.8) * smoothstep(0.996, 0.9985, sd) * 26.0;
      vec3 gnd = mix(vec3(0.10, 0.13, 0.05), vec3(0.085, 0.082, 0.078), smoothstep(-0.12, -0.35, d.y)); gl_FragColor = vec4(d.y < 0.0 ? gnd : c * 0.85, 1.0); }` });
  s.add(new THREE.Mesh(g, mat));
  // a couple of grandstand-roof shapes on the horizon break up the reflections
  const dark = new THREE.MeshBasicMaterial({ color: 0x2e2a26 });
  for (const a of [0.4, 2.2, 4.1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(30, 6, 2), dark); b.position.set(Math.cos(a) * 45, 2, Math.sin(a) * 45); b.lookAt(0, 2, 0); s.add(b); }
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.01); pm.dispose();
  g.dispose(); return rt.texture;
}

// Geometry of `mesh` in `ref`'s space, with plain float attributes and a baked colour.
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
function flat(mesh, ref, { uv = false, color = null } = {}) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) {
    const a = src.attributes[k], arr = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { arr[i * 3] = a.getX(i); arr[i * 3 + 1] = a.getY(i); arr[i * 3 + 2] = a.getZ(i); }
    g.setAttribute(k, new THREE.BufferAttribute(arr, 3));
  }
  if (uv && src.attributes.uv) {
    const a = src.attributes.uv, arr = new Float32Array(a.count * 2);
    for (let i = 0; i < a.count; i++) { arr[i * 2] = a.getX(i); arr[i * 2 + 1] = a.getY(i); }
    g.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  else { const ix = []; for (let i = 0; i < src.attributes.position.count; i++) ix.push(i); g.setIndex(ix); }
  _inv.copy(ref.matrixWorld).invert(); _m.multiplyMatrices(_inv, mesh.matrixWorld); g.applyMatrix4(_m);
  if (color) {
    const n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return g;
}
const TEX_COLOUR = { L49_Dials: 0x101010, L49_Gauze: 0x7a7a78, L49_Radiator: 0x3a3a38, L49_Tyre: 0x161616 };
function whiteCol() { return new THREE.Color(0.74, 0.74, 0.7); }
function classOf(m) {
  if (m.transparent) return 'glass';
  return (m.metalness ?? 1) >= 0.5 ? 'metal' : 'matte';
}
function bakeColour(m) { return TEX_COLOUR[m.name] !== undefined ? new THREE.Color(TEX_COLOUR[m.name]) : m.color.clone(); }

// Merged geometry shared by every rival car.
function buildShared(scene, env) {
  const root = scene.getObjectByName('L49_Root') || scene;
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.32, envMap: env, envMapIntensity: 1 });
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.55, envMap: env, envMapIntensity: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fb0b0, transparent: true, opacity: 0.2, roughness: 0.05, depthWrite: false, envMap: env });
  const mats = { metal, matte, glass };
  const body = { metal: [], matte: [], glass: [] }, livery = {}, numberMeshes = [];
  const fixed = ['L49_Body', 'L49_DriverHead', 'L49_SteerWheel', 'L49_Sleeve_L', 'L49_Sleeve_R'].map(n => root.getObjectByName(n));
  for (const grp of fixed) grp.traverse(o => {
    if (!o.isMesh) return;
    const mn = o.material.name;
    // the modelled digits fill holes in the white discs: rivals get them painted white, then their own number on top
    if (mn === 'L49_Number') { numberMeshes.push(o); body.matte.push(flat(o, root, { color: scene.getObjectByName('L49_Body_White') ? whiteCol(o) : new THREE.Color(1, 1, 1) })); return; }
    if (LIVERY_MATS.has(mn)) { (livery[mn] = livery[mn] || []).push(flat(o, root)); return; }
    body[classOf(o.material)].push(flat(o, root, { color: bakeColour(o.material) }));
  });
  const merge = (list) => list.length ? mergeGeometries(list) : null;
  const out = { mats, body: {}, livery: {}, wheels: {} };
  for (const k in body) out.body[k] = merge(body[k]);
  for (const k in livery) out.livery[k] = merge(livery[k]);
  // wheel corners: spinning parts (tyre with its own textured material + merged rest), and the upright/caliper
  for (const c of CORNERS) {
    const node = root.getObjectByName('L49_Wheel_' + c), cal = root.getObjectByName('L49_Caliper_' + c);
    const spin = { metal: [], matte: [] }; let tyre = null;
    node.traverse(o => { if (!o.isMesh) return; if (o.material.name === 'L49_Tyre') { tyre = { geo: flat(o, node, { uv: true }), mat: o.material }; return; } const k = classOf(o.material); (spin[k] || spin.matte).push(flat(o, node, { color: bakeColour(o.material) })); });
    const fixedParts = { metal: [], matte: [] };
    cal.traverse(o => { if (!o.isMesh) return; const k = classOf(o.material); (fixedParts[k] || fixedParts.matte).push(flat(o, cal, { color: bakeColour(o.material) })); });
    out.wheels[c] = { tyre, spin: { metal: merge(spin.metal), matte: merge(spin.matte) }, fixed: { metal: merge(fixedParts.metal), matte: merge(fixedParts.matte) } };
  }
  // number roundel decals projected onto the white discs on the flanks and the nose
  const white = numberMeshes.slice(); root.getObjectByName('L49_Body').traverse(o => { if (o.isMesh && o.material.name === 'L49_White') white.push(o); });
  const ref = root;
  // projector basis: z out of the surface, y = the digit's up, x = viewer's right
  const decal = (pos, dir, up, size, depth) => {
    dir.normalize(); up.addScaledVector(dir, -up.dot(dir)).normalize();
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, dir), up, dir));
    const geos = white.map(w => {
      const g = new DecalGeometry(w, pos, e, new THREE.Vector3(size, size, depth));
      _inv.copy(ref.matrixWorld).invert(); g.applyMatrix4(_inv); g.deleteAttribute('normal'); g.computeVertexNormals(); return g;
    }).filter(g => g.attributes.position.count > 0);
    return geos.length ? mergeGeometries(geos) : null;
  };
  const Y = () => new THREE.Vector3(0, 1, 0);
  out.decals = [
    decal(new THREE.Vector3(0.33, 0.294, -0.125), new THREE.Vector3(1, 0, 0), Y(), 0.33, 0.2),
    decal(new THREE.Vector3(-0.33, 0.294, -0.125), new THREE.Vector3(-1, 0, 0), Y(), 0.33, 0.2),
    decal(new THREE.Vector3(0.002, 0.442, 1.79), new THREE.Vector3(0, 0.99, 0.13), new THREE.Vector3(0, 0, 1), 0.3, 0.12),
  ].filter(Boolean);
  return out;
}

// ------------------------------------------------------------------ cars
export function buildCar(car, livery, { lod = 0 } = {}) {
  if (!P) throw new Error('car model not loaded');
  const vis = BUILT[car.def.model] ? buildBlenderCar(car, livery, lod) : buildLotusCar(car, livery, lod);
  if (lod > 0) addFarModel(vis, car.def.model || 'lotus49', P.env);   // rivals: one merged mesh when far away
  addBrakeLight(vis, car);   // after the merge, so it stays its own (glowing) part at any distance
  return vis;
}

// ------------------------------------------------------------------ brake light (not period: a small modern-style
// rain light on the back of the gearbox, with a little bloom). Mounted where a ray from behind first meets the car
// on its centre line, just above the rear axle; worked out once per model.
const lampMount = new Map();
let _glowTex = null;
function glowTex() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,200,190,0.9)'); g.addColorStop(0.35, 'rgba(255,60,40,0.35)'); g.addColorStop(1, 'rgba(255,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c); _glowTex.colorSpace = THREE.SRGBColorSpace; return _glowTex;
}
function addBrakeLight(vis, car) {
  const key = car.def.model || 'lotus49';
  let m = lampMount.get(key);
  if (!m) {
    vis.root.updateMatrixWorld(true);
    const rw = car.wheels.find(w => !w.front), meshes = [];
    vis.root.traverse(o => { if (o.isMesh && o !== vis.shadow && o.visible !== false) meshes.push(o); });
    const rc = new THREE.Raycaster(), best = { x: Infinity, y: 0 };
    for (let dy = 0.0; dy <= 0.2001; dy += 0.025) {
      const y = rw.hp.y + dy;
      rc.set(new THREE.Vector3(rw.hp.x - 3, y, 0), new THREE.Vector3(1, 0, 0)); rc.far = 3.5;
      const hit = rc.intersectObjects(meshes, false)[0];
      if (hit && hit.point.x < best.x) { best.x = hit.point.x; best.y = y; }
    }
    m = isFinite(best.x) ? { x: best.x - 0.006, y: best.y } : { x: rw.hp.x - 0.5, y: rw.hp.y + 0.08 };
    lampMount.set(key, m);
  }
  const g = new THREE.Group(); g.position.set(m.x, m.y, 0);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.035, 0.07), new THREE.MeshBasicMaterial({ color: 0x3a0605 }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  glow.position.x = -0.03; glow.scale.setScalar(0.45); glow.renderOrder = 4; glow.visible = false;
  g.add(lens, glow); vis.root.add(g);
  vis.brake = { lens, glow, k: 0 };
}
const _back = new THREE.Vector3(), _toCam = new THREE.Vector3();
function syncBrakeLight(vis, car, dt, camPos) {
  const B = vis.brake; if (!B) return;
  const on = car.ctrl.brake > 0.05 ? 1 : 0;
  B.k += (on - B.k) * Math.min(1, dt * 30);       // a bulb: fast but not instant
  B.lens.material.color.setRGB(0.05 + 0.95 * B.k, 0.012 + 0.08 * B.k, 0.01 + 0.05 * B.k);
  // the bloom is only seen from behind (the lamp faces backwards)
  let face = 1;
  if (camPos) { _back.set(-1, 0, 0).applyQuaternion(vis.root.quaternion); _toCam.copy(camPos).sub(vis.root.position).normalize(); face = Math.max(0, _back.dot(_toCam) + 0.15) / 1.15; }
  const a = B.k * face;
  B.glow.visible = a > 0.01; B.glow.material.opacity = a;
  // keep the glow readable further back: it never shrinks below ~0.9% of the distance (a few pixels at 100 m)
  if (camPos) B.glow.scale.setScalar(Math.max(0.45, vis.root.position.distanceTo(camPos) * 0.009));
}
function buildLotusCar(car, livery, lod) {
  const root = new THREE.Group();
  const model = new THREE.Group(); model.rotation.y = Math.PI / 2; root.add(model);
  const wf = car.wheels.find(w => w.front);
  model.position.set(wf.hp.x - MODEL.zF, wf.hp.y - MODEL.yF, 0);
  const full = lod === 0;
  const vis = { root, model, wheels: [], mirrors: [], helmet: null, steer: null, arms: null };
  let src = null;
  if (full) {
    src = P.scene.clone(true);
    model.add(src);
    vis.helmet = src.getObjectByName('L49_DriverHead');
  } else {
    const L = P.lod, liv = liveryMats(livery);
    for (const k in L.body) if (L.body[k]) { const m = new THREE.Mesh(L.body[k], L.mats[k]); m.castShadow = k !== 'glass'; model.add(m); }
    for (const k in L.livery) { const m = new THREE.Mesh(L.livery[k], liv[k]); m.castShadow = k === 'L49_Paint'; model.add(m); }
    const rm = new THREE.MeshStandardMaterial({ map: roundel(livery.number || '0', livery.numberBg || '#fff', '#111'), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false, envMap: P.env, envMapIntensity: 0.4 });
    for (const g of L.decals) model.add(new THREE.Mesh(g, rm));
    vis.helmet = new THREE.Group();
  }
  // wheels: pivot (steer + suspension, body space) → ori (model axes, scaled to the physics tyre) → spin
  for (const w of car.wheels) {
    const c = (w.front ? 'F' : 'R') + (w.side > 0 ? 'R' : 'L');
    const pivot = new THREE.Group(); pivot.position.copy(w.hp); root.add(pivot);
    const ori = new THREE.Group(); ori.rotation.y = Math.PI / 2; ori.scale.setScalar(w.R / (w.front ? MODEL.rF : MODEL.rR)); pivot.add(ori);
    const spin = new THREE.Group(); ori.add(spin);
    if (full) {
      const wn = src.getObjectByName('L49_Wheel_' + c), cn = src.getObjectByName('L49_Caliper_' + c);
      wn.position.set(0, 0, 0); cn.position.set(0, 0, 0);
      spin.add(wn); ori.add(cn);
    } else {
      const W = P.lod.wheels[c], M = P.lod.mats;
      if (W.tyre) { const t = new THREE.Mesh(W.tyre.geo, W.tyre.mat); t.castShadow = true; spin.add(t); }
      for (const k of ['metal', 'matte']) { if (W.spin[k]) spin.add(new THREE.Mesh(W.spin[k], M[k])); if (W.fixed[k]) ori.add(new THREE.Mesh(W.fixed[k], M[k])); }
    }
    vis.wheels.push({ w, pivot, spin });
  }
  if (full) {
    // live steering wheel; the arms follow it (the modelled sleeves are fixed, so we swap them for jointed ones)
    const sw = src.getObjectByName('L49_SteerWheel');
    vis.steer = { node: sw, base: sw.quaternion.clone() };
    for (const n of ['L49_Sleeve_L', 'L49_Sleeve_R']) src.getObjectByName(n).visible = false;
    const sleeveMat = P.mats.L49_Overalls;
    vis.arms = ['L', 'R'].map(s => {
      const S = src.getObjectByName('L49_ArmUpper_' + s).position.clone(), E0 = src.getObjectByName('L49_ArmFore_' + s).position.clone();
      const wrist = src.getObjectByName('L49_Wrist_' + s); src.updateMatrixWorld(true);
      const W0 = modelPoint(src, wrist);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.047, 1, 4, 10), sleeveMat), fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 1, 4, 10), sleeveMat);
      upper.castShadow = fore.castShadow = true; src.add(upper, fore);
      return { S, E0, wrist, L1: S.distanceTo(E0), L2: E0.distanceTo(W0), upper, fore };
    });
    // mirror glass (the render target is applied by the caller): a disc filling the model's own 86 mm round glass,
    // which is hidden (it sits in the same plane, so the two would fight)
    src.traverse(o => { if (o.isMesh && o.material && o.material.name === 'L49_Mirror') o.visible = false; });
    for (const s of [1, -1]) {
      const g = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), new THREE.MeshBasicMaterial({ color: 0x8a8a8a }));
      g.scale.set(0.086, 0.086, 1); g.rotation.y = Math.PI; g.position.set(s * 0.3, 0.6125, 0.3078); src.add(g); vis.mirrors.push(g);
    }
  }
  // soft contact shadow under the car and darker tyre patches: grounds the car where the sun's shadow map is too coarse
  vis.shadow = new THREE.Mesh(contactGeo(), contactMat().clone());
  vis.shadow.matrixAutoUpdate = false; vis.shadow.renderOrder = -1; vis.shadow.frustumCulled = false;
  root.add(vis.shadow);
  return vis;
}

// The Blender-built cars (Esferair, Brabant): same rig as the Linus (model-space parts, pivots, IK arms, mirrors, contact shadow)
function buildBlenderCar(car, livery, lod) {
  const M = BUILT[car.def.model];
  const root = new THREE.Group();
  const model = new THREE.Group(); model.rotation.y = Math.PI / 2; root.add(model);
  const wf = car.wheels.find(w => w.front);
  model.position.set(wf.hp.x - M.zF, wf.hp.y - M.yF, 0);
  const full = lod === 0;
  const F = buildBuiltCar(car.def, livery, full, P.env), src = F.src;
  model.add(src);
  const vis = { root, model, wheels: [], mirrors: [], helmet: F.head, steer: null, arms: null, dash: { group: F.dash, spec: F.dashSpec, tach: M.tach } };
  for (const w of car.wheels) {
    const c = (w.front ? 'F' : 'R') + (w.side > 0 ? 'R' : 'L');
    const pivot = new THREE.Group(); pivot.position.copy(w.hp); root.add(pivot);
    const ori = new THREE.Group(); ori.rotation.y = Math.PI / 2; ori.scale.setScalar(w.R / (w.front ? M.rF : M.rR)); pivot.add(ori);
    const spin = F.wheels[c].spin; ori.add(spin); ori.add(F.wheels[c].fixed);
    vis.wheels.push({ w, pivot, spin });
  }
  src.updateMatrixWorld(true);
  const arms = F.shoulders.map((S, i) => {
    const E0 = F.elbows[i], wrist = F.wrists[i], W0 = modelPoint(src, wrist);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 1, 4, 10), F.overalls), fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 1, 4, 10), F.overalls);
    upper.castShadow = fore.castShadow = true; src.add(upper, fore);
    limb(upper, S, E0); limb(fore, E0, W0);     // rest pose (rivals keep it)
    return { S: S.clone(), E0: E0.clone(), wrist, L1: S.distanceTo(E0), L2: E0.distanceTo(W0), upper, fore };
  });
  if (full) {
    vis.steer = { node: F.steer, base: F.steer.quaternion.clone() };
    vis.arms = arms;
    for (const p of F.mirrors) {
      const g = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0x8a8a8a }));
      g.scale.set(M.mirror[0], M.mirror[1], 1); g.rotation.y = Math.PI; g.position.copy(p).add(new THREE.Vector3(0, 0, -0.002)); src.add(g); vis.mirrors.push(g);   // fills the bullet head
    }
  }
  vis.shadow = new THREE.Mesh(contactGeo(), contactMat().clone());
  vis.shadow.matrixAutoUpdate = false; vis.shadow.renderOrder = -1; vis.shadow.frustumCulled = false;
  root.add(vis.shadow);
  return vis;
}

// Footprint texture in body coordinates: x from -2.0 m (tail) to +2.7 m (nose), z ±1.05 m.
const SH = { x0: -2.0, x1: 2.7, hw: 1.05 };
let _contactMat = null;
function contactMat() {
  if (_contactMat) return _contactMat;
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const px = (bx) => (bx - SH.x0) / (SH.x1 - SH.x0) * W, pz = (bz) => (bz + SH.hw) / (2 * SH.hw) * H;
  const sx = W / (SH.x1 - SH.x0), sz = H / (2 * SH.hw);
  const blob = (cx, cz, rx, rz, a) => {
    x.save(); x.translate(px(cx), pz(cz)); x.scale(rx * sx, rz * sz);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.6})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, Math.PI * 2); x.fill(); x.restore();
  };
  // body and wings of shadow between the wheels
  blob(0.35, 0, 2.25, 0.62, 0.5);
  blob(0.2, 0, 1.4, 0.95, 0.22);
  // tyre contact patches (front 1.484 m, rear -0.929 m ahead of the CG)
  for (const s of [-1, 1]) { blob(1.484, s * 0.762, 0.36, 0.2, 0.75); blob(-0.929, s * 0.775, 0.42, 0.26, 0.8); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  _contactMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true, toneMapped: false });
  return _contactMat;
}
let _contactGeo = null;
function contactGeo() {
  if (_contactGeo) return _contactGeo;
  const g = new THREE.PlaneGeometry(SH.x1 - SH.x0, SH.hw * 2); g.rotateX(-Math.PI / 2); g.translate((SH.x0 + SH.x1) / 2, 0, 0);
  // rotateX(-90°) puts the texture's top edge at -z; flip v so the canvas rows run -z → +z as drawn
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return (_contactGeo = g);
}

function liveryMats(livery) {
  const m = P.mats, out = {};
  out.L49_Paint = m.L49_Paint.clone(); out.L49_Paint.color.set(livery.body || '#0d4f2b');
  out.L49_Yellow = m.L49_Yellow.clone(); out.L49_Yellow.color.set(livery.stripe || '#f2c12e');
  out.L49_Helmet = m.L49_Helmet.clone(); out.L49_Helmet.color.set(livery.helmet || '#e8e2cf');
  out.L49_HelmetBand = m.L49_HelmetBand.clone(); out.L49_HelmetBand.color.set(livery.body || '#0d4f2b');
  // the paint on the model is very deep; lighter period liveries need a little less clearcoat glare
  for (const k in out) { out[k].envMap = P.env; }
  return out;
}

const _v = new THREE.Vector3();
function modelPoint(src, obj) {
  // position of obj in src's own space
  _inv.copy(src.matrixWorld).invert();
  return new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld).applyMatrix4(_inv);
}

// ------------------------------------------------------------------ cockpit (player only)
// Live gauges laid over the modelled dash; shown in the cockpit view.
export function buildCockpit(car, vis) {
  const g = new THREE.Group(), src = vis.model.children[0];
  if (vis.dash) return buildDashGauges(car, vis, g);
  src.add(g);
  const face = (tx, r, x, y) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ map: tx, color: 0xdedede })); m.rotation.y = Math.PI; m.position.set(x, y, 0.6276); g.add(m); };
  const needle = (len, w, x, y) => {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(w, len), new THREE.MeshBasicMaterial({ color: 0xf1ead2, side: THREE.DoubleSide }));
    n.geometry.translate(0, len * 0.42, 0);
    const piv = new THREE.Group(); piv.position.set(x, y, 0.6268); piv.add(n);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(w * 1.8, 12), new THREE.MeshBasicMaterial({ color: 0x3a3a3a })); cap.rotation.y = Math.PI; cap.position.z = -0.0003; piv.add(cap);
    g.add(piv); return piv;
  };
  const T = P.tex;
  face(T.tach, 0.0384, 0, 0.505); face(T.oil, 0.0259, 0.098, 0.492); face(T.water, 0.0259, -0.098, 0.492);
  face(T.fuel, 0.0192, 0.166, 0.47); face(T.amps, 0.0192, -0.166, 0.47);
  const tachN = needle(0.036, 0.0022, 0, 0.505), oilN = needle(0.024, 0.0016, 0.098, 0.492), watN = needle(0.024, 0.0016, -0.098, 0.492);
  const fuelN = needle(0.018, 0.0014, 0.166, 0.47), ampN = needle(0.018, 0.0014, -0.166, 0.47);
  // canvas gauge angles run clockwise from 3 o'clock; a needle at rest points to 12, and +z rotation is clockwise to the driver
  const tachA = (r) => Math.PI * 0.75 + Math.PI * 1.5 * Math.min(r, 10500) / 10000 + Math.PI / 2;
  const smallA = (f) => Math.PI * 0.8 + Math.PI * 1.4 * Math.min(1, Math.max(0, f)) + Math.PI / 2;
  return {
    group: g,
    update(c) {
      tachN.rotation.z = tachA(c.rpm);
      oilN.rotation.z = smallA(c.engine.running ? 0.35 + c.rpm / 16000 : 0);
      watN.rotation.z = smallA(0.62);
      fuelN.rotation.z = smallA(c.fuel !== undefined && c.def.fuel ? c.fuel / c.def.fuel.capacity : 0.4);
      ampN.rotation.z = smallA(c.engine.running ? 0.55 : 0.5);
    },
  };
}

// gauges on a car-supplied dash (the Blender-built cars): same faces and needles, own positions and tach range
let bezelMat = null;
function buildDashGauges(car, vis, g) {
  vis.dash.group.add(g);
  const sp = vis.dash.spec, z = sp.faceZ, [tMax, tRed, tAmber] = vis.dash.tach;
  const tex = { tach: tachFace(tMax, tRed, tAmber), oil: P.tex.oil, water: P.tex.water, fuel: P.tex.fuel, amps: P.tex.amps };
  const N = {};
  for (const k in sp.gauges) {
    const [x, y, r] = sp.gauges[k];
    if (!sp.printed) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ map: tex[k], color: 0xdedede })); m.rotation.y = Math.PI; m.position.set(x, y, z); g.add(m);
    const bez = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.08, 6, 32), bezelMat || (bezelMat = new THREE.MeshStandardMaterial({ color: 0xcfcfcf, metalness: 1, roughness: 0.2, envMap: P.env }))); bez.position.set(x, y, z - 0.001); g.add(bez);
    }
    const len = r * 0.92, w = r * 0.06;
    const n = new THREE.Mesh(new THREE.PlaneGeometry(w, len), new THREE.MeshBasicMaterial({ color: 0xf1ead2, side: THREE.DoubleSide })); n.geometry.translate(0, len * 0.42, 0);
    const piv = new THREE.Group(); piv.position.set(x, y, z - 0.0008); piv.add(n);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(w * 1.8, 12), new THREE.MeshBasicMaterial({ color: 0x3a3a3a })); cap.rotation.y = Math.PI; cap.position.z = -0.0003; piv.add(cap);
    g.add(piv); N[k] = piv;
  }
  const tachA = (r) => Math.PI * 0.75 + Math.PI * 1.5 * Math.min(r, tMax + 500) / tMax + Math.PI / 2;
  const smallA = (f) => Math.PI * 0.8 + Math.PI * 1.4 * Math.min(1, Math.max(0, f)) + Math.PI / 2;
  // a printed dial gives its own scale ends; `amps` is the fifth dial (oil temperature on the printed panel)
  const angle = (k, f) => sp.printed ? sp.gauges[k][3] + (sp.gauges[k][4] - sp.gauges[k][3]) * Math.min(1.02, Math.max(0, f)) : smallA(f);
  return {
    group: g,
    update(c) {
      N.tach.rotation.z = sp.printed ? angle('tach', c.rpm / 12000) : tachA(c.rpm);
      N.oil.rotation.z = angle('oil', c.engine.running ? 0.35 + c.rpm / 18000 : 0);
      N.water.rotation.z = angle('water', 0.62);
      N.fuel.rotation.z = angle('fuel', c.fuel !== undefined && c.def.fuel ? c.fuel / c.def.fuel.capacity : 0.4);
      N.amps.rotation.z = angle('amps', c.engine.running ? 0.55 : 0.5);
    },
  };
}

// ------------------------------------------------------------------ per-frame sync
const _qz = new THREE.Quaternion(), _Z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3(), _w = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
export function syncCar(vis, car, dt, camPos) {
  vis.root.position.set(car.pos.x, car.pos.y, car.pos.z);
  vis.root.quaternion.set(car.q.x, car.q.y, car.q.z, car.q.w);
  for (const wo of vis.wheels) {
    const w = wo.w;
    wo.pivot.position.set(w.hp.x, w.hp.y + w.x, w.hp.z);
    wo.pivot.rotation.set(0, -w.steer, 0);
    wo.spin.rotation.x = (wo.spin.rotation.x + w.omega * dt) % (Math.PI * 2);
  }
  if (vis.shadow) placeShadow(vis, car);
  syncBrakeLight(vis, car, dt, camPos);
  if (camPos && updateLod(vis, camPos)) return;   // merged version: no steering wheel or arms to move
  if (vis.steer) {
    const maxW = car.def.steering.wheelRange * Math.PI / 180;
    vis.steer.node.quaternion.copy(vis.steer.base).multiply(_qz.setFromAxisAngle(_Z, car.ctrl.steer * maxW));
    const src = vis.model.children[0]; src.updateMatrixWorld(true);
    for (const a of vis.arms) {
      _w.copy(modelPoint(src, a.wrist));
      _d.subVectors(_w, a.S); const dist = Math.min(_d.length(), a.L1 + a.L2 - 1e-3); _d.normalize();
      const along = (a.L1 * a.L1 - a.L2 * a.L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, a.L1 * a.L1 - along * along));
      _p.subVectors(a.E0, a.S); _p.addScaledVector(_d, -_p.dot(_d)).normalize();       // elbow bends the way it does at rest
      _e.copy(a.S).addScaledVector(_d, along).addScaledVector(_p, h);
      _w.copy(a.S).addScaledVector(_d, dist);
      limb(a.upper, a.S, _e); limb(a.fore, _e, _w);
    }
  }
}
// Lay the contact shadow on the road under the wheels (world space), expressed in the car root's frame.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _fx = new THREE.Vector3(), _fz = new THREE.Vector3(), _c = new THREE.Vector3(), _wm = new THREE.Matrix4(), _rinv = new THREE.Matrix4(), _fw = new THREE.Vector3();
function placeShadow(vis, car) {
  const W = car.wheels; let FL, FR, RL, RR, grounded = 0, mid = 0;
  for (const w of W) { if (w.front) { if (w.side > 0) FR = w; else FL = w; } else { if (w.side > 0) RR = w; else RL = w; } if (w.Fz > 60) grounded++; mid += w.hp.x / 4; }
  _a.copy(FL.contact).add(FR.contact).sub(RL.contact).sub(RR.contact);           // forward along the ground
  _b.copy(FR.contact).add(RR.contact).sub(FL.contact).sub(RL.contact);           // rightward along the ground
  _n.crossVectors(_b, _a).normalize(); if (!(_n.y > 0.2)) _n.set(0, 1, 0);
  _fw.set(1, 0, 0).applyQuaternion(vis.root.quaternion);                          // heading, flattened onto the ground
  _fx.copy(_fw).addScaledVector(_n, -_fw.dot(_n)).normalize(); _fz.crossVectors(_fx, _n);
  _c.set(0, 0, 0); for (const w of W) _c.add(w.contact); _c.multiplyScalar(0.25);
  _c.addScaledVector(_fx, -mid).addScaledVector(_n, 0.01);                       // under the CG, just above the road
  // fade and spread as the car leaves the road
  const h = Math.max(0, car.pos.y - _c.y - 0.32);
  const k = Math.max(0, 1 - h / 1.2) * (0.35 + 0.65 * grounded / 4);
  vis.shadow.visible = k > 0.02; vis.shadow.material.opacity = k;
  _wm.makeBasis(_fx, _n, _fz).setPosition(_c);
  vis.root.updateMatrix(); _rinv.copy(vis.root.matrix).invert();
  vis.shadow.matrix.multiplyMatrices(_rinv, _wm);
}
const _dir = new THREE.Vector3();
function limb(mesh, a, b) {
  _dir.subVectors(b, a); const L = _dir.length();
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_Y, _dir.normalize());
  mesh.scale.set(1, L, 1);
}
