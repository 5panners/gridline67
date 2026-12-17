// World: fixed-step integration of all cars, car-to-car contact, slipstream, timing & race control.
import { V3, clamp } from './vec.js';
import { Car } from './car.js';
import { AIDriver } from './ai.js';

export const DT = 1 / 1000;

// four circles along a car's centreline (nose, front axle, middle, rear axle) for car-to-car contact; y holds the radius
const RAD = [0.32, 0.78, 0.45, 0.85];
function carCircles(c) {
  const r = c._cpts || (c._cpts = [new V3(), new V3(), new V3(), new V3()]);
  const fx = 1 - 2 * (c.q.y * c.q.y + c.q.z * c.q.z), fz = 2 * (c.q.x * c.q.z - c.q.w * c.q.y);
  r[0].set(c.pos.x + fx * 1.7, RAD[0], c.pos.z + fz * 1.7); r[1].set(c.pos.x + fx * c.a, RAD[1], c.pos.z + fz * c.a);
  r[2].set(c.pos.x, RAD[2], c.pos.z); r[3].set(c.pos.x - fx * c.b, RAD[3], c.pos.z - fz * c.b);
  return r;
}

export class World {
  constructor(track, opts = {}) {
    this.track = track;
    const w = track.def.weather;
    const T = w.airTemp + 273.15;
    this.env = {
      airTemp: w.airTemp, trackTemp: w.trackTemp,
      airDensity: (w.pressure * 100) / (287.05 * T) * (1 - 0.378 * w.humidity * 0.026),
      windX: Math.cos(w.windDir) * w.windSpeed, windZ: Math.sin(w.windDir) * w.windSpeed,
    };
    this.cars = []; this.drivers = [];
    this.time = 0; this.acc = 0; this.stepCount = 0;
    this.mode = opts.mode || 'practice';
    this.raceLaps = opts.laps || 3;
    this.raceState = 'running'; this.raceClock = 0; this.finishOrder = [];
    this.events = [];
  }

  addCar(def, opts = {}) {
    const car = new Car(def, this.track, Object.assign({ id: this.cars.length }, opts));
    car.timing = { lap: 0, lapStart: null, sectorStart: 0, sector: 0, sectors: [null, null, null], last: null, best: null, bestSectors: [null, null, null], lastS: null, laps: [], finished: false, totalDist: 0 };
    this.cars.push(car);
    if (opts.ai) this.drivers.push(new AIDriver(car, this.track, opts.ai));
    return car;
  }

  // advance real time; returns number of physics steps taken
  advance(realDt, maxSteps = 80) {
    this.acc += Math.min(realDt, 0.1);
    let n = 0;
    while (this.acc >= DT && n < maxSteps) { this.step(DT); this.acc -= DT; n++; }
    if (n >= maxSteps) this.acc = 0;
    return n;
  }

  step(dt) {
    this.time += dt; this.stepCount++;
    if (this.raceState === 'countdown') {
      this.raceClock -= dt;
      if (this.raceClock <= 0) { this.raceState = 'running'; this.raceStart = this.time; this.events.push({ type: 'start' }); for (const c of this.cars) { c.timing.lapStart = this.time; } this.scheduleFailures(); }
    }
    if ((this.stepCount & 3) === 0) for (const d of this.drivers) d.update(dt * 4, this);
    if ((this.stepCount % 20) === 0) this.updateSlipstream();
    for (const c of this.cars) c.step(dt, this.env);
    if (this.cars.length > 1) this.collide(dt);
    for (const c of this.cars) this.timing(c);
  }

  updateSlipstream() {
    for (const a of this.cars) {
      let best = 0;
      for (const b of this.cars) {
        if (a === b) continue;
        let ds = b.s - a.s; const L = this.track.length;
        if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
        if (ds < 2 || ds > 70) continue;
        const lat = Math.abs(b.t - a.t);
        if (lat > 3.5) continue;
        const f = (1 - (ds - 2) / 68) * (1 - lat / 3.5);
        best = Math.max(best, 0.34 * f);
      }
      a.slipstream += (best - a.slipstream) * 0.2;
    }
  }

  collide(dt) {
    const cars = this.cars;
    const pts = carCircles;
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const A = cars[i], B = cars[j];
      const dxc = A.pos.x - B.pos.x, dzc = A.pos.z - B.pos.z;
      if (dxc * dxc + dzc * dzc > 36) continue;
      const pa = pts(A), pb = pts(B);
      for (const p of pa) for (const r of pb) {
        const dx = p.x - r.x, dz = p.z - r.z, dist = Math.hypot(dx, dz), minD = p.y + r.y;
        if (dist >= minD || dist < 1e-6) continue;
        const nx = dx / dist, nz = dz / dist, pen = minD - dist;
        // contact point
        const cx = r.x + nx * r.y, cz = r.z + nz * r.y;
        const rax = cx - A.pos.x, raz = cz - A.pos.z, rbx = cx - B.pos.x, rbz = cz - B.pos.z;
        const wa = -A.w.y, wb = -B.w.y; // world yaw rate (about +y, sign per body frame)
        // velocity at contact (planar): v + w x r with w about y: (w*rz?, ...) using w_world_y = A.w.y approx
        const vax = A.vel.x + A.w.y * raz, vaz = A.vel.z - A.w.y * rax;
        const vbx = B.vel.x + B.w.y * rbz, vbz = B.vel.z - B.w.y * rbx;
        const rvx = vax - vbx, rvz = vaz - vbz;
        const vn = rvx * nx + rvz * nz;
        const ma = A.totalMass, mb = B.totalMass, Ia = A.def.inertia.yaw, Ib = B.def.inertia.yaw;
        const ca = rax * nz - raz * nx, cb = rbx * nz - rbz * nx;
        const k = 1 / ma + 1 / mb + ca * ca / Ia + cb * cb / Ib;
        let jn = 0;
        if (vn < 0) jn = -(1 + 0.25) * vn / k;
        jn += pen * 400 * dt * 60 / k * 0.02;
        // friction
        const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz;
        const jt = clamp(-vt / k, -0.3 * jn, 0.3 * jn);
        const Jx = nx * jn + tx * jt, Jz = nz * jn + tz * jt;
        A.vel.x += Jx / ma; A.vel.z += Jz / ma; B.vel.x -= Jx / mb; B.vel.z -= Jz / mb;
        A.w.y += (rax * Jz - raz * Jx) * -1 / Ia * 1; B.w.y -= (rbx * Jz - rbz * Jx) * -1 / Ib;
        A.collisionImpulse += jn; B.collisionImpulse += jn;
        // positional separation
        const sep = pen * 0.5;
        A.pos.x += nx * sep * mb / (ma + mb); A.pos.z += nz * sep * mb / (ma + mb);
        B.pos.x -= nx * sep * ma / (ma + mb); B.pos.z -= nz * sep * ma / (ma + mb);
      }
    }
  }

  timing(c) {
    const T = c.timing, L = this.track.length, s = c.s;
    if (T.lastS === null) { T.lastS = s; T.totalDist = s > L / 2 ? s - L : s; return; }
    let ds = s - T.lastS; if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
    T.totalDist += ds;
    if (c.failAt != null && T.totalDist >= c.failAt) { c.failAt = null; c.failEngine(c.failKind); this.events.push({ type: 'failure', car: c, kind: c.failKind }); }
    const sec = this.track.sectorS;
    // sector splits
    for (let k = 0; k < 2; k++) {
      if (T.lastS < sec[k] && s >= sec[k] && ds > 0 && T.lapStart !== null) {
        const t = this.time - T.sectorStart; T.sectors[k] = t; T.sectorStart = this.time; T.sector = k + 1;
        if (T.bestSectors[k] === null || t < T.bestSectors[k]) T.bestSectors[k] = t;
      }
    }
    if (T.lastS > L - 200 && s < 200 && ds > 0) {
      if (T.lapStart !== null && this.raceState === 'running') {
        const lt = this.time - T.lapStart;
        T.sectors[2] = this.time - T.sectorStart;
        if (T.lap > 0) {
          T.last = lt; T.laps.push(lt);
          if (T.bestSectors[2] === null || T.sectors[2] < T.bestSectors[2]) T.bestSectors[2] = T.sectors[2];
          if (T.best === null || lt < T.best) { T.best = lt; this.events.push({ type: 'best', car: c, time: lt }); }
          this.events.push({ type: 'lap', car: c, time: lt });
        }
        T.lap++;
        // the winner takes the flag after the full distance; after that, everyone takes it next time past the line
        if (this.mode === 'race' && !T.finished && (T.lap > this.raceLaps || this.finishOrder.length > 0)) { T.finished = true; T.finishTime = this.time; this.finishOrder.push(c); this.events.push({ type: 'finish', car: c }); }
      } else if (this.raceState === 'running') { T.lap = 1; }
      T.lapStart = this.time; T.sectorStart = this.time; T.sector = 0;
    }
    T.lastS = s;
  }

  // Reliability: each bot has failRate (0..1) chance of a terminal engine failure somewhere in the race, at a random
  // point of the distance (seizure or blow-up, roughly half each).
  scheduleFailures() {
    if (this.mode !== 'race' || !(this.failRate > 0)) return;
    const dist = this.raceLaps * this.track.length;
    for (const d of this.drivers) {
      if (Math.random() >= this.failRate) continue;
      d.car.failAt = dist * (0.04 + 0.94 * Math.random()); d.car.failKind = Math.random() < 0.5 ? 'seize' : 'blow';
    }
  }

  standings() {
    return this.cars.slice().sort((a, b) => {
      // classified as racing is: laps completed, then who crossed the line first (finished) or who is further round
      const A = a.timing, B = b.timing, la = A.laps.length, lb = B.laps.length;
      if (A.finished && B.finished) return lb - la || A.finishTime - B.finishTime;
      if (A.finished !== B.finished && la === lb) return A.finished ? -1 : 1;
      if (A.finished || B.finished) return lb - la;
      return B.totalDist - A.totalDist;
    });
  }
}
