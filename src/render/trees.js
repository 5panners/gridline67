// Trees from Dirt Buggy 2: each is three upright planes crossed at 60 degrees (12 triangles), carrying pictures of a
// real 3D tree (oak, beech, park tree or silver birch) taken from the same three directions (src/assets/trees.webp,
// baked by Dirt Buggy 2's tools/trees). The forest is merged into one mesh per square of ground, so each square is one
// draw call and squares off screen (or outside the sun's shadow box) are skipped.
//
//   scene.add(makeForest([{ kind: 'oak', x, y, z, scale: 1, turn: 0.4, variant: 2 }, ...], { chunk: 250 }));
import * as THREE from 'three';
import { TREE_ATLAS as A } from './treeAtlas.js';
import atlasUrl from '../assets/trees.webp';

export const TREE_KINDS = [...new Set(A.trees.map((t) => t.kind))];

// The pictures are re-laid on load with a clear gutter round each one, so the smaller mipmaps of a far tree don't pick
// up the trunk of the picture beside it (dark flecks in the sky over the treeline).
const PAD = 32, CELL = A.tile + PAD * 2, AW = A.cols * CELL, AH = A.rows * CELL;

let mats = null;
/** [leaves, shadow depth]: one texture for all the trees */
function treeMaterials() {
  if (mats) return mats;
  const canvas = document.createElement('canvas'); canvas.width = AW; canvas.height = AH;
  const map = new THREE.CanvasTexture(canvas);
  new THREE.ImageLoader().load(atlasUrl, (img) => {
    const g = canvas.getContext('2d'), T = A.tile;
    for (let r = 0; r < A.rows; r++) for (let c = 0; c < A.cols; c++) g.drawImage(img, c * T, r * T, T, T, c * CELL + PAD, r * CELL + PAD, T, T);
    map.needsUpdate = true;
  });
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  mats = [
    new THREE.MeshLambertMaterial({ map, alphaTest: 0.45 }),   // one-sided: double-sided would flip the normal and darken the back
    new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45 }),
  ];
  return mats;
}

const geoms = new Map();
/** the three crossed planes of one baked tree, at its real size (metres, base at the origin) */
function treeGeometry(tree) {
  if (geoms.has(tree)) return geoms.get(tree);
  const s = tree.size, h = s / 2, pos = [], uv = [], cw = A.tile / AW, ch = A.tile / AH;
  tree.tiles.forEach(([c, r], k) => {
    const a = (k * Math.PI) / tree.tiles.length, dx = Math.cos(a) * h, dz = -Math.sin(a) * h;   // plane k faces the way picture k was taken
    const y0 = -A.below, y1 = s - A.below, u0 = (c * CELL + PAD) / AW, u1 = u0 + cw, v1 = 1 - (r * CELL + PAD) / AH, v0 = v1 - ch;
    const P = [[-dx, y0, -dz, u0, v0], [dx, y0, dz, u1, v0], [dx, y1, dz, u1, v1], [-dx, y1, -dz, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) { pos.push(P[i][0], P[i][1], P[i][2]); uv.push(P[i][3], P[i][4]); }   // both faces
  });
  geoms.set(tree, { pos, uv });
  return geoms.get(tree);
}

const pick = (t) => { const of = A.trees.filter((b) => b.kind === t.kind); return of[((t.variant ?? 0) % of.length + of.length) % of.length]; };

/**
 * A forest: [{ kind: 'oak' | 'beech' | 'parkS' | 'parkM' | 'parkL' | 'birchS' | 'birchM' | 'birchL', x, y, z, scale = 1,
 * turn = 0 (radians), variant = any }], merged per `chunk` metre square. Trees cast the cut-out shape of the crown.
 */
export function makeForest(list, { chunk = 250, shadows = true } = {}) {
  const [mat, depth] = treeMaterials(), group = new THREE.Group(), cells = new Map();
  for (const t of list) { const key = `${Math.floor(t.x / chunk)},${Math.floor(t.z / chunk)}`; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(t); }
  for (const ts of cells.values()) {
    const n = ts.reduce((a, t) => a + treeGeometry(pick(t)).pos.length / 3, 0);
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), nor = new Float32Array(n * 3);
    let o = 0;
    for (const t of ts) {
      const g = treeGeometry(pick(t)), P = g.pos, U = g.uv, k = t.scale ?? 1, c = Math.cos(t.turn ?? 0), sn = Math.sin(t.turn ?? 0);
      for (let i = 0; i < P.length / 3; i++, o++) {
        const x = P[i * 3] * k, y = P[i * 3 + 1] * k, z = P[i * 3 + 2] * k;   // turned about the vertical: x' = x cos + z sin, z' = -x sin + z cos
        pos[o * 3] = t.x + x * c + z * sn; pos[o * 3 + 1] = t.y + y; pos[o * 3 + 2] = t.z - x * sn + z * c;
        uv[o * 2] = U[i * 2]; uv[o * 2 + 1] = U[i * 2 + 1]; nor[o * 3 + 1] = 1;   // lit as from above: no plane goes dark (the pictures are already shaded)
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.customDepthMaterial = depth; mesh.castShadow = shadows; mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  group.userData.triangles = list.length * 12;
  return group;
}
