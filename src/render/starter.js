// The starter: a man in a blazer and cap at the side of the road just ahead of the front row. In 1967 there were no
// lights; he raised the Union flag for the last seconds and dropped it to start the race, and at the finish the
// chequered flag was waved at the winner and every car after him. A small inset camera shows him close up at the
// start and the finish (drawn by main.js into a corner of the screen).
import * as THREE from 'three';
import { flag } from './textures.js';

const lam = (c) => new THREE.MeshLambertMaterial({ color: c });

export class Starter {
  constructor(scene, track) {
    const L = track.length, side = -track.pitSide || 1;   // the side away from the pits
    const s = L - 2.5, t = side * (track.half + 0.9);
    const p = track.pointAt(s, t, {}), f = track.frameAt(s, {});
    const root = this.root = new THREE.Group();
    root.position.set(p.x, p.y, p.z);
    // faces back down the grid, turned a little toward the middle of the road
    const fx = -Math.cos(f.h) - f.rx * side * 0.45, fz = -Math.sin(f.h) - f.rz * side * 0.45;
    root.rotation.y = Math.atan2(fx, fz);
    scene.add(root);
    const blazer = lam(0x1d2740), trousers = lam(0x5d5e60), skin = lam(0xd9a98a), shoe = lam(0x1a1410), shirt = lam(0xeeeeea), cap = lam(0x4a4236);
    const box = (w, h, d, m, x, y, z, parent = root) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; parent.add(b); return b; };
    for (const sx of [-0.1, 0.1]) { box(0.15, 0.84, 0.17, trousers, sx, 0.44, 0); box(0.13, 0.07, 0.27, shoe, sx, 0.035, 0.04); }
    box(0.44, 0.62, 0.25, blazer, 0, 1.17, 0);
    box(0.14, 0.3, 0.02, shirt, 0, 1.32, 0.126);
    box(0.035, 0.24, 0.01, lam(0x7a1520), 0, 1.3, 0.138);   // tie
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), skin); head.position.set(0, 1.6, 0); head.scale.set(1, 1.12, 1); root.add(head);
    box(0.07, 0.07, 0.07, skin, 0, 1.5, 0);   // neck
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.125, 0.06, 16), cap); capTop.position.set(0, 1.71, -0.01); root.add(capTop);
    box(0.2, 0.015, 0.09, cap, 0, 1.685, 0.1);   // peak
    // arms on shoulder pivots; the right hand holds the flag
    const arm = (sx) => {
      const piv = new THREE.Group(); piv.position.set(sx, 1.43, 0); root.add(piv);
      box(0.11, 0.58, 0.12, blazer, 0, -0.29, 0, piv); box(0.08, 0.1, 0.09, skin, 0, -0.62, 0, piv);
      return piv;
    };
    this.armL = arm(-0.28); this.armR = arm(0.28);
    this.armL.rotation.z = -0.08;
    // flag: a short staff continuing from the right hand, cloth flying from it
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 6), lam(0x6b4a2a)); staff.position.set(0, -0.86, 0.02); this.armR.add(staff);
    this.cloth = new THREE.PlaneGeometry(0.9, 0.56, 14, 4); this.cloth.translate(0.45, 0, 0);
    this.rest = this.cloth.attributes.position.array.slice();
    this.flagMats = { uk: new THREE.MeshLambertMaterial({ map: flag('uk'), side: THREE.DoubleSide }), chq: new THREE.MeshLambertMaterial({ map: flag('chequered'), side: THREE.DoubleSide }) };
    this.flag = new THREE.Mesh(this.cloth, this.flagMats.uk); this.flag.position.set(0.012, -0.88, 0.02); this.flag.castShadow = true; this.armR.add(this.flag);
    // inset camera: low and to one side, looking past him down the grid
    const fw = { x: Math.cos(f.h), z: Math.sin(f.h) };
    this.cam = new THREE.PerspectiveCamera(30, 1.5, 0.3, 400);
    this.cam.position.set(p.x + fw.x * 2.6 + f.rx * side * 4.2, p.y + 1.2, p.z + fw.z * 2.6 + f.rz * side * 4.2);
    this.cam.lookAt(p.x - fw.x * 2.2 - f.rx * side * 0.9, p.y + 1.3, p.z - fw.z * 2.2 - f.rz * side * 0.9);
    this.state = 'idle'; this.t = 0; this.angle = 0.15;
  }

  // state: 'idle' (flag down at his side), 'raised' (Union flag held high), 'drop' (the start), 'chequer' (waving)
  set(state) { if (state !== this.state) { this.state = state; this.t = 0; } }

  update(dt) {
    this.t += dt;
    const st = this.state;
    let target = 0.15, wave = 0;
    if (st === 'raised') target = 2.75;
    else if (st === 'drop') target = this.t < 0.08 ? 2.95 : 0.35;         // a little lift, then down with a snap
    else if (st === 'chequer') { target = 2.55; wave = Math.sin(this.t * 9) * 0.55; }
    const rate = st === 'drop' ? 14 : st === 'chequer' ? 10 : 5;
    this.angle += (target - this.angle) * Math.min(1, dt * rate);
    this.armR.rotation.z = this.angle + wave;
    this.armR.rotation.x = st === 'drop' && this.t > 0.08 ? -0.5 : 0;      // the drop sweeps forward toward the cars
    this.armL.rotation.z = st === 'raised' || st === 'chequer' ? -0.35 : -0.08;
    this.flag.material = st === 'chequer' ? this.flagMats.chq : this.flagMats.uk;
    // the cloth: hangs limp at his side, flies and ripples when held up or waved
    const up = Math.max(0, Math.min(1, (this.angle - 0.5) / 2)), P = this.cloth.attributes.position.array, R = this.rest, tt = this.t;
    const flap = st === 'chequer' ? 1 : st === 'drop' ? 0.8 : 0.35;
    for (let i = 0; i < P.length; i += 3) {
      const x = R[i], y = R[i + 1], k = x / 0.9;
      // limp: the fly end droops down along the staff; flying: flat with travelling ripples
      const droop = (1 - up) * k;
      P[i] = x * (1 - 0.75 * droop);
      P[i + 1] = y - droop * 0.55;
      P[i + 2] = Math.sin(x * 9 - tt * 12) * 0.06 * k * flap * up + droop * 0.08;
    }
    this.cloth.attributes.position.needsUpdate = true; this.cloth.computeVertexNormals();
  }
}
