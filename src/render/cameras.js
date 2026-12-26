// Camera rig: cockpit (with g-force head motion & vibration), roll-hoop, chase, TV trackside, orbit.
import * as THREE from 'three';

export const VIEWS = ['cockpit', 'hoop', 'chase', 'tv', 'heli'];

/** scaffolds for the television cameras; no tree is planted in front of one */
export function tvSpots(track) {
  const out = [];
  for (let s = 40; s < track.length; s += 230) {
    const side = (Math.floor(s / 230) % 2) ? 1 : -1, t = side * (track.edge ? track.boundaryAt(s, side) + 0.6 : track.boundary + 4), p = track.pointAt(s, t, {});
    out.push({ s, pos: new THREE.Vector3(p.x, p.y + (track.edge ? 4 : 6) + (s % 3), p.z) });
  }
  return out;
}

export class CameraRig {
  constructor(camera, track) {
    this.cam = camera; this.track = track; this.view = 'cockpit'; this.prev = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.chasePos = null; this.head = new THREE.Vector3(); this.headV = new THREE.Vector3(); this.t = 0;
    // TV camera positions: on scaffolds around the circuit
    this.tvCams = tvSpots(track);
    this.look = 0;
  }
  setView(v) { this.view = v; this.chasePos = null; }
  next() { this.setView(VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]); }

  update(dt, car, vis, input) {
    const cam = this.cam, q = new THREE.Quaternion(car.q.x, car.q.y, car.q.z, car.q.w), pos = new THREE.Vector3(car.pos.x, car.pos.y, car.pos.z);
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    this.t += dt;
    const lookYaw = input.lookBack ? Math.PI : input.lookL ? 0.9 : input.lookR ? -0.9 : 0;
    this.look += (lookYaw - this.look) * Math.min(1, dt * 10);
    if (this.view === 'cockpit' || this.view === 'hoop') {
      // head as a damped mass in the car: leans against g, buzzes with the engine and road
      const a = car.accBody;
      const target = new THREE.Vector3(-a.x * 0.0028, -a.y * 0.001 + 0, -a.z * 0.0035);
      this.headV.addScaledVector(target.sub(this.head), 55 * dt).multiplyScalar(Math.exp(-9 * dt));
      this.head.addScaledVector(this.headV, dt * 20);
      this.head.clampLength(0, 0.06);
      const buzz = car.engine.running ? 0.0006 * (0.4 + car.engine.load) * (car.rpm / 9000) : 0;
      const rough = Math.min(0.004, car.speed * 0.00004) + (car.wheels.some(w => w.surf && w.surf !== 2) ? 0.006 * Math.min(1, car.speed / 30) : 0);
      const jx = (Math.random() - 0.5) * buzz + (Math.random() - 0.5) * rough, jy = (Math.random() - 0.5) * (buzz + rough);
      const ce = car.def.eye || [0.25, 0.45, 0];
      const eye = this.view === 'cockpit' ? new THREE.Vector3(ce[0], ce[1], ce[2]) : new THREE.Vector3(ce[0] - 0.67, 0.8, 0);
      eye.add(this.head); eye.y += jy; eye.z += jx;
      cam.position.copy(eye.applyQuaternion(q).add(pos));
      // look straight ahead with partial horizon stabilisation (the neck fights roll)
      const yawOnly = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-fwd.z, fwd.x));
      const qq = q.clone().slerp(yawOnly, 0.45);
      const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2 + this.look, 0));
      const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.view === 'cockpit' ? -0.035 : -0.05);
      cam.quaternion.copy(qq).multiply(base).multiply(pitch);
      cam.fov = this.view === 'cockpit' ? 62 : 60;
    } else if (this.view === 'chase') {
      const back = this.look > 1 ? -1 : 1;
      const desired = pos.clone().addScaledVector(fwd, -5.6 * back).add(new THREE.Vector3(0, 1.75, 0));
      if (!this.chasePos) this.chasePos = desired.clone();
      this.chasePos.lerp(desired, 1 - Math.exp(-dt * 7));
      cam.position.copy(this.chasePos);
      const gy = this.track.heightAtST(car.s, car.t, cam.position.x, cam.position.z) + 0.4; if (cam.position.y < gy) cam.position.y = gy;
      cam.lookAt(pos.clone().addScaledVector(fwd, 2.5 * back).add(new THREE.Vector3(0, 0.5, 0)));
      cam.fov = 58;
    } else if (this.view === 'tv') {
      let best = this.tvCams[0], bd = 1e9;
      for (const c of this.tvCams) { let ds = car.s - c.s; const L = this.track.length; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L; const d = Math.abs(ds + 40); if (d < bd) { bd = d; best = c; } }
      cam.position.copy(best.pos);
      const d = best.pos.distanceTo(pos);
      cam.lookAt(pos); cam.fov = Math.max(6, Math.min(50, 2 * Math.atan(9 / d) * 180 / Math.PI));
    } else if (this.view === 'heli') {
      const desired = pos.clone().addScaledVector(fwd, -28).add(new THREE.Vector3(0, 22, 0));
      if (!this.chasePos) this.chasePos = desired.clone();
      this.chasePos.lerp(desired, 1 - Math.exp(-dt * 2));
      cam.position.copy(this.chasePos); cam.lookAt(pos.clone().addScaledVector(fwd, 8)); cam.fov = 50;
    }
    cam.updateProjectionMatrix();
    this.vel.subVectors(cam.position, this.prev).divideScalar(Math.max(dt, 1e-3)); this.prev.copy(cam.position);
    if (this.vel.length() > 200) this.vel.set(0, 0, 0);
  }
}
