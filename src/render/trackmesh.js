// Road surface, verges & earth banks, painted lines, kerbs, start grid, fences, hoardings, signs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { asphalt, concrete, canvas, tex, adBoard, brandsOf, textBoard, rand, grass } from './textures.js';

const F = {};
export function frame(track, s) { return track.frameAt(s, F); }

// Generic strip mesh following the track. cols: array of lateral offsets t. yFn(s,t,x,z) -> y
export function strip(track, s0, s1, ds, cols, yFn, colFn, uvScale = [1, 1]) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / ds) + 1);
  const nC = cols.length;
  const P = new Float32Array(rows * nC * 3), UV = new Float32Array(rows * nC * 2), C = new Float32Array(rows * nC * 3);
  const f = {};
  for (let r = 0; r < rows; r++) {
    const s = s0 + (s1 - s0) * r / (rows - 1);
    track.frameAt(s, f);
    for (let c = 0; c < nC; c++) {
      const t = cols[c], x = f.x + f.rx * t, z = f.z + f.rz * t;
      const k = (r * nC + c);
      P[k * 3] = x; P[k * 3 + 1] = yFn(s, t, x, z); P[k * 3 + 2] = z;
      UV[k * 2] = t * uvScale[0]; UV[k * 2 + 1] = s * uvScale[1];
      const cc = colFn ? colFn(s, t, x, z) : [1, 1, 1];
      C[k * 3] = cc[0]; C[k * 3 + 1] = cc[1]; C[k * 3 + 2] = cc[2];
    }
  }
  const idx = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < nC - 1; c++) {
    const a = r * nC + c, b = a + 1, d = a + nC, e = d + 1;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function buildTrack(scene, track, Q) {
  const L = track.length, half = track.half, out = { pa: [], crowdBank: [] };
  const H = (s, t, x, z) => track.heightAtST(s, t, x, z);
  // ---- road
  const roadCols = []; for (let i = 0; i <= 12; i++) roadCols.push(-half + (2 * half) * i / 12);
  const roadCol = (s, t) => {
    const lo = track.lineOffset(s);
    const d = Math.abs(t - lo);
    let v = 1.0 - 0.28 * Math.exp(-d * d / 1.6);           // rubbered racing line
    const k = Math.abs(track.lineK(s + 40));
    if (k > 0.004) v -= 0.08 * Math.exp(-d * d / 3);         // braking-zone darkening
    v *= 0.92 + 0.08 * Math.sin(s * 0.013 + t * 0.2) * Math.sin(s * 0.0071);
    return [v, v, v * 1.01];
  };
  const asp = asphalt(); asp.repeat.set(1, 1);
  const roadGeo = strip(track, 0, L, 2, roadCols, (s, t, x, z) => H(s, t, x, z) + 0.01, roadCol, [1 / 7.5, 1 / 7.5]);
  const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ map: asp, vertexColors: true, roughness: 0.92, metalness: 0 }));
  road.receiveShadow = true; scene.add(road);

  // ---- verges & earth banks (both sides) with trodden spectator crests
  const g = grass();
  for (const side of [-1, 1]) {
    const B = track.boundary;
    const offs = [0, 0.25, 0.8, 1.8, 3.5, 6, 9, 13, 18, B - half - 8, B - half - 4, B - half - 1.5, B - half, B - half + 0.6, B - half + 1.3, B - half + 2.2, B - half + 3.4, B - half + 4.6, B - half + 5.6, B - half + 7.5, B - half + 10, B - half + 13];
    const cols = offs.map(o => side * (half + o));
    if (side < 0) cols.reverse();
    const geo = strip(track, 0, L, 3, cols, (s, t, x, z) => H(s, t, x, z) + (Math.abs(t) < half + 0.3 ? -0.005 : 0), (s, t) => {
      const a = Math.abs(t), Bs = track.boundaryAt(s, side);
      let r = 0.92, gg = 1, b = 0.85;
      if (a < half + 0.8) { r = 0.95; gg = 0.88; b = 0.7; }               // dusty edge
      if (a > Bs + 2 && a < Bs + 5.5) { r = 1.05; gg = 0.92; b = 0.72; }   // trodden crest
      if (a > Bs && a < Bs + 2.2) { r = 0.82; gg = 0.88; b = 0.7; }        // bank face
      const n = 0.9 + 0.2 * Math.sin(s * 0.05 + t) * Math.sin(s * 0.011);
      return [r * n, gg * n, b * n];
    }, [1 / 9, 1 / 9]);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: g, vertexColors: true }));
    m.receiveShadow = true; scene.add(m);
  }

  // ---- pit apron (concrete)
  const pa = track.pitAfter, pb = track.pitBefore, ps = track.pitSide;
  const conc = concrete();
  const apronCols = [ps * (half + 0.02), ps * (half + 4), ps * (half + 8), ps * 20.5];
  const apron = strip(track, L - pb, L + pa, 2, apronCols, (s, t, x, z) => H(s, t, x, z) + 0.02, null, [1 / 6, 1 / 6]);
  const ap = new THREE.Mesh(apron, new THREE.MeshLambertMaterial({ map: conc, side: THREE.DoubleSide })); ap.receiveShadow = true; scene.add(ap);

  // ---- painted lines: edge lines + start line + grid slots
  const lineGeos = [];
  for (const side of [-1, 1]) lineGeos.push(strip(track, 0, L, 3, [side * (half - 0.45), side * (half - 0.3)].sort((a, b) => a - b), (s, t, x, z) => H(s, t, x, z) + 0.018, (s) => { const w = 0.75 + 0.25 * Math.sin(s * 0.03); return [w, w, w * 0.96]; }));
  lineGeos.push(strip(track, -0.6, 0.6, 0.4, [-half, 0, half], (s, t, x, z) => H(s, t, x, z) + 0.02, null));
  for (let i = 0; i < 21; i++) { // grid slots: rows of three
    const g = track.gridSlot(i), sb = g.s - L + 2.4;
    lineGeos.push(strip(track, sb - 0.2, sb + 0.2, 0.4, [g.t - 1.0, g.t + 1.0], (s, tt, x, z) => H(s, tt, x, z) + 0.02, null));
  }
  const lines = new THREE.Mesh(mergeGeometries(lineGeos.map(g => g.deleteAttribute('uv') && g)), new THREE.MeshLambertMaterial({ color: 0xf0eee6, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  lines.receiveShadow = true; scene.add(lines);

  // ---- kerbs at corner apexes (low, black & white concrete)
  const kerbGeos = [];
  for (const c of track.corners) {
    const len = Math.min(90, (c.s1 - c.s0) * 0.6);
    for (const [sa, sb, sideSign] of [[c.apex - len / 2, c.apex + len / 2, c.dir], [c.s1 - 10, c.s1 + 35, -c.dir]]) {
      for (let s = sa; s < sb; s += 1.5) {
        const geo = strip(track, s, s + 1.5, 1.5, [sideSign * half, sideSign * (half + 0.7)].sort((a, b) => a - b), (ss, t, x, z) => H(ss, t, x, z) + 0.035, () => { const k = Math.floor(s / 1.5) % 2 ? 0.95 : 0.12; return [k, k, k]; });
        geo.deleteAttribute('uv'); kerbGeos.push(geo);
      }
    }
  }
  const kerbs = new THREE.Mesh(mergeGeometries(kerbGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  kerbs.receiveShadow = true; scene.add(kerbs);

  // ---- chestnut paling fence at the foot of the banks
  const fc = canvas(256, 128), fx = fc.getContext('2d');
  fx.clearRect(0, 0, 256, 128);
  for (let i = 0; i < 16; i++) { fx.fillStyle = ['#6b5236', '#7a5f3f', '#5d4630'][i % 3]; fx.beginPath(); fx.moveTo(i * 16 + 3, 128); fx.lineTo(i * 16 + 3, 10); fx.lineTo(i * 16 + 7, 2); fx.lineTo(i * 16 + 11, 10); fx.lineTo(i * 16 + 11, 128); fx.fill(); }
  fx.fillStyle = '#555'; fx.fillRect(0, 30, 256, 3); fx.fillRect(0, 95, 256, 3);
  const ft = tex(fc, { repeat: true });
  const fenceGeos = [];
  for (const side of [-1, 1]) {
    const tf = side * (track.boundary - 1.0);
    const rows = Math.ceil(L / 4) + 1, P = [], UV = [], I = [];
    const f = {};
    for (let r = 0; r < rows; r++) {
      const s = L * r / (rows - 1); track.frameAt(s, f);
      const x = f.x + f.rx * tf, z = f.z + f.rz * tf, y = H(s, tf, x, z);
      const skip = side === ps && track.inPits(s);
      P.push(x, y - 0.1, z, x, y + (skip ? -0.1 : 1.15), z); UV.push(s / 2.5, 0, s / 2.5, 1);
      if (r > 0) { const a = (r - 1) * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I); geo.computeVertexNormals();
    fenceGeos.push(geo);
  }
  const fence = new THREE.Mesh(mergeGeometries(fenceGeos), new THREE.MeshLambertMaterial({ map: ft, alphaTest: 0.5, side: THREE.DoubleSide }));
  scene.add(fence);

  makeBoards(scene, track, out);
  const addBoard = out.addBoard;
  // along fences at prime viewing spots, plus continuous runs on straights
  for (let s = 0; s < L; s += 7) {
    const near = track.corners.some(c => s > c.s0 - 250 && s < c.s1 + 120);
    const straightRun = (s > L - 700 && s < L - 200) || (s > 1300 && s < 1600) || (s > 2600 && s < 2750);
    if (!near && !straightRun) continue;
    for (const side of [-1, 1]) {
      if (side === ps && track.inPits(s)) continue;
      if (rand() < (near ? 0.75 : 0.55)) addBoard(s, side * (track.boundary - 1.35), side);
    }
  }
  // ---- distance boards (300/200/100 yards) and corner name boards
  const signs = makeSigns(scene, track), addSign = signs.add;
  for (const c of track.corners) {
    if (Math.abs(c.angle) < 40) continue;
    const outside = -c.dir;
    for (const [d, lab] of [[275, '300'], [183, '200'], [91, '100']]) addSign(lab, c.s0 - d, outside, { w: 256, h: 192, bg: '#f4f2ea', fg: '#111', sw: 1.0, sh: 0.75, border: '#111' });
    addSign(c.name.toUpperCase(), c.s0 - 380, outside, { w: 1024, h: 192, bg: '#1b3a2a', fg: '#f4f0e4', sw: 5, sh: 0.95, y0: 1.9, border: '#f4f0e4', t: track.boundary - 1.6 });
  }
  signs.finish();
  return out;
}

// Hoardings: out.addBoard(s, t, side, w, h, y0, brand) queues one, out.finishBoards() draws them all in one mesh
export function makeBoards(scene, track, out) {
  const H = (s, t, x, z) => track.heightAtST(s, t, x, z);
  // ---- advertising hoardings (single atlas, one draw call)
  const brands = brandsOf(track.def.country), N = brands.length, aw = 1024, ah = 256, atlas = canvas(aw, ah * N), ax = atlas.getContext('2d');
  for (let i = 0; i < N; i++) ax.drawImage(adBoard(brands[i]).image, 0, i * ah);
  const atlasTex = tex(atlas); atlasTex.anisotropy = 8;
  out.adAtlas = atlasTex; out.adCount = N;
  const boards = [];
  const addBoard = (s, t, side, w = 6, h = 1.5, y0 = 0.35, brand = Math.floor(rand() * N)) => {
    const f = track.frameAt(s, {});
    const x = f.x + f.rx * t, z = f.z + f.rz * t, y = H(s, t, x, z);
    boards.push({ x, y, z, h: f.h, side, w, hgt: h, y0, brand });
  };
  out.addBoard = addBoard;
  out.finishBoards = () => {
    const P = [], UV = [], I = [], NRM = []; let v = 0;
    for (const b of boards) {
      const tx = Math.cos(b.h), tz = Math.sin(b.h); // along track
      const nx = -Math.sin(b.h) * -b.side, nz = Math.cos(b.h) * -b.side; // facing the road
      const hw = b.w / 2, u0 = 0, v0 = 1 - (b.brand + 1) / N, v1 = 1 - b.brand / N;
      const corners = [[-hw, b.y0], [hw, b.y0], [-hw, b.y0 + b.hgt], [hw, b.y0 + b.hgt]];
      const flip = b.side > 0 ? -1 : 1;
      for (const [a, yy] of corners) { P.push(b.x + tx * a * flip, b.y + yy, b.z + tz * a * flip); NRM.push(nx, 0, nz); }
      UV.push(0, v0, 1, v0, 0, v1, 1, v1);
      I.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); v += 4;
      // back face (plain)
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(NRM, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: atlasTex, side: THREE.DoubleSide })); m.receiveShadow = true; scene.add(m);
    // posts / frames behind boards
    const pg = []; const post = new THREE.BoxGeometry(0.1, 1, 0.1);
    for (const b of boards) for (const a of [-b.w / 2 + 0.3, b.w / 2 - 0.3]) {
      const tx = Math.cos(b.h), tz = Math.sin(b.h), g2 = post.clone(); const hh = b.y0 + b.hgt;
      g2.scale(1, hh, 1); g2.translate(b.x + tx * a, b.y + hh / 2, b.z + tz * a); pg.push(g2);
    }
    if (pg.length) { const pm = new THREE.Mesh(mergeGeometries(pg), new THREE.MeshLambertMaterial({ color: 0x3b3326 })); scene.add(pm); }
  };
  return out;
}

// Boards on posts facing the traffic: add(text, s, side, look), then finish()
export function makeSigns(scene, track) {
  const half = track.half, H = (s, t, x, z) => track.heightAtST(s, t, x, z);
  const signGeos = new Map();
  const addSign = (text, s, side, opts = {}) => {
    const key = text + JSON.stringify(opts);
    if (!signGeos.has(key)) signGeos.set(key, { tex: textBoard(text, opts), list: [] });
    signGeos.get(key).list.push({ s, side, w: opts.sw || 1.6, h: opts.sh || 1.0, y0: opts.y0 ?? 0.6, t: opts.t });
  };
  const finish = () => {
  for (const [, g] of signGeos) {
    const P = [], UV = [], I = [], posts = []; let v = 0;
    for (const sg of g.list) {
      const f = track.frameAt(sg.s, {}); const t = sg.side * (sg.t ?? half + 3.2);
      const x = f.x + f.rx * t, z = f.z + f.rz * t, y = H(sg.s, t, x, z);
      // face oncoming traffic (normal = -tangent)
      const rx = -Math.sin(f.h), rz = Math.cos(f.h), hw = sg.w / 2;
      for (const [a, yy] of [[-hw, sg.y0], [hw, sg.y0], [-hw, sg.y0 + sg.h], [hw, sg.y0 + sg.h]]) P.push(x + rx * a, y + yy, z + rz * a);
      UV.push(0, 0, 1, 0, 0, 1, 1, 1); I.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); v += 4;
      const pst = new THREE.BoxGeometry(0.08, sg.y0 + sg.h, 0.08); pst.translate(x, y + (sg.y0 + sg.h) / 2, z); posts.push(pst);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I); geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: g.tex })));
    scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x4a4d48, side: THREE.BackSide })));
    scene.add(new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ color: 0x2a2a2a })));
  }
  };
  return { add: addSign, finish };
}
