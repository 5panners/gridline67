// Trees & hedgerows, parked cars, caravans & tents, hay bales, telegraph poles with wires, waving flags.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { straw, flag, canvas, tex, rand } from './textures.js';
import { insideLoop } from './structures.js';

const _o = new THREE.Object3D();

function freeAt(track, occupied, x, z, minT) {
  const l = track.locate(x, z, -1, {});
  if (Math.abs(l.t) < minT) return false;
  for (const [ox, oz, r] of occupied) if ((x - ox) ** 2 + (z - oz) ** 2 < r * r) return false;
  return true;
}

export function buildProps(scene, track, st, Q) {
  const L = track.length, B = track.boundary, occ = st.occupied;
  const out = {};
  // ------------------------------------------------------------ trees
  const leaf = (r, y, sx = 1, sy = 1) => { const g = new THREE.IcosahedronGeometry(r, 1); g.scale(sx, sy, sx); g.translate((rand() - 0.5) * r * 0.6, y, (rand() - 0.5) * r * 0.6); return g; };
  const oak = mergeGeometries([leaf(3.2, 6.5), leaf(2.6, 8.4), leaf(2.4, 5.6, 1.2, 0.8), leaf(2.0, 7.2)].map(g => g.toNonIndexed()));
  const poplar = mergeGeometries([leaf(1.8, 7, 1, 3.2), leaf(1.4, 11, 1, 2.0)].map(g => g.toNonIndexed()));
  const trunk = new THREE.CylinderGeometry(0.22, 0.38, 6, 6); trunk.translate(0, 3, 0);
  const pts = [];
  const tryTree = (x, z, kind) => { if (freeAt(track, occ, x, z, B + 16)) pts.push([x, z, kind]); };
  // woodland belts around the estate, hedgerows, copses
  for (let i = 0; i < Q.trees; i++) {
    const r = rand();
    if (r < 0.55) { // copse clusters outside the circuit
      const s = rand() * L, side = rand() < 0.5 ? -1 : 1; const p = track.pointAt(s, side * (B + 30 + rand() * 260), {});
      const n = 4 + Math.floor(rand() * 9);
      for (let k = 0; k < n; k++) tryTree(p.x + (rand() - 0.5) * 40, p.z + (rand() - 0.5) * 40, rand() < 0.8 ? 0 : 1);
      i += n;
    } else if (r < 0.8) { // far woodland ring
      const a = rand() * Math.PI * 2, d = 1150 + rand() * 450;
      tryTree(Math.cos(a) * d, Math.sin(a) * d, 0);
    } else { // hedgerow line
      const s = rand() * L, side = rand() < 0.5 ? -1 : 1, t0 = side * (B + 24 + rand() * 30);
      for (let k = 0; k < 14; k++) { const p = track.pointAt(s + k * 7, t0, {}); tryTree(p.x, p.z, rand() < 0.15 ? 1 : 0); }
      i += 14;
    }
  }
  const mkInst = (geo, mat, list, colFn, sc = 1) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, z, , s2 = 1], i) => {
      _o.position.set(x, track.terrain(x, z) - 0.2, z); _o.rotation.set(0, rand() * 6.28, 0); const s = (0.8 + rand() * 0.5) * sc * s2; _o.scale.set(s, s * (0.9 + rand() * 0.25), s); _o.updateMatrix();
      m.setMatrixAt(i, _o.matrix); if (colFn) m.setColorAt(i, colFn());
    });
    m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  };
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const greens = () => new THREE.Color().setHSL(0.22 + rand() * 0.08, 0.35 + rand() * 0.2, 0.2 + rand() * 0.1);
  mkInst(oak, leafMat, pts.filter(p => p[2] === 0), greens);
  mkInst(poplar, leafMat, pts.filter(p => p[2] === 1), greens);
  mkInst(trunk, new THREE.MeshLambertMaterial({ color: 0x4a3b2a }), pts);

  // ------------------------------------------------------------ parked cars & caravans in enclosures
  const carBody = mergeGeometries([
    (() => { const g = new THREE.BoxGeometry(4.1, 0.75, 1.6); g.translate(0, 0.62, 0); return g; })(),
    (() => { const g = new THREE.BoxGeometry(2.1, 0.6, 1.45); g.translate(-0.2, 1.28, 0); return g; })(),
  ].map(g => g.toNonIndexed()));
  // tyres as one slab per axle: from spectator distance they read as wheels at a fraction of the cost
  const wheels = mergeGeometries([-1.35, 1.35].map(x => { const g = new THREE.BoxGeometry(0.62, 0.6, 1.66); g.translate(x, 0.3, 0); return g.toNonIndexed(); }));
  const glass = (() => { const g = new THREE.BoxGeometry(2.15, 0.42, 1.48); g.translate(-0.2, 1.3, 0); return g; })();
  const cars = [];
  const lot = (cx, cz, ang, rows, cols) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (rand() < 0.15) continue;
      const lx = c * 2.6, lz = r * 7;
      const x = cx + Math.cos(ang) * lx - Math.sin(ang) * lz, z = cz + Math.sin(ang) * lx + Math.cos(ang) * lz;
      if (!freeAt(track, occ, x, z, B + 14)) continue;
      cars.push([x, z, ang + Math.PI / 2 + (rand() - 0.5) * 0.1]);
    }
  };
  for (let i = 0; i < Q.carLots; i++) {
    const s = rand() * L, side = rand() < 0.6 ? 1 : -1;
    const p = track.pointAt(s, side * (B + 22 + rand() * 50), {});
    const f = track.frameAt(s, {});
    lot(p.x, p.z, f.h + (rand() < 0.5 ? 0 : Math.PI / 2), 2 + Math.floor(rand() * 4), 8 + Math.floor(rand() * 14));
  }
  const paints = [0xe8e0c8, 0x8a1c1c, 0x1f3b6b, 0x2d4f34, 0x111111, 0xd9d4c4, 0x6b7f8c, 0xb8862b, 0x7a2f3a, 0x9cb0a8, 0xf2efe6, 0x3c5a7a];
  const placeCars = (geo, mat, colFn, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, cars.length);
    cars.forEach(([x, z, a], i) => { _o.position.set(x, track.terrain(x, z), z); _o.rotation.set(0, a, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); if (colFn) m.setColorAt(i, colFn()); });
    m.castShadow = shadow; m.receiveShadow = shadow; scene.add(m);
  };
  if (cars.length) {
    placeCars(carBody, new THREE.MeshLambertMaterial({ color: 0xffffff }), () => new THREE.Color(paints[Math.floor(rand() * paints.length)]));
    placeCars(wheels, new THREE.MeshLambertMaterial({ color: 0x151515 }), null, false);
    placeCars(glass, new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.15, metalness: 0.6 }), null, false);
  }
  // caravans & ridge tents
  const van = (() => { const g = new THREE.BoxGeometry(4.5, 2.1, 2.1, 2, 2, 2); g.translate(0, 1.35, 0); return g; })();
  const tent = (() => { const g = new THREE.CylinderGeometry(0.01, 1.6, 2.4, 3, 1); g.rotateZ(Math.PI / 2); g.rotateX(Math.PI / 6); g.scale(1, 0.9, 1); g.translate(0, 0.8, 0); return g; })();
  const vanPts = [];
  for (let i = 0; i < Q.carLots * 3; i++) {
    const s = rand() * L, p = track.pointAt(s, (rand() < 0.5 ? -1 : 1) * (B + 40 + rand() * 120), {});
    if (freeAt(track, occ, p.x, p.z, B + 30)) vanPts.push([p.x, p.z, rand() < 0.5 ? 0 : 1]);
  }
  const vm = (geo, list, colFn) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, list.length)); list.forEach(([x, z], i) => { _o.position.set(x, track.terrain(x, z), z); _o.rotation.set(0, rand() * 6.28, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); m.setColorAt(i, colFn()); }); m.count = list.length; m.castShadow = true; scene.add(m); };
  vm(van, vanPts.filter(v => v[2] === 0), () => new THREE.Color([0xe9e3cf, 0xdad0b0, 0xc6d4c8, 0xeeeeee][Math.floor(rand() * 4)]));
  vm(tent, vanPts.filter(v => v[2] === 1), () => new THREE.Color([0xd18a2f, 0x3f6e46, 0x2f4f86, 0xb53a2a, 0xc2b18a][Math.floor(rand() * 5)]));

  // ------------------------------------------------------------ hay bales
  const bale = new THREE.BoxGeometry(1.0, 0.45, 0.5); bale.translate(0, 0.225, 0);
  const bales = [];
  const baleRow = (s0, s1, t, layers = 2) => {
    for (let s = s0; s < s1; s += 1.02) for (let l = 0; l < layers; l++) {
      const p = track.pointAt(s + (l % 2) * 0.5, t, {}); const f = track.frameAt(s, {});
      bales.push([p.x, p.y + l * 0.45, p.z, -f.h + (rand() - 0.5) * 0.08]);
    }
  };
  for (const b of track.barriers) if (!b.fence) baleRow(b.s0, b.s1, b.t, b.layers); // same list the physics collides with
  {
    const m = new THREE.InstancedMesh(bale, new THREE.MeshLambertMaterial({ map: straw() }), bales.length);
    bales.forEach(([x, y, z, a], i) => { _o.position.set(x, y, z); _o.rotation.set(0, a, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); });
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }

  // ------------------------------------------------------------ telegraph poles + sagging wires
  const poles = [];
  for (let s = 0; s < L; s += 42) { const p = track.pointAt(s, -(B + 34), {}); if (freeAt(track, occ, p.x, p.z, B + 20)) poles.push([p.x, track.terrain(p.x, p.z), p.z, s]); else poles.push(null); }
  const poleGeo = mergeGeometries([(() => { const g = new THREE.CylinderGeometry(0.11, 0.15, 8.5, 6); g.translate(0, 4.25, 0); return g.toNonIndexed(); })(), (() => { const g = new THREE.BoxGeometry(0.12, 0.12, 1.8); g.translate(0, 7.9, 0); return g.toNonIndexed(); })()]);
  const pl = poles.filter(Boolean);
  const pm = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x3d3226 }), pl.length);
  pl.forEach(([x, y, z, s], i) => { const f = track.frameAt(s, {}); _o.position.set(x, y, z); _o.rotation.set(0, -f.h, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); pm.setMatrixAt(i, _o.matrix); });
  pm.castShadow = true; scene.add(pm);
  const wire = [];
  for (let i = 0; i < poles.length; i++) {
    const a = poles[i], b = poles[(i + 1) % poles.length]; if (!a || !b) continue;
    const fa = track.frameAt(a[3], {}), fb = track.frameAt(b[3], {});
    for (const o of [-0.8, 0.8]) {
      const ax = a[0] + Math.sin(-fa.h) * 0 + -Math.sin(fa.h) * o, az = a[2] + Math.cos(fa.h) * o;
      const bx = b[0] + -Math.sin(fb.h) * o, bz = b[2] + Math.cos(fb.h) * o;
      for (let k = 0; k < 8; k++) {
        const u0 = k / 8, u1 = (k + 1) / 8, sag = (u) => -0.7 * 4 * u * (1 - u);
        wire.push(ax + (bx - ax) * u0, a[1] + 7.95 + (b[1] - a[1]) * u0 + sag(u0), az + (bz - az) * u0, ax + (bx - ax) * u1, a[1] + 7.95 + (b[1] - a[1]) * u1 + sag(u1), az + (bz - az) * u1);
      }
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.6 })));

  // ------------------------------------------------------------ flags on poles (vertex-animated)
  const kinds = ['uk', 'fr', 'it', 'de', 'be', 'nl', 'ch', 'sc'];
  const fc = canvas(1024, 256), fx = fc.getContext('2d');
  kinds.forEach((k, i) => fx.drawImage(flag(k).image, (i % 4) * 256, Math.floor(i / 4) * 128));
  const fatlas = tex(fc);
  const spots = st.flagSpots.slice();
  for (let s = -150; s < 80; s += 25) spots.push([s, track.pitSide * 27, 3.6 + 4, kinds[Math.floor(rand() * kinds.length)]]);
  const fl = new THREE.PlaneGeometry(2.4, 1.2, 12, 4); fl.translate(1.2, 0, 0);
  const fgeo = new THREE.InstancedBufferGeometry(); fgeo.index = fl.index; fgeo.setAttribute('position', fl.attributes.position); fgeo.setAttribute('uv', fl.attributes.uv);
  const off = [], kd = []; const poleG = [];
  for (const [s, t, h, k] of spots) {
    const p = track.pointAt(s, t, {});
    const base = track.heightAtST(s, t, p.x, p.z);
    off.push(p.x, base + h, p.z); kd.push(kinds.indexOf(k), rand() * 6.28);
    const g = new THREE.CylinderGeometry(0.05, 0.07, h + 0.6, 5); g.translate(p.x, base + (h + 0.6) / 2 - 0.6, p.z); poleG.push(g);
  }
  fgeo.setAttribute('offset', new THREE.InstancedBufferAttribute(new Float32Array(off), 3));
  fgeo.setAttribute('kind', new THREE.InstancedBufferAttribute(new Float32Array(kd), 2));
  fgeo.instanceCount = spots.length; fgeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const w = track.def.weather;
  const funi = { atlas: { value: fatlas }, time: { value: 0 }, wind: { value: new THREE.Vector2(Math.cos(w.windDir), Math.sin(w.windDir)) } };
  const fmat = new THREE.ShaderMaterial({
    uniforms: funi, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 offset; attribute vec2 kind; uniform float time; uniform vec2 wind; varying vec2 vUv; varying float vSh;
      void main(){ float u = position.x / 2.4; float ph = time*5.0 + kind.y - u*5.0;
        float flap = sin(ph) * 0.35 * u + sin(ph*2.3+1.0)*0.12*u;
        vec3 dir = normalize(vec3(wind.x, 0.0, wind.y)); vec3 side = vec3(-dir.z, 0.0, dir.x);
        vec3 p = offset + dir * position.x + side * flap + vec3(0.0, position.y - u*u*0.15, 0.0);
        vSh = 0.75 + 0.25*cos(ph);
        float k = kind.x; vUv = vec2((mod(k,4.0) + uv.x)/4.0, (1.0 - floor(k/4.0) - 1.0 + uv.y)/2.0 + 0.5*0.0);
        vUv.y = (floor(k/4.0) == 0.0 ? 0.5 : 0.0) + uv.y*0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`,
    fragmentShader: `uniform sampler2D atlas; varying vec2 vUv; varying float vSh; void main(){ vec4 c = texture2D(atlas, vUv); gl_FragColor = vec4(c.rgb*vSh, 1.0); }`,
  });
  const fm = new THREE.Mesh(fgeo, fmat); fm.frustumCulled = false; scene.add(fm);
  if (poleG.length) scene.add(new THREE.Mesh(mergeGeometries(poleG), new THREE.MeshLambertMaterial({ color: 0xdedbd2 })));
  out.update = (t) => { funi.time.value = t; };
  return out;
}
