// Grandstands, pits, timekeepers' box, scoreboard, footbridge, airfield hangars, control tower,
// Nissen huts, runways, marshal posts, paddock transporters.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { planks, corrugated, concrete, brick, scoreboard, adBoard, textBoard, bridgeAd, rand } from './textures.js';

// Collect geometry per material, merge at the end (few draw calls)
export class Batch {
  constructor() { this.groups = new Map(); }
  add(matKey, geo) { if (!this.groups.has(matKey)) this.groups.set(matKey, []); this.groups.get(matKey).push(geo); }
  build(scene, mats, { cast = true } = {}) {
    for (const [k, list] of this.groups) {
      const clean = list.map(g => { const gg = g.index ? g : g; for (const a of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(a)) gg.deleteAttribute(a); if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2)); return gg.index ? gg.toNonIndexed() : gg; });
      const m = new THREE.Mesh(mergeGeometries(clean), mats[k]);
      m.castShadow = cast; m.receiveShadow = true; scene.add(m);
    }
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
// place a geometry in the track frame: local x along track, local z = right (outward for +side)
export function placeAt(geo, track, s, t, yOff = 0, yaw = 0, groundY = null) {
  const f = track.frameAt(s, {});
  const x = f.x + f.rx * t, z = f.z + f.rz * t;
  const y = groundY ?? track.heightAtST(s, t, x, z);
  _e.set(0, -f.h + yaw, 0); _q.setFromEuler(_e); _v.set(x, y + yOff, z);
  _m.compose(_v, _q, _s);
  return geo.clone().applyMatrix4(_m);
}
export const box = (w, h, d, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return g; };

export function buildStructures(scene, track, tm, crowd, Q) {
  const B = new Batch(), L = track.length, ps = track.pitSide, half = track.half;
  const mats = {
    wood: new THREE.MeshLambertMaterial({ map: planks('#77654d') }),
    woodDark: new THREE.MeshLambertMaterial({ map: planks('#4f4232') }),
    roof: new THREE.MeshLambertMaterial({ map: corrugated('#6f736b'), side: THREE.DoubleSide }),
    paint: new THREE.MeshLambertMaterial({ color: 0xe9e4d4 }),
    green: new THREE.MeshLambertMaterial({ color: 0x2e4a34 }),
    steel: new THREE.MeshLambertMaterial({ color: 0x3a3c3a }),
    conc: new THREE.MeshLambertMaterial({ map: concrete() }),
    brick: new THREE.MeshLambertMaterial({ map: brick() }),
    glass: new THREE.MeshLambertMaterial({ color: 0x1c2228 }),
    hangar: new THREE.MeshLambertMaterial({ map: corrugated('#5d625b'), side: THREE.DoubleSide }),
    dark: new THREE.MeshLambertMaterial({ color: 0x141414 }),
    white: new THREE.MeshLambertMaterial({ color: 0xf2efe6 }),
    cream: new THREE.MeshLambertMaterial({ color: 0xd8cfb2 }),
    red: new THREE.MeshLambertMaterial({ color: 0x9c2a22 }),
  };
  const pa = [];   // PA speaker positions
  const flagSpots = [];
  const occupied = []; // [x,z,r] areas where props shouldn't go
  const occ = (s, t, r) => { const p = track.pointAt(s, t, {}); occupied.push([p.x, p.z, r]); };

  // ------------------------------------------------------------ grandstands
  const stand = (s0, s1, side, { t0 = track.boundary + 7, rows = 12, roof = true, density = 1, colour = 'wood' } = {}) => {
    const seg = 6;
    for (let s = s0; s < s1; s += seg) {
      const sm = s + seg / 2;
      const parts = [];
      for (let r = 0; r < rows; r++) parts.push(box(seg + 0.05, 0.5 + r * 0.42, 0.85, 0, 0, side * (r * 0.85)));
      const back = rows * 0.85, topH = 0.5 + rows * 0.42;
      B.add(colour, mergeGeometries(parts.map(p => placeAt(p, track, sm, side * t0, 0))));
      B.add('woodDark', placeAt(box(seg + 0.05, topH + 3.2, 0.3, 0, 0, side * back), track, sm, side * t0));
      if (roof) {
        const rg = new THREE.PlaneGeometry(seg + 0.1, back + 2.2); rg.rotateX(-Math.PI / 2); rg.rotateX(side * -0.12); rg.translate(0, topH + 3.4, side * (back / 2 - 0.6));
        B.add('roof', placeAt(rg, track, sm, side * t0));
        B.add('steel', placeAt(box(0.18, topH + 3.0, 0.18, -seg / 2, 0, side * -0.6), track, sm, side * t0));
      }
      // spectators on each tier
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < seg / 0.55; k++) {
          if (rand() > 0.86 * density) continue;
          const p = track.pointAt(s + k * 0.55 + rand() * 0.2, side * (t0 + r * 0.85 + 0.1), {});
          crowd.add(p.x, track.heightAtST(sm, side * t0, p.x, p.z) + 0.5 + r * 0.42 - 0.55, p.z, 0.92, 1);
        }
      }
    }
    // fascia hoardings on the front of the stand
    for (let s = s0 + 3; s < s1 - 3; s += 8) tm.addBoard(s, side * (t0 - 0.5), side, 7.5, 1.1, 0.05);
    const mid = track.pointAt((s0 + s1) / 2, side * (t0 + 4), {});
    crowd.zone(mid.x, mid.z, (s1 - s0) * rows);
    if (roof) { const p = track.pointAt((s0 + s1) / 2, side * (t0 + 1), {}); pa.push(new THREE.Vector3(p.x, p.y + 9, p.z)); flagSpots.push([s0 + 3, side * (t0 + rows * 0.85), 0.5 + rows * 0.42 + 3.4, 'uk'], [s1 - 3, side * (t0 + rows * 0.85), 0.5 + rows * 0.42 + 3.4, ['fr', 'it', 'de', 'be', 'nl', 'ch', 'sc'][Math.floor(rand() * 7)]]); }
    occ((s0 + s1) / 2, side * (t0 + 6), (s1 - s0) / 2 + 10);
  };
  const C = (n) => track.corner(n);
  const outside = (n) => -C(n).dir;
  stand(C('Woodcote').s0 - 40, C('Woodcote').s1 + 30, outside('Woodcote'), { rows: 16 });
  stand(L - 160, L - 30, -ps, { rows: 14, t0: track.boundary + 6 });           // opposite the pits
  stand(C('Copse').s0 - 10, C('Copse').s0 + 110, outside('Copse'), { rows: 10 });
  stand(C('Becketts').s0 - 20, C('Becketts').s1 - 10, outside('Becketts'), { rows: 9 });
  stand(C('Stowe').s0 + 10, C('Stowe').s0 + 130, outside('Stowe'), { rows: 10 });
  stand(C('Club').s0 - 20, C('Club').s1, outside('Club'), { rows: 11 });
  stand(C('Abbey').s0, C('Abbey').s0 + 70, outside('Abbey'), { rows: 6, roof: false });

  // ------------------------------------------------------------ spectators on banks
  const bankCrowd = (s0, s1, side, dens = 1) => {
    for (let s = s0; s < s1; s += 0.75) {
      for (let r = 0; r < 4; r++) {
        if (rand() > 0.62 * dens) continue;
        const tt = side * (track.boundary + 2.4 + r * 0.85 + rand() * 0.4);
        const p = track.pointAt(s + rand() * 0.5, tt, {});
        crowd.add(p.x, p.y - 0.05, p.z, 1, 1);
      }
    }
    const m = track.pointAt((s0 + s1) / 2, side * (track.boundary + 4), {}); crowd.zone(m.x, m.z, (s1 - s0) * 2);
  };
  const dens = Q.crowd;
  for (const c of track.corners) {
    const o = -c.dir;
    bankCrowd(c.s0 - 150, c.s1 + 120, o, dens);
    bankCrowd(c.s0 - 40, c.s1 + 40, -o, dens * 0.55);
  }
  bankCrowd(1350, 1900, -1, dens * 0.35); bankCrowd(2500, 2850, 1, dens * 0.4); bankCrowd(3750, 4250, -1, dens * 0.45);

  // ------------------------------------------------------------ pits, timekeepers' box, pit counter
  const pitT = ps * 21.5;
  for (let s = L - track.pitBefore; s < L + track.pitAfter; s += 5) {
    const sm = s + 2.5;
    B.add('conc', placeAt(box(5.02, 1.05, 0.35, 0, 0, 0), track, sm, pitT - ps * 0.2));            // pit counter
    B.add('brick', placeAt(box(5.02, 3.4, 7, 0, 0, ps * 4.0), track, sm, pitT));                      // garage block
    B.add('dark', placeAt(box(3.6, 2.4, 0.1, 0, 0.05, ps * 0.48), track, sm, pitT));                  // garage opening
    B.add('paint', placeAt(box(5.02, 0.25, 7.4, 0, 3.4, ps * 4.0), track, sm, pitT));                 // roof slab
    B.add('steel', placeAt(box(5.02, 1.0, 0.06, 0, 3.65, ps * 0.62), track, sm, pitT));               // roof rail
    for (let k = 0; k < 7; k++) if (rand() < 0.6) { const p = track.pointAt(s + k * 0.7, pitT + ps * (1.0 + rand() * 3), {}); crowd.add(p.x, track.heightAtST(sm, pitT, p.x, p.z) + 3.65, p.z, 1, 0.8); }
    // mechanics & team members on the apron
    if (rand() < 0.5) { const p = track.pointAt(s + rand() * 5, ps * (half + 9 + rand() * 9), {}); crowd.add(p.x, p.y, p.z, 1, 0.6); }
  }
  // timekeepers' box at the line
  B.add('cream', placeAt(box(10, 8, 6, 0, 0, ps * 3), track, -2, pitT + ps * 0.5));
  B.add('glass', placeAt(box(9.4, 2.2, 6.2, 0, 4.4, ps * 3), track, -2, pitT + ps * 0.5));
  B.add('green', placeAt(box(10.6, 0.4, 6.8, 0, 8, ps * 3), track, -2, pitT + ps * 0.5));
  flagSpots.push([-2, pitT + ps * 3, 8.4 + 4, 'uk']);
  const tk = track.pointAt(0, pitT, {}); pa.push(new THREE.Vector3(tk.x, tk.y + 9, tk.z));
  occ(-30, ps * 26, 110);
  // paddock transporters behind the pits
  const teamCols = [0x0d4f2b, 0x9c1b1b, 0x1d2f6b, 0x2b5d2e, 0xe8e2d0, 0x6b1f1f, 0x1a1a1a, 0xc87a22];
  const tMats = teamCols.map(c => new THREE.MeshLambertMaterial({ color: c }));
  teamCols.forEach((c, i) => { mats['team' + i] = tMats[i]; });
  for (let i = 0; i < 12; i++) {
    const s = L - 150 + i * 20, key = 'team' + (i % teamCols.length);
    B.add(key, placeAt(box(9, 2.6, 2.5, 0, 0.6, 0), track, s, ps * 40, 0, Math.PI / 2 * 0.0));
    B.add('dark', placeAt(box(2.2, 2.0, 2.4, 5.6, 0.5, 0), track, s, ps * 40));
    B.add('dark', placeAt(box(9.5, 0.6, 2.3, 0.6, 0, 0), track, s, ps * 40));
    for (let k = 0; k < 4; k++) { const p = track.pointAt(s + rand() * 10, ps * (36 + rand() * 9), {}); crowd.add(p.x, p.y, p.z, 1, 0.3); }
  }
  // lap scoreboard opposite pits
  const sbT = -ps * (track.boundary + 30);
  B.add('steel', placeAt(box(0.4, 8, 0.4, -7.5, 0, 0), track, -70, sbT)); B.add('steel', placeAt(box(0.4, 8, 0.4, 7.5, 0, 0), track, -70, sbT));
  B.add('woodDark', placeAt(box(17, 8.6, 1.0, 0, 7.5, 0), track, -70, sbT));
  {
    const g = new THREE.PlaneGeometry(16, 8); g.rotateY(ps < 0 ? Math.PI : 0); // face the track
    const m = new THREE.Mesh(placeAt(g, track, -70, sbT + ps * 0.55, 11.8), new THREE.MeshLambertMaterial({ map: scoreboard() }));
    scene.add(m);
  }
  occ(-70, sbT, 20);

  // ------------------------------------------------------------ footbridge with advertising girders
  // A big riveted-steel footbridge just past the pits: two deep plate girders carrying painted posters on both faces,
  // lattice piers behind the bale walls either side of the road, and a stair tower on each bank. Built in the track
  // frame at s = bs (x along the track, y up from the centre-line height, z = t across it), then placed once.
  {
    const bs = 120, cy = track.centreHeight(bs), hd = 7.8;                 // deck top, m above the road
    const W = 3.4, gx = W / 2 + 0.15, gTop = hd + 1.3, gBot = hd - 3.0;   // girder planes and their top/bottom
    const tw = track.boundary + 6, span = 2 * tw;                         // girders run out to the stair towers
    const piers = half + 4.6, gh = gTop - gBot;
    const parts = { bridge: [], deck: [], steel: [], conc: [] };
    const add = (k, g) => parts[k].push(g);
    const slab = (w, h, d, x, y, z) => box(w, h, d, x, y, z);
    // deck, cross girders under it, girder webs and flanges
    add('deck', slab(W, 0.3, span, 0, hd - 0.3, 0));
    for (let z = -tw; z <= tw + 0.01; z += 2.5) add('bridge', slab(W + 0.3, 0.35, 0.22, 0, hd - 0.65, z));
    for (const sx of [-1, 1]) {
      add('bridge', slab(0.16, gh, span, sx * gx, gBot, 0));                              // web plate
      add('bridge', slab(0.5, 0.14, span + 0.4, sx * gx, gTop - 0.14, 0));               // top flange
      add('bridge', slab(0.5, 0.18, span + 0.4, sx * gx, gBot, 0));                      // bottom flange
      for (let z = -tw; z <= tw + 0.01; z += 2.5) add('bridge', slab(0.36, gh - 0.3, 0.14, sx * (gx + 0.06), gBot + 0.17, z));   // stiffeners
      add('steel', slab(0.06, 0.06, span, sx * (gx - 0.25), hd + 1.0, 0));                 // inner handrail
    }
    // lattice piers behind the bale walls: two legs each, X-braced
    const brace = (x, y0, y1, z0, z1, k = 'bridge', th = 0.14) => {
      const len = Math.hypot(y1 - y0, z1 - z0), g = new THREE.BoxGeometry(th, len, th);
      g.rotateX(Math.atan2(z1 - z0, y1 - y0)); g.translate(x, (y0 + y1) / 2, (z0 + z1) / 2); add(k, g);
    };
    for (const sz of [-1, 1]) {
      const z = sz * piers;
      add('conc', slab(W + 1.6, 0.6, 2.2, 0, -0.4, z));
      for (const sx of [-1, 1]) add('bridge', slab(0.5, gBot + 0.4, 0.5, sx * gx, -0.2, z));
      for (let y = 0.3; y < gBot - 0.5; y += 2.2) { const y1 = Math.min(gBot, y + 2.2); const g1 = new THREE.BoxGeometry(2 * gx, 0.14, 0.14); g1.translate(0, y, z); add('bridge', g1);
        for (const d of [-1, 1]) { const len = Math.hypot(2 * gx, y1 - y), g = new THREE.BoxGeometry(len, 0.12, 0.12); g.rotateZ(d * Math.atan2(y1 - y, 2 * gx)); g.translate(0, (y + y1) / 2, z); add('bridge', g); } }
    }
    // stair towers on the banks: four corner posts, braced, a dog-leg stair of four flights and a landing at deck level
    for (const sz of [-1, 1]) {
      const zc = sz * (tw - 1.6), p = track.pointAt(bs, zc, {}), gy = track.heightAtST(bs, zc, p.x, p.z) - cy, H = hd - gy;
      const tx = 3.2, tz = 1.6;   // half sizes of the tower footprint (along / across the track)
      add('conc', slab(2 * tx + 0.8, 0.5, 2 * tz + 0.8, 0, gy - 0.3, zc));
      for (const ax of [-1, 1]) for (const az of [-1, 1]) add('bridge', slab(0.3, H + 1.25, 0.3, ax * tx, gy, zc + az * tz));
      for (const ax of [-1, 1]) for (let y = gy + 2; y < hd - 0.5; y += 2.6) brace(ax * tx, y, Math.min(hd, y + 2.6), zc - tz, zc + tz);
      add('deck', slab(2 * tx, 0.25, 2 * tz, 0, hd - 0.25, zc));                    // top landing
      add('steel', slab(2 * tx, 0.06, 0.06, 0, hd + 1.0, zc + sz * tz));             // its outer rail
      const n = 4, rise = H / n, run = 2 * tx - 1.4;
      for (let f = 0; f < n; f++) {
        const y0 = gy + f * rise, dir = f % 2 ? -1 : 1, x0 = -dir * run / 2, zf = zc + (f % 2 ? -1 : 1) * tz * 0.5, steps = Math.ceil(rise / 0.19);
        for (let k = 0; k < steps; k++) add('deck', slab(run / steps + 0.02, 0.08, tz - 0.1, x0 + dir * (k + 0.5) * run / steps, y0 + (k + 1) * rise / steps - 0.08, zf));
        const len = Math.hypot(run, rise), ang = Math.atan2(rise, run);
        for (const e of [-1, 1]) {   // stringers and handrails
          const g = new THREE.BoxGeometry(len, 0.25, 0.08); g.rotateZ(dir * ang); g.translate(0, y0 + rise / 2 - 0.1, zf + e * (tz - 0.1) / 2); add('bridge', g);
          const r = new THREE.BoxGeometry(len, 0.05, 0.05); r.rotateZ(dir * ang); r.translate(0, y0 + rise / 2 + 0.95, zf + e * (tz - 0.1) / 2); add('steel', r);
        }
        if (f < n - 1) add('deck', slab(1.4, 0.2, 2 * tz, dir * (tx - 0.7), y0 + rise - 0.2, zc));   // half landing
      }
      occ(bs, zc, 9);
    }
    mats.bridge = new THREE.MeshLambertMaterial({ color: 0x55655c });   // painted steel
    mats.deck = mats.conc;
    for (const [k, list] of Object.entries(parts)) for (const g of list) B.add(k, placeAt(g, track, bs, 0, 0, 0, cy));
    // the posters: three panels on each face, the big one over the road
    const pH = gh - 0.55, pY = gBot + 0.3 + pH / 2, cW = 2 * piers - 1.0, sW = tw - piers - 1.0;
    const faces = [[-1, ['regal', 'clarion', 'kestrel']], [1, ['armada', 'sovereign', 'hartleys']]];   // -1 faces the cars approaching
    for (const [dir, keys] of faces) {
      // viewer's right runs along +t on the face cars approach (normal -x), along -t on the other
      const r = dir < 0 ? 1 : -1;
      [[keys[0], -1, sW], [keys[1], 0, cW], [keys[2], 1, sW]].forEach(([key, u, w]) => {
        const g = new THREE.PlaneGeometry(w, pH); g.rotateY(dir > 0 ? Math.PI / 2 : -Math.PI / 2);
        const off = u === 0 ? 0 : u * (piers + sW / 2 + 0.5);
        g.translate(dir * (gx + 0.3), pY, r * off);
        const ratio = w / pH, tw2 = 2048, th2 = Math.round(Math.min(512, Math.max(160, tw2 / ratio)));
        const m = new THREE.Mesh(placeAt(g, track, bs, 0, 0, 0, cy), new THREE.MeshLambertMaterial({ map: bridgeAd(key, tw2, th2) }));
        m.receiveShadow = true; scene.add(m);
      });
    }
    // spectators along the deck and on the stairs' top landings
    for (let k = 0; k < 70; k++) { const z = (rand() - 0.5) * (span - 4), p = track.pointAt(bs + (rand() - 0.5) * 1.6, z, {}); crowd.add(p.x, cy + hd, p.z, 1, 1); }
  }

  // ------------------------------------------------------------ airfield: hangars, control tower, Nissen huts
  const hs = (C('Chapel').s1 + C('Stowe').s0) / 2;
  for (let i = -1; i <= 1; i++) {
    const s = hs + i * 140, t = -(track.boundary + 95);
    const g = []; g.push(box(70, 11, 36, 0, 0, 0));
    const roof = new THREE.CylinderGeometry(20, 20, 70, 16, 1, true, -Math.PI / 2 - 1.1, 2.2); roof.rotateZ(Math.PI / 2); roof.scale(1, 0.32, 0.92); roof.translate(0, 11 - 0.2, 0);
    B.add('hangar', placeAt(g[0], track, s, t, -0.2));
    B.add('hangar', placeAt(roof, track, s, t, -0.2));
    B.add('dark', placeAt(box(60, 9.5, 0.2, 0, 0, 18.05), track, s, t, -0.2));
    occ(s, t, 55);
  }
  // control tower (watch office) and huts in the infield
  const inf = infieldPoint(track);
  const tower = new THREE.Group();
  const tw = [box(14, 3.2, 10), box(10, 3, 8, -2, 3.2, 0), box(14.6, 0.25, 10.6, 0, 3.2, 0), box(10.4, 0.25, 8.4, -2, 6.2, 0), box(3, 2.2, 3, -2, 6.45, 0)];
  const tg = mergeGeometries(tw.map(g => g.toNonIndexed()));
  tg.rotateY(0.4); tg.translate(inf.x, track.terrain(inf.x, inf.z) - 0.1, inf.z);
  B.add('paint', tg);
  occupied.push([inf.x, inf.z, 30]);
  for (let i = 0; i < 9; i++) {
    const a = 0.4 + (i % 3) * 0.0, x = inf.x + 40 + Math.floor(i / 3) * 20, z = inf.z - 30 + (i % 3) * 14;
    const g = new THREE.CylinderGeometry(3, 3, 14, 10, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); g.rotateY(a);
    g.translate(x, track.terrain(x, z), z); B.add('hangar', g); occupied.push([x, z, 10]);
  }

  // ------------------------------------------------------------ marshal posts
  for (let s = 60, k = 0; s < L; s += 330, k++) {
    const side = k % 2 ? 1 : -1;
    if (side === ps && track.inPits(s)) continue;
    const t = side * (track.boundary - 3.2);
    B.add('woodDark', placeAt(box(2, 2.2, 1.6), track, s, t));
    B.add('roof', placeAt(box(2.4, 0.08, 2.0, 0, 2.2, 0), track, s, t));
    for (let m = 0; m < 2; m++) { const p = track.pointAt(s + 1.5 + m * 0.8, side * (track.half + 4.5 + m), {}); crowd.add(p.x, p.y, p.z, 1, 0.4); }
  }

  B.build(scene, mats);

  // ------------------------------------------------------------ WWII runways in the infield
  const conc = new THREE.MeshLambertMaterial({ map: concrete(), polygonOffset: true, polygonOffsetFactor: -1 });
  const rwGeos = [];
  for (let k = 0; k < 3; k++) {
    const a = 0.3 + k * Math.PI / 3, dx = Math.cos(a), dz = Math.sin(a), w = 46;
    let run = null; const segs = [];
    for (let d = -1400; d <= 1400; d += 10) {
      const x = inf.x + dx * d, z = inf.z + dz * d;
      const ok = insideLoop(track, x, z) && Math.abs(track.locate(x, z, -1, {}).t) > track.boundary + 22;
      if (ok && !run) run = [d]; if (!ok && run) { run.push(d - 10); segs.push(run); run = null; }
    }
    for (const [d0, d1] of segs) {
      if (d1 - d0 < 60) continue;
      const P = [], UV = [], I = []; let v = 0;
      for (let d = d0; d <= d1; d += 10) {
        for (const side of [-1, 1]) {
          const x = inf.x + dx * d - dz * side * w / 2, z = inf.z + dz * d + dx * side * w / 2;
          P.push(x, track.terrain(x, z) + 0.06, z); UV.push(side * w / 2 / 12, d / 12);
        }
        if (d > d0) I.push(v - 2, v, v - 1, v - 1, v, v + 1);
        v += 2;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals();
      rwGeos.push(g);
    }
  }
  if (rwGeos.length) { const rw = new THREE.Mesh(mergeGeometries(rwGeos), conc); rw.receiveShadow = true; scene.add(rw); }

  return { pa, flagSpots, occupied, infield: inf };
}

export function insideLoop(track, x, z) {
  let inside = false; const n = track.n;
  for (let i = 0, j = n - 8; i < n; j = i, i += 8) {
    const xi = track.x[i], zi = track.z[i], xj = track.x[j], zj = track.z[j];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}
function infieldPoint(track) {
  // furthest interior point from the track on a coarse grid
  let best = null, bd = -1; const loc = {};
  for (let x = -700; x <= 700; x += 40) for (let z = -700; z <= 700; z += 40) {
    if (!insideLoop(track, x, z)) continue;
    const d = Math.abs(track.locate(x, z, -1, loc).t);
    if (d > bd) { bd = d; best = { x, z }; }
  }
  return best;
}
