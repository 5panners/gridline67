// Trees from Dirt Buggy 2: each is three upright planes crossed at 60 degrees (12 triangles), carrying pictures of a
// real 3D tree (oak, beech or park tree) taken from the same three directions (src/assets/trees.webp,
// baked by Dirt Buggy 2's tools/trees). The forest is merged into one mesh per square of ground, so each square is one
// draw call and squares off screen (or outside the sun's shadow box) are skipped.
//
//   scene.add(makeForest([{ kind: 'oak', x, y, z, scale: 1, turn: 0.4, variant: 2 }, ...], { chunk: 250 }));
import * as THREE from 'three';
import { TREE_ATLAS as A } from './treeAtlas.js';
import { noiseTex } from './look.js';
import atlasUrl from '../assets/trees.webp';

export const TREE_KINDS = [...new Set(A.trees.map((t) => t.kind))];

// The pictures are re-laid on load with a clear gutter round each one, so the smaller mipmaps of a far tree don't pick
// up the trunk of the picture beside it (dark flecks in the sky over the treeline).
const PAD = 32, CELL = A.tile + PAD * 2, AW = A.cols * CELL, AH = A.rows * CELL;

// The baked pictures are cut out almost on/off, which gives the crowns a hard outline. On load the alpha is feathered:
// a small blur of the premultiplied picture spreads the leaf colour a few pixels outward and softens the edge, while
// fully solid pixels keep their own colour and detail. With multisampling (medium and high quality) the soft edge is
// drawn with alpha-to-coverage and no alpha test (an alpha test would make three.js re-sharpen the edge to one pixel),
// so it fades out without needing sorted transparency; without multisampling, a plain cut-out.
const FEATHER = 2;   // box-blur radius in pixels, applied twice (about a 3 px soft edge; 1 px is ~12 cm of a 30 m oak)
function blur(src, dst, w, h, r, ch) {
  // separable box blur of `ch` interleaved float channels; both passes walk memory in order (several times faster than by columns)
  const W = w * ch, tmp = new Float32Array(src.length), n = 1 / (2 * r + 1), acc = new Float64Array(W);
  for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) {
    let a = 0; const row = y * W + c, last = (w - 1) * ch;
    for (let x = -r; x <= r; x++) a += src[row + Math.min(w - 1, Math.max(0, x)) * ch];
    for (let x = 0; x <= last; x += ch) { tmp[row + x] = a * n; a += src[row + Math.min(last, x + (r + 1) * ch)] - src[row + Math.max(0, x - r * ch)]; }
  }
  for (let y = -r; y <= r; y++) { const o = Math.min(h - 1, Math.max(0, y)) * W; for (let x = 0; x < W; x++) acc[x] += tmp[o + x]; }
  for (let y = 0; y < h; y++) {
    const o = y * W, p = Math.min(h - 1, y + r + 1) * W, q = Math.max(0, y - r) * W;
    for (let x = 0; x < W; x++) { dst[o + x] = acc[x] * n; acc[x] += tmp[p + x] - tmp[q + x]; }
  }
}
function feather(g, w, h) {
  const im = g.getImageData(0, 0, w, h), d = im.data, N = w * h, f = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { const a = d[i * 4 + 3] / 255; f[i * 4] = d[i * 4] * a; f[i * 4 + 1] = d[i * 4 + 1] * a; f[i * 4 + 2] = d[i * 4 + 2] * a; f[i * 4 + 3] = a; }
  blur(f, f, w, h, FEATHER, 4); blur(f, f, w, h, FEATHER, 4);
  for (let i = 0; i < N; i++) {
    const a = f[i * 4 + 3], a0 = d[i * 4 + 3];
    if (a0 < 250 && a > 0.004) { d[i * 4] = f[i * 4] / a; d[i * 4 + 1] = f[i * 4 + 1] / a; d[i * 4 + 2] = f[i * 4 + 2] / a; }
    // soft edge: the blurred alpha, eased so the crown's body stays solid and the fringe fades to nothing
    const e = Math.min(1, Math.max(0, (a - 0.08) / 0.6)); d[i * 4 + 3] = Math.max(a0 >= 250 && a > 0.75 ? 255 : 0, Math.round(e * e * (3 - 2 * e) * 255));
  }
  g.putImageData(im, 0, 0);
}

const mats = new Map();
/** [leaves, shadow depth]: one texture for all the trees; `soft` = multisampled target (alpha-to-coverage edges) */
function treeMaterials(soft) {
  if (mats.has(soft)) return mats.get(soft);
  const canvas = document.createElement('canvas'); canvas.width = AW; canvas.height = AH;
  const map = new THREE.CanvasTexture(canvas);
  // shadows use a quarter-size silhouette with the plainest filtering: the shadow map could not show more, and a wood
  // is drawn many layers deep from the sun
  const small = document.createElement('canvas'); small.width = AW / 4; small.height = AH / 4;
  const smap = new THREE.CanvasTexture(small); smap.generateMipmaps = false; smap.minFilter = smap.magFilter = THREE.NearestFilter;
  new THREE.ImageLoader().load(atlasUrl, (img) => {
    const g = canvas.getContext('2d', { willReadFrequently: true }), T = A.tile;
    for (let r = 0; r < A.rows; r++) for (let c = 0; c < A.cols; c++) g.drawImage(img, c * T, r * T, T, T, c * CELL + PAD, r * CELL + PAD, T, T);
    feather(g, AW, AH);
    map.needsUpdate = true;
    const sg = small.getContext('2d'); sg.drawImage(canvas, 0, 0, small.width, small.height); smap.needsUpdate = true;
  });
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const m = [
    soft ? new THREE.MeshLambertMaterial({ map, alphaToCoverage: true })   // one-sided: double-sided would flip the normal and darken the back
      : new THREE.MeshLambertMaterial({ map, alphaTest: 0.45 }),
    new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: smap, alphaTest: 0.45 }),
  ];
  // leaves: the baked pictures are smooth close to, so sprays of leaves are drawn over them and the outline is broken up
  m[0].vertexColors = true; m[0].customProgramCacheKey = () => 'tree' + soft;
  m[0].onBeforeCompile = (s) => {
    s.uniforms.uNoise = { value: noiseTex() }; s.uniforms.uRep = { value: new THREE.Vector2(AW / A.tile * 3.1, AH / A.tile * 3.1) };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform vec2 uRep;').replace('#include <map_fragment>', `
      vec4 tc = texture2D(map, vMapUv); vec2 n1 = texture2D(uNoise, vMapUv * uRep).rg, n2 = texture2D(uNoise, vMapUv.yx * uRep.yx * 2.7).rg;
      float lf = n1.r * 0.3 + n2.g * 0.4 + texture2D(uNoise, vMapUv * uRep * 6.3).r * 0.3; tc.rgb = (tc.rgb + vec3(0.010, 0.013, 0.004) * tc.a) * (0.45 + 2.1 * smoothstep(0.2, 0.85, lf)); tc.rgb = mix(vec3(dot(tc.rgb, vec3(0.3, 0.6, 0.1))), tc.rgb, 0.8);
      tc.a = clamp(tc.a + (n2.r * 0.6 + n1.g * 0.4 - 0.62) * 1.5 * (1.0 - tc.a * tc.a * 0.9), 0.0, 1.0) * step(0.02, tc.a);
      diffuseColor *= tc;`);
  };
  // three.js copies the visible material's alpha test (none, with soft edges) on to the shadow material before drawing
  // it, which would make each tree cast its whole rectangle: hold the value
  Object.defineProperty(m[1], 'alphaTest', { get: () => 0.45, set() {}, enumerable: true, configurable: true });
  Object.defineProperty(m[1], 'map', { get: () => smap, set() {}, enumerable: true, configurable: true });
  mats.set(soft, m);
  return m;
}

// how much of each picture's width the tree fills: the empty sides are not drawn
const FILL = {oak: 0.99, beech: 0.96, parkS: 0.92, parkM: 0.86, parkL: 0.87, spruce: 0.57, spruceTall: 0.42, spruceS: 0.74};
const geoms = new Map();
/** the three crossed planes of one baked tree, at its real size (metres, base at the origin) */
function treeGeometry(tree) {
  if (geoms.has(tree)) return geoms.get(tree);
  const s = tree.size, fill = FILL[tree.kind] ?? 1, h = s / 2 * fill, pos = [], uv = [], cw = A.tile / AW, ch = A.tile / AH;
  tree.tiles.forEach(([c, r], k) => {
    const a = (k * Math.PI) / tree.tiles.length, dx = Math.cos(a) * h, dz = -Math.sin(a) * h;   // plane k faces the way picture k was taken
    const y0 = -A.below, y1 = s - A.below, u0 = (c * CELL + PAD) / AW + cw * (1 - fill) / 2, u1 = u0 + cw * fill, v1 = 1 - (r * CELL + PAD) / AH, v0 = v1 - ch;
    const P = [[-dx, y0, -dz, u0, v0], [dx, y0, dz, u1, v0], [dx, y1, dz, u1, v1], [-dx, y1, -dz, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) { pos.push(P[i][0], P[i][1], P[i][2]); uv.push(P[i][3], P[i][4]); }   // both faces
  });
  geoms.set(tree, { pos, uv });
  return geoms.get(tree);
}

const pick = (t) => { const of = A.trees.filter((b) => b.kind === t.kind); return of[((t.variant ?? 0) % of.length + of.length) % of.length]; };

/**
 * A forest: [{ kind: 'oak' | 'beech' | 'parkS' | 'parkM' | 'parkL', x, y, z, scale = 1,
 * turn = 0 (radians), variant = any }], merged per `chunk` metre square. Trees cast the cut-out shape of the crown.
 */
export function makeForest(list, { chunk = 250, shadows = true, soft = false } = {}) {
  const [mat, depth] = treeMaterials(soft), group = new THREE.Group(), cells = new Map();
  for (const t of list) { const key = `${Math.floor(t.x / chunk)},${Math.floor(t.z / chunk)}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(t); }
  for (const ts of cells.values()) {
    const n = ts.reduce((a, t) => a + treeGeometry(pick(t)).pos.length / 3, 0);
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), nor = new Float32Array(n * 3), col = new Uint8Array(n * 3);
    let o = 0;
    for (const t of ts) {
      const g = treeGeometry(pick(t)), P = g.pos, U = g.uv, k = t.scale ?? 1, top = pick(t).size * 0.8, h1 = Math.abs(Math.sin(t.x * 12.9 + t.z * 78.2) * 43758.5) % 1, h2 = (h1 * 57.3) % 1, c = Math.cos(t.turn ?? 0), sn = Math.sin(t.turn ?? 0);
      for (let i = 0; i < P.length / 3; i++, o++) {
        const x = P[i * 3] * k, y = P[i * 3 + 1] * k, z = P[i * 3 + 2] * k;   // turned about the vertical: x' = x cos + z sin, z' = -x sin + z cos
        pos[o * 3] = t.x + x * c + z * sn; pos[o * 3 + 1] = t.y + y; pos[o * 3 + 2] = t.z - x * sn + z * c;
        uv[o * 2] = U[i * 2]; uv[o * 2 + 1] = U[i * 2 + 1]; nor[o * 3 + 1] = 1;
        const lit = 150 + 50 * Math.min(1, Math.max(0, P[i * 3 + 1] / top)) + 22 * (h2 - 0.5);   // darker towards the foot; every tree its own green
        col[o * 3] = lit * (0.94 + 0.24 * h1); col[o * 3 + 1] = lit; col[o * 3 + 2] = lit * (0.92 + 0.16 * h2);
         // lit as from above: no plane goes dark (the pictures are already shaded)
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.customDepthMaterial = depth; mesh.castShadow = shadows; mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  group.userData.triangles = list.length * 12;
  return group;
}
