// Real blades of grass on the verges near the camera. A fixed number of tufts is laid out along the lap by a repeating
// rule; as the camera moves on, the ones left behind are re-laid ahead, so a few are placed per frame and nothing more.
import * as THREE from 'three';
import { tuftTexture } from './look.js';

const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
export class Tufts {
  /** `perM` tufts per metre of road, seen up to `far` metres away */
  constructor(scene, track, { perM = 26, far = 62 } = {}) {
    this.track = track; this.perM = perM; this.far = far; this.rows = Math.ceil(far * 2); this.n = this.rows * perM; this.row = new Int32Array(this.rows).fill(-1e9); this.hint = -1; this.loc = {}; this.f = {};
    const pos = [], uv = [], nor = [];
    for (let k = 0; k < 2; k++) { const a = k * Math.PI / 2 + 0.4, dx = Math.cos(a) * 0.5, dz = Math.sin(a) * 0.5; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { pos.push(dx * (u * 2 - 1), v, dz * (u * 2 - 1)); uv.push(u, v); nor.push(0, 1, 0); } }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('at', this.at); g.instanceCount = this.n;   // x, y, z, size (0 = none); colour comes from the size's fraction
    const m = new THREE.MeshLambertMaterial({ map: tuftTexture(), alphaTest: 0.42, side: THREE.DoubleSide }); this.time = { value: 0 };
    m.onBeforeCompile = (s) => {
      s.uniforms.uT = this.time; s.uniforms.uFar = { value: far };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 at; uniform float uT, uFar; varying float vTint;')
        .replace('#include <begin_vertex>', `float hh = fract(at.x * 7.31 + at.z * 3.17), ca = cos(hh * 6.28), sa = sin(hh * 6.28), td = distance(at.xyz, cameraPosition);
          float grow = at.w * (1.0 - smoothstep(uFar * 0.55, uFar, td + hh * 8.0)); vTint = hh;
          vec3 transformed = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca) * vec3(grow * 1.5, grow, grow * 1.5);
          transformed.xz += position.y * grow * 0.22 * vec2(sin(uT * 2.1 + at.x * 0.35), cos(uT * 1.7 + at.z * 0.4)); transformed += at.xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTint;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(vec3(0.86, 0.95, 0.72), vec3(1.25, 1.15, 0.92), vTint * vTint);')
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');   // lit like the turf it stands on
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; scene.add(this.mesh);
  }
  lay(r, slot) {
    const T = this.track, A = this.at.array, L = T.length, half = T.half; let o = slot * this.perM * 4;
    for (let i = 0; i < this.perM; i++, o += 4) {
      const s = T.wrapS(r + hash(r, i)), side = i & 1 ? 1 : -1, pit = side === T.pitSide && T.inPits(s), u = hash(r + 0.5, i * 1.7), room = T.boundaryAt(s, side) - half - 0.4;
      const a = Math.min(0.35 + u * u * 11, room - hash(i, r) * 0.5), t = side * (half + a);   // thickest beside the road
      if (pit || a < 0.25 || room < 0.5) { A[o + 3] = 0; continue; }
      T.frameAt(s, this.f); const x = this.f.x + this.f.rx * t, z = this.f.z + this.f.rz * t, wild = Math.min(1, a / Math.max(3, room));
      A[o] = x; A[o + 1] = T.heightAtST(s, t, x, z) - 0.02; A[o + 2] = z; A[o + 3] = (0.07 + 0.09 * hash(i, r * 1.3)) * (0.8 + 1.5 * wild * wild);
    }
  }
  update(time, cam) {
    this.time.value = time; const T = this.track, l = T.locate(cam.x, cam.z, this.hint, this.loc);
    if (Math.abs(l.t) > 60) this.hint = -1; else this.hint = l.idx;
    const R = this.rows, r0 = Math.floor(l.s) - (R >> 1); let lo = -1;
    for (let k = 0; k < R; k++) { const r = r0 + k, slot = ((r % R) + R) % R; if (this.row[slot] === r) continue; this.row[slot] = r; this.lay(r, slot); lo = slot; this.at.addUpdateRange(slot * this.perM * 4, this.perM * 4); }
    if (lo >= 0) this.at.needsUpdate = true;
  }
}
