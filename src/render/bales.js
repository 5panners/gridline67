// Straw bales that can be knocked out of the wall. The walls are drawn as one instanced mesh; the physics treats
// each wall as a solid strip (car.js). A hard enough hit (the physics records the fastest approach into a wall in
// car.baleEvt) knocks the bales round the impact loose: they fly, tumble, land and settle on a face. Once the
// bottom bale of a stretch has gone, that metre of wall is open (barrier.open), so the next car through it is not
// stopped there. Loose bales are pushed about by cars driving into them (they do not push back). Everything is
// put back at the start of each session.
import * as THREE from 'three';

export const BALE_STEP = 1.02;                 // spacing of bales along a wall (m), as laid in props.js
const HALF = [0.5, 0.225, 0.25];               // half extents (along the wall, up, across)
const G = 9.81, KNOCK = 3.0;                   // approach speed (m/s) into the wall below which the bales hold
const _o = new THREE.Object3D(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const R = Math.random, loc = {};

export class Bales {
  // list: [{ x, y, z, a, b (barrier), s, layer }] in instance order
  constructor(mesh, list, track) {
    this.mesh = mesh; this.track = track; this.list = list;
    this.byBarrier = new Map();
    list.forEach((e, i) => {
      e.i = i; e.moved = false;
      let arr = this.byBarrier.get(e.b); if (!arr) { arr = []; this.byBarrier.set(e.b, arr); } arr.push(e);
      if (e.layer === 0) e.cell = Math.round(track.wrapS(e.s - e.b.s0) / BALE_STEP);
    });
    for (const b of this.byBarrier.keys()) b.open = new Uint8Array(Math.ceil((b.s1 - b.s0) / BALE_STEP) + 2);
    this.active = [];   // bales out of the wall that are still moving or could be shoved
  }

  reset() {
    for (const e of this.list) if (e.moved) { e.moved = false; e.dyn = null; this.write(e, e.x, e.y + HALF[1], e.z, _q.setFromAxisAngle(_up, e.a)); }
    for (const b of this.byBarrier.keys()) b.open.fill(0);
    this.active.length = 0; this.mesh.instanceMatrix.needsUpdate = true;
  }

  write(e, x, y, z, q) {
    _o.position.set(x, y, z); _o.quaternion.copy(q); _o.scale.set(1, 1, 1); _o.updateMatrix();
    this.mesh.setMatrixAt(e.i, _o.matrix);
  }

  // knock a bale loose with velocity (vx, vy, vz)
  loosen(e, vx, vy, vz, spin) {
    if (!e.moved) {
      e.moved = true;
      e.dyn = { p: new THREE.Vector3(e.x, e.y + HALF[1], e.z), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion().setFromAxisAngle(_up, e.a), rest: 0, hint: -1 };
      this.active.push(e);
      if (e.layer === 0) e.b.open[e.cell] = 1;
    }
    const d = e.dyn; d.v.set(vx, vy, vz); d.rest = 0;
    d.w.set((R() - 0.5) * spin, (R() - 0.5) * spin * 0.6, (R() - 0.5) * spin);
  }

  update(dt, cars, debris) {
    dt = Math.min(dt, 0.05);
    const tr = this.track;
    // new impacts
    for (const c of cars) {
      const ev = c.baleEvt; if (!ev) continue; c.baleEvt = null;
      if (debris) debris.straw(ev, Math.min(1, ev.v / 15));
      if (ev.v < KNOCK) continue;
      const arr = this.byBarrier.get(ev.b); if (!arr) continue;
      const e2 = ev.v - KNOCK, r = Math.min(3.2, 0.7 + 0.22 * e2), L = tr.length;
      const tvx = ev.vx + ev.nx * ev.v, tvz = ev.vz + ev.nz * ev.v;   // the car's velocity along the wall
      const hit = [];
      for (const e of arr) {
        let ds = e.s + (e.layer % 2) * 0.5 - ev.s; ds -= Math.round(ds / L) * L;
        if (Math.abs(ds) > r) continue;
        const f = 1 - Math.abs(ds) / r, push = (0.35 + 0.5 * R()) * ev.v * f;
        // driven away from the car (into the wall direction), dragged along by the car, lifted, spun
        this.loosen(e, -ev.nx * push + tvx * 0.35 * f * R(), 0.6 + R() * (0.8 + e2 * 0.18) * f + e.layer * 0.4, -ev.nz * push + tvz * 0.35 * f * R(), 2 + e2 * 0.5 * f);
        hit.push(e);
      }
      // bales sat on the ones that went topple off after them
      for (const e of arr) {
        if (e.moved || e.layer === 0) continue;
        const es = e.s + (e.layer % 2) * 0.5;
        for (const h of hit) {
          if (h.layer !== e.layer - 1) continue;
          let ds = es - (h.s + (h.layer % 2) * 0.5); ds -= Math.round(ds / L) * L;
          if (Math.abs(ds) < 0.8) { this.loosen(e, -ev.nx * (0.5 + R()), 0.3, -ev.nz * (0.5 + R()), 1.5); hit.push(e); break; }
        }
      }
    }
    if (!this.active.length) return;
    // loose bales shoved by cars running into them (no force back on the car)
    for (const c of cars) {
      if (c.speed < 1) continue;
      for (const e of this.active) {
        const d = e.dyn, dx = d.p.x - c.pos.x, dz = d.p.z - c.pos.z, r2 = dx * dx + dz * dz;
        if (r2 > 1.6 || Math.abs(d.p.y - c.pos.y) > 1) continue;
        const n = Math.sqrt(r2) || 1, k = (dx * c.vel.x + dz * c.vel.z) / n;   // car closing on the bale
        if (k > 0.5 && d.v.x * dx + d.v.z * dz < k * n) this.loosen(e, c.vel.x * 0.9 + dx / n * 1.2, 0.5 + 0.08 * k + R() * 0.5, c.vel.z * 0.9 + dz / n * 1.2, 1 + k * 0.25);
      }
    }
    let dirty = false;
    for (const e of this.active) {
      const d = e.dyn; if (d.rest > 1) continue;
      dirty = true;
      d.v.y -= G * dt;
      d.p.addScaledVector(d.v, dt);
      // orientation
      const wl = d.w.length();
      if (wl > 1e-4) { _q2.setFromAxisAngle(_v.copy(d.w).divideScalar(wl), wl * dt); d.q.premultiply(_q2); }
      // ground (and the bank behind the wall)
      const l = tr.locate(d.p.x, d.p.z, d.hint, loc); d.hint = l.idx;
      const gy = tr.heightAtST(l.s, l.t, d.p.x, d.p.z);
      // depth of the box below its centre, and the local axis nearest to vertical
      let depth = 0, best = 0, bestDot = 0;
      for (let k = 0; k < 3; k++) { const a = _v.copy(AX[k]).applyQuaternion(d.q).y; depth += Math.abs(a) * HALF[k]; if (Math.abs(a) > Math.abs(bestDot)) { bestDot = a; best = k; } }
      if (d.p.y - depth < gy) {
        d.p.y = gy + depth;
        if (d.v.y < 0) d.v.y = d.v.y < -2.5 ? -d.v.y * 0.18 : 0;    // straw: barely bounces
        const fr = Math.exp(-7 * dt); d.v.x *= fr; d.v.z *= fr; d.w.multiplyScalar(Math.exp(-9 * dt));
        // settle onto the face nearest the ground
        _v.copy(AX[best]).multiplyScalar(Math.sign(bestDot) || 1).applyQuaternion(d.q);
        _q2.setFromUnitVectors(_v, _up); _q.identity().slerp(_q2, Math.min(1, dt * 6)); d.q.premultiply(_q);
        const sp = d.v.lengthSq() + d.w.lengthSq();
        d.rest = sp < 0.04 ? d.rest + dt : 0;
      } else d.v.multiplyScalar(Math.exp(-0.05 * dt));
      // don't let them sink into the outer bank face: slide them back out
      const B = tr.boundaryAt(l.s, l.t >= 0 ? 1 : -1);
      if (Math.abs(l.t) > B + 0.6) {
        const side = l.t >= 0 ? 1 : -1, f = tr.frameAt(l.s, loc), over = Math.abs(l.t) - (B + 0.6);
        d.p.x -= f.rx * side * over; d.p.z -= f.rz * side * over;
        const vn = d.v.x * f.rx * side + d.v.z * f.rz * side; if (vn > 0) { d.v.x -= f.rx * side * vn * 1.2; d.v.z -= f.rz * side * vn * 1.2; }
        d.hint = -1;
      }
      this.write(e, d.p.x, d.p.y, d.p.z, d.q);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
