// Rival cars at a distance: past ~18 m a rival is drawn as a few merged meshes instead of its 30-55 detailed parts:
// the body as one simplified mesh, and each wheel as two (the part that spins and the upright/brake that only steers),
// so the wheels still turn and steer. Every part keeps its own colour as a vertex colour. At normal field of view a
// car 30 m away is a few dozen pixels tall; side by side through a telephoto lens the two versions are hard to tell
// apart. A car costs 9 draw calls instead of 31-55, and its body a sixth of the triangles.
// The merged shapes are made once per car model and shared; each car only adds its own colours.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js';

export const LOD_FAR = 18, LOD_NEAR = 14;   // switch out past LOD_FAR, back in under LOD_NEAR (no flicker at the line)
export const lodReady = MeshoptSimplifier.ready;

const shapes = new Map();   // key -> { geo (position, normal, index), part (part index per vertex), parts }
let farMat = null;
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _c = new THREE.Color(), _w = new THREE.Color(1, 1, 1);   // _w: clearcoat glare tint

// the solid, visible meshes under `node`, in a fixed order (decals and glass are too small to matter)
function meshesUnder(node, skip) {
  const out = [];
  node.traverse((o) => {
    if (!o.isMesh || skip.has(o) || !o.geometry.attributes.position) return;
    const m = o.material; if (Array.isArray(m) || m.transparent || !m.color) return;
    for (let q = o; q && q !== node; q = q.parent) if (!q.visible) return;
    out.push(o);
  });
  return out;
}

// merge `list` into one indexed geometry in `anchor`'s space; optionally simplified to `keep` of its triangles
function shapeFor(key, list, anchor, keep) {
  const have = shapes.get(key); if (have && have.parts === list.length) return have;
  anchor.updateMatrixWorld(true); _inv.copy(anchor.matrixWorld).invert();
  const pos = [], nor = [], idx = [], part = [], vc = [];
  let base = 0;
  list.forEach((o, k) => {
    const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, VC = o.material.vertexColors ? g.attributes.color : null;
    _m.multiplyMatrices(_inv, o.matrixWorld);
    const nm = new THREE.Matrix3().getNormalMatrix(_m), v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(_m); pos.push(v.x, v.y, v.z);
      if (N) { v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); } else nor.push(0, 1, 0);
      part.push(k);
      if (VC) vc.push(VC.getX(i), VC.getY(i), VC.getZ(i)); else vc.push(1, 1, 1);   // parts already coloured per vertex keep it
    }
    const flip = _m.determinant() < 0;   // a mirrored part must keep its faces outward
    if (g.index) for (let i = 0; i < g.index.count; i += 3) { const a = g.index.getX(i), b = g.index.getX(i + 1), c = g.index.getX(i + 2); idx.push(base + a, base + (flip ? c : b), base + (flip ? b : c)); }
    else for (let i = 0; i < P.count; i += 3) idx.push(base + i, base + (flip ? i + 2 : i + 1), base + (flip ? i + 1 : i + 2));
    base += P.count;
  });
  const P32 = new Float32Array(pos);
  let I = new Uint32Array(idx);
  if (keep < 1 && MeshoptSimplifier.supported && I.length > 300) {
    // part borders are locked so each colour stays on its part; ~5 mm of error can't be seen at 15 m
    const [s] = MeshoptSimplifier.simplify(I, P32, 3, Math.floor(I.length * keep / 3) * 3, 0.005, ['LockBorder']);
    if (s.length >= 3) I = s;
  }
  // keep only the vertices still in use
  const remap = new Int32Array(base).fill(-1); let n = 0;
  for (const i of I) if (remap[i] < 0) remap[i] = n++;
  const p2 = new Float32Array(n * 3), n2 = new Float32Array(n * 3), v2 = new Float32Array(n * 3), part2 = new Uint16Array(n), I2 = new Uint32Array(I.length);
  for (let i = 0; i < base; i++) { const j = remap[i]; if (j < 0) continue; for (let a = 0; a < 3; a++) { p2[j * 3 + a] = P32[i * 3 + a]; n2[j * 3 + a] = nor[i * 3 + a]; v2[j * 3 + a] = vc[i * 3 + a]; } part2[j] = part[i]; }
  for (let i = 0; i < I.length; i++) I2[i] = remap[I[i]];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p2, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(n2, 3)); geo.setIndex(new THREE.BufferAttribute(I2, 1));
  geo.computeBoundingSphere();
  const shape = { geo, part: part2, vcol: v2, parts: list.length, tris: I2.length / 3 };
  shapes.set(key, shape);
  return shape;
}

// the average colour of a texture (linear), so a textured part (tyre, sidewall lettering) keeps its overall tone
const mapCols = new WeakMap();
function mapColour(map) {
  if (mapCols.has(map)) return mapCols.get(map);
  let col = new THREE.Color(0.5, 0.5, 0.5);
  try {
    const img = map.image, cv = document.createElement('canvas'); cv.width = cv.height = 8;
    const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (n) col = new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, map.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace);
  } catch (e) { /* unreadable image: mid grey */ }
  mapCols.set(map, col);
  return col;
}

// one merged mesh for `list`, coloured from this car's own materials, placed under `anchor`
function mergedMesh(key, list, anchor, keep, env) {
  const shape = shapeFor(key, list, anchor, keep);
  // metal mostly shows its surroundings' reflection, darker than its base colour under the merged (non-metal) material
  const cols = list.map((o) => { const m = o.material; _c.copy(m.color); if (m.map) _c.multiply(mapColour(m.map)); if (m.metalness > 0.5) _c.multiplyScalar(1 - 0.6 * m.metalness); if (m.clearcoat > 0) _c.lerp(_w, 0.1 * m.clearcoat); return [_c.r, _c.g, _c.b]; });
  const col = new Float32Array(shape.part.length * 3);
  for (let i = 0; i < shape.part.length; i++) { const c = cols[shape.part[i]], v = shape.vcol; for (let a = 0; a < 3; a++) col[i * 3 + a] = c[a] * v[i * 3 + a]; }
  const geo = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) geo.setAttribute(k, shape.geo.attributes[k]);
  geo.setIndex(shape.geo.index); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.boundingSphere = shape.geo.boundingSphere;
  if (!farMat) farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15, envMap: env, envMapIntensity: 0.5 });
  const m = new THREE.Mesh(geo, farMat); m.castShadow = true; m.visible = false;
  anchor.add(m);
  return m;
}

/** Gives a rival's visual its merged version (hidden until the car is far from the camera). */
export function addFarModel(vis, key, env) {
  const skip = new Set([vis.shadow]), far = [], near = [];
  // wheels: the spinning part under `spin`, the steering-only part under the wheel's orientation node
  vis.wheels.forEach((wo, i) => {
    const ori = wo.spin.parent;
    const spinList = meshesUnder(wo.spin, skip); spinList.forEach((o) => skip.add(o));
    const fixedList = meshesUnder(ori, skip); fixedList.forEach((o) => skip.add(o));
    if (spinList.length) { far.push(mergedMesh(`${key}.w${i}s`, spinList, wo.spin, 0.5, env)); near.push(...spinList); }
    if (fixedList.length) { far.push(mergedMesh(`${key}.w${i}f`, fixedList, ori, 0.5, env)); near.push(...fixedList); }
  });
  // everything else on the car: one mesh, simplified to ~1/6
  const body = meshesUnder(vis.root, skip);
  far.push(mergedMesh(`${key}.body`, body, vis.root, 0.15, env));
  vis.far = far; vis.isFar = false;
  vis.near = [vis.model, ...near];   // the body's detailed parts all sit under vis.model
}

/** Shows the detailed or merged version of a rival by its distance from the camera. Returns true while merged. */
export function updateLod(vis, cam) {
  if (!vis.far) return false;
  const p = vis.root.position, d2 = (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2;
  const far = vis.isFar ? d2 > LOD_NEAR * LOD_NEAR : d2 > LOD_FAR * LOD_FAR;
  if (far !== vis.isFar) { vis.isFar = far; for (const o of vis.far) o.visible = far; for (const o of vis.near) o.visible = !far; }
  return far;
}
