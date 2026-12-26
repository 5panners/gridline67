// Trees & hedgerows, parked cars, caravans & tents, hay bales, telegraph poles with wires, waving flags.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { straw, flag, canvas, tex, rand } from './textures.js';
import { insideLoop } from './structures.js';
import { makeForest } from './trees.js';
import { Bales, BALE_STEP } from './bales.js';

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
  // Dirt Buggy 2's baked trees: round kinds (0) are oak, beech and park trees; tall kinds (1) are larger park trees
  // (its silver birches are in autumn colours, wrong for a July Grand Prix, so they aren't used)
  const ROUND = [['oak', 0.5, 0.75], ['beech', 0.5, 0.75], ['parkL', 0.8, 1.15], ['parkM', 0.8, 1.2]], TALL = [['parkL', 1.0, 1.3], ['parkM', 1.1, 1.4]];
  const forest = pts.map(([x, z, k]) => {
    const [kind, lo, hi] = (k === 1 ? TALL : ROUND)[Math.floor(rand() * (k === 1 ? TALL : ROUND).length)];
    return { kind, x, z, y: track.terrain(x, z) - 0.1, scale: lo + rand() * (hi - lo), turn: rand() * 6.28, variant: Math.floor(rand() * 8) };
  });
  scene.add(makeForest(forest, { chunk: 250, soft: !!Q.antialias }));

  // ------------------------------------------------------------ parked cars & caravans in enclosures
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
  drawCars(scene, track, cars);
  const vanPts = [];
  for (let i = 0; i < Q.carLots * 3; i++) {
    const s = rand() * L, p = track.pointAt(s, (rand() < 0.5 ? -1 : 1) * (B + 40 + rand() * 120), {});
    if (freeAt(track, occ, p.x, p.z, B + 30)) vanPts.push([p.x, p.z, rand() < 0.5 ? 0 : 1]);
  }
  drawCamps(scene, track, vanPts);
  out.bales = layBales(scene, track);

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
  const spots = st.flagSpots.slice();
  for (let s = -150; s < 80; s += 25) spots.push([s, track.pitSide * 27, 3.6 + 4, KINDS[Math.floor(rand() * KINDS.length)]]);
  out.update = drawFlags(scene, track, spots);
  return out;
}

// parked cars: [[x, z, heading], ...]
export function drawCars(scene, track, cars) {
  const carBody = mergeGeometries([
    (() => { const g = new THREE.BoxGeometry(4.1, 0.75, 1.6); g.translate(0, 0.62, 0); return g; })(),
    (() => { const g = new THREE.BoxGeometry(2.1, 0.6, 1.45); g.translate(-0.2, 1.28, 0); return g; })(),
  ].map(g => g.toNonIndexed()));
  // tyres as one slab per axle: from spectator distance they read as wheels at a fraction of the cost
  const wheels = mergeGeometries([-1.35, 1.35].map(x => { const g = new THREE.BoxGeometry(0.62, 0.6, 1.66); g.translate(x, 0.3, 0); return g.toNonIndexed(); }));
  const glass = (() => { const g = new THREE.BoxGeometry(2.15, 0.42, 1.48); g.translate(-0.2, 1.3, 0); return g; })();
  const paints = [0xe8e0c8, 0x8a1c1c, 0x1f3b6b, 0x2d4f34, 0x111111, 0xd9d4c4, 0x6b7f8c, 0xb8862b, 0x7a2f3a, 0x9cb0a8, 0xf2efe6, 0x3c5a7a];
  if (!cars.length) return;
  // one shape per car: painted body, black tyres, dark glass
  const tint = (g, r, gg, b) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  scatter(scene, mergeGeometries([tint(carBody, 1, 1, 1), tint(wheels, 0.008, 0.008, 0.008), tint(glass, 0.035, 0.055, 0.07)]), new THREE.MeshLambertMaterial({ vertexColors: true }), cars,
    (o, [x, z, a]) => { o.position.set(x, track.terrain(x, z), z); o.rotation.set(0, a, 0); }, () => new THREE.Color(paints[Math.floor(rand() * paints.length)]));
}

// Many copies of one shape, in groups by 300 m square of ground so that those out of view are not drawn
export function scatter(scene, geo, mat, list, place, colFn, { shadow = true, cell = 300 } = {}) {
  const cells = new Map(); for (const it of list) { const k = `${Math.floor(it[0] / cell)},${Math.floor(it[1] / cell)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(it); }
  for (const l of cells.values()) {
    const m = new THREE.InstancedMesh(geo, mat, l.length);
    l.forEach((it, i) => { _o.scale.set(1, 1, 1); place(_o, it); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); if (colFn) m.setColorAt(i, colFn()); });
    m.castShadow = m.receiveShadow = shadow; m.computeBoundingSphere(); scene.add(m);
  }
}

export function drawCamps(scene, track, vanPts) {
  const van = (() => { const g = new THREE.BoxGeometry(4.5, 2.1, 2.1, 2, 2, 2); g.translate(0, 1.35, 0); return g; })();
  const tent = (() => { const g = new THREE.CylinderGeometry(0.01, 1.6, 2.4, 3, 1); g.rotateZ(Math.PI / 2); g.rotateX(Math.PI / 6); g.scale(1, 0.9, 1); g.translate(0, 0.8, 0); return g; })();
  const vm = (geo, list, colFn) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, list.length)); list.forEach(([x, z], i) => { _o.position.set(x, track.terrain(x, z), z); _o.rotation.set(0, rand() * 6.28, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); m.setColorAt(i, colFn()); }); m.count = list.length; m.castShadow = true; scene.add(m); };
  vm(van, vanPts.filter(v => v[2] === 0), () => new THREE.Color([0xe9e3cf, 0xdad0b0, 0xc6d4c8, 0xeeeeee][Math.floor(rand() * 4)]));
  vm(tent, vanPts.filter(v => v[2] === 1), () => new THREE.Color([0xd18a2f, 0x3f6e46, 0x2f4f86, 0xb53a2a, 0xc2b18a][Math.floor(rand() * 5)]));
}

// straw-bale walls, from the same list the physics collides with
export function layBales(scene, track) {
  const bale = new THREE.BoxGeometry(1.0, 0.45, 0.5);   // centred: loose bales tumble about their middle
  const bales = [];
  const baleRow = (b, layers = 2) => {
    for (let s = b.s0; s < b.s1; s += BALE_STEP) for (let l = 0; l < layers; l++) {
      const p = track.pointAt(s + (l % 2) * 0.5, b.t, {}); const f = track.frameAt(s, {});
      bales.push({ x: p.x, y: p.y + l * 0.45, z: p.z, a: -f.h + (rand() - 0.5) * 0.08, b, s, layer: l });
    }
  };
  for (const b of track.barriers) if (!b.fence) baleRow(b, b.layers); // same list the physics collides with
  {
    const m = new THREE.InstancedMesh(bale, new THREE.MeshLambertMaterial({ map: straw() }), bales.length);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    bales.forEach(({ x, y, z, a }, i) => { _o.position.set(x, y + 0.225, z); _o.rotation.set(0, a, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); m.setMatrixAt(i, _o.matrix); });
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
    return new Bales(m, bales, track);
  }
}

const KINDS = ['uk', 'fr', 'it', 'de', 'be', 'nl', 'ch', 'sc'];
// flags on poles: [[s, t, height, kind], ...]; returns the animation step
export function drawFlags(scene, track, spots) {
  const kinds = KINDS;
  const fc = canvas(1024, 256), fx = fc.getContext('2d');
  kinds.forEach((k, i) => fx.drawImage(flag(k).image, (i % 4) * 256, Math.floor(i / 4) * 128));
  const fatlas = tex(fc);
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
    fragmentShader: `uniform sampler2D atlas; varying vec2 vUv; varying float vSh; void main(){ vec4 c = texture2D(atlas, vUv); gl_FragColor = vec4(pow(c.rgb, vec3(2.2)) * vSh * 1.1, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
  });
  const fm = new THREE.Mesh(fgeo, fmat); fm.frustumCulled = false; scene.add(fm);
  if (poleG.length) scene.add(new THREE.Mesh(mergeGeometries(poleG), new THREE.MeshLambertMaterial({ color: 0xdedbd2 })));
  return (t) => { funi.time.value = t; };
}
