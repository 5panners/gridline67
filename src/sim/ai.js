// AI driver: follows the computed racing line using pure-pursuit steering, a grip/power-limited
// speed profile, and driver-like traction & lock-up feel. Uses the same physics as the player.
import { clamp } from './vec.js';

const G = 9.81;

export class AIDriver {
  constructor(car, track, opts = {}) {
    this.car = car; this.track = track;
    this.skill = opts.skill ?? 0.97;          // fraction of the limit the driver commits to
    this.aggression = opts.aggression ?? 0.5;
    this.lineBias = opts.lineBias ?? 0;       // lateral preference (m) for variety & overtaking
    this.steerI = 0; this.prevErr = 0; this.lastShift = 0;
    this.overtake = 0; this.tc = 1; this.bc = 1; this.followSpeed = null;
    this.seedTrim = opts.trim || null;
    this.buildProfile();
  }

  buildProfile() {
    const tr = this.track, L = tr.line, m = L.m, car = this.car, d = car.def;
    const M = car.totalMass, mu = d.tyres.model.muy * 0.86 * this.skill;
    const rho = 1.18, cd = d.aero.CdA;
    const Pmax = 296000 * d.gearbox.efficiency; // ~ peak power at wheels
    const v = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const k = Math.abs(L.k[i]) + 1e-5;
      v[i] = Math.min(Math.sqrt(mu * G / k), 95);
    }
    const ds = L.st;
    for (let pass = 0; pass < 2; pass++) {
      // backward (braking)
      for (let j = 2 * m; j >= 0; j--) {
        const i = j % m, n = (i + 1) % m;
        const vn = v[n];
        const lat = vn * vn * Math.abs(L.k[i]);
        const avail = Math.sqrt(Math.max(0, (mu * G) ** 2 - lat * lat));
        const a = avail * 0.92 + 0.5 * rho * cd * vn * vn / M;
        v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * a * ds));
      }
      // forward (traction/power)
      for (let j = 0; j <= 2 * m; j++) {
        const i = j % m, n = (i + 1) % m;
        const vi = Math.max(v[i], 5);
        const lat = vi * vi * Math.abs(L.k[i]);
        const avail = Math.sqrt(Math.max(0, (mu * G * 0.62) ** 2 - lat * lat));
        const a = Math.max(0, Math.min(avail, Pmax / (M * vi)) - 0.5 * rho * cd * vi * vi / M);
        v[n] = Math.min(v[n], Math.sqrt(vi * vi + 2 * a * ds));
      }
    }
    this.vProf = v;
    if (!this.trim) {
      // learned per-section confidence (20 m bins); can be seeded from pre-trained data
      const nb = Math.ceil(tr.length / 20);
      this.trim = new Float32Array(nb).fill(1);
      const seed = this.seedTrim;
      if (seed && seed.length === nb) this.trim.set(seed);
    }
  }

  // Learn: back off where we ran wide/slid, creep back up where we were tidy
  learn(dt) {
    const car = this.car, tr = this.track;
    const nb = this.trim.length, b = Math.floor(tr.wrapS(car.s) / 20) % nb;
    const err = Math.abs(car.t - (tr.lineOffset(car.s) + this.lineBias));
    const W = car.wheels;
    const slide = Math.max(Math.abs(W[0].st.tanA), Math.abs(W[2].st.tanA));
    if ((err > 2.2 || slide > 0.17) && car.speed > 15) {
      if (this.lastPenal !== b) {
        this.lastPenal = b;
        for (let k = 1; k <= 9; k++) { const j = (b - k + nb) % nb; this.trim[j] = Math.max(0.8, this.trim[j] - 0.012 * (1 - k / 12)); }
      }
    } else if (err < 1.0 && slide < 0.1) {
      this.trim[b] = Math.min(1.03, this.trim[b] + dt * 0.0015);
    }
  }

  targetSpeed(s) {
    const L = this.track.line, f = this.track.wrapS(s) / L.st, i = Math.floor(f) % L.m, j = (i + 1) % L.m, u = f - Math.floor(f);
    const nb = this.trim.length, b = Math.floor(this.track.wrapS(s) / 20) % nb;
    return (this.vProf[i] + (this.vProf[j] - this.vProf[i]) * u) * this.trim[b];
  }

  // Marshals push a stranded car back onto the circuit (AI only)
  recover(dt, world) {
    const car = this.car, tr = this.track;
    const stuck = (car.speed < 3 && (!world || world.raceState === 'running')) || Math.abs(car.t) > tr.boundaryAt(car.s, Math.sign(car.t) || 1) + 2 || car.q.rotate({ x: 0, y: 1, z: 0 }, {}).y < 0.3;
    this.stuckT = stuck ? (this.stuckT || 0) + dt : 0;
    if (!car.engine.running) car.ctrl.starter = true; else car.ctrl.starter = false;
    if (this.stuckT > 3) {
      this.stuckT = 0;
      car.place(car.s - 30, tr.lineOffset(car.s - 30), 0);
      this.tc = 0.3;
    }
  }

  // Racecraft: look for cars ahead/alongside, pick a side to pass or tuck in behind
  traffic(dt, world, v) {
    this.followSpeed = null;
    let want = 0;
    if (!world || world.cars.length < 2) { this.overtake *= 0.98; return; }
    const me = this.car, tr = this.track, L = tr.length;
    const myT = me.t;
    let kAhead = 0; for (let d = 30; d <= 120; d += 30) { const k = tr.lineK(me.s + d); if (Math.abs(k) > 0.004) { kAhead = Math.sign(k); break; } }
    for (const o of world.cars) {
      if (o === me) continue;
      let ds = o.s - me.s; if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
      const lat = o.t - myT;
      if (ds > -6 && ds < 6 && Math.abs(lat) < 3.2) {
        // alongside: hold our side
        want += lat > 0 ? -1.6 : 1.6;
        // into a corner side by side, the car on the outside gives way (unless clearly ahead)
        if (kAhead !== 0 && Math.sign(lat) === kAhead && ds > -3) this.followSpeed = Math.min(this.followSpeed ?? 1e9, v * 0.9);
      } else if (ds >= 6 && ds < 45 && Math.abs(lat) < 2.6) {
        const closing = v - Math.max(0, o.vfw || 0);
        if (closing > -1) {
          const myLine = tr.lineOffset(me.s + 30);
          // pass on the side with more room, if fast enough; otherwise follow
          const roomL = (o.t + tr.half), roomR = (tr.half - o.t);
          const side = roomR > roomL ? 1 : -1;
          if (closing > 3 && Math.max(roomL, roomR) > 3.6 && this.aggression > 0.2) {
            want += (o.t + side * 3.0) - (myLine + this.lineBias);
          } else {
            const tgap = ds / Math.max(v, 5);
            if (tgap < 0.9) this.followSpeed = Math.max(0, (o.vfw || 0) - (0.9 - tgap) * 6);
          }
        }
      }
    }
    want = clamp(want, -tr.half * 1.4, tr.half * 1.4);
    this.overtake += (want - this.overtake) * Math.min(1, dt * 1.6);
  }

  // Engine gone: dip the clutch (after a moment's reaction, so a seizure locks the rears first), coast off the
  // racing line to the nearer edge, then park on the verge with the brake on. No recovery, no learning.
  retire(dt) {
    const car = this.car, tr = this.track, c = car.ctrl, v = Math.max(0, car.vfw || 0);
    this.outT = (this.outT || 0) + dt;
    if (this.side == null) {
      // pull off on the inside of a corner coming up (running wide at speed ends in the bales), else the nearer side
      let kMax = 0; const f = this._f || (this._f = {});
      for (let ds = 0; ds <= 250; ds += 10) { const k = tr.frameAt(car.s + ds, f).k; if (Math.abs(k) > Math.abs(kMax)) kMax = k; }
      this.side = Math.abs(kMax) > 1 / 400 ? Math.sign(kMax) : (car.t || tr.lineOffset(car.s)) >= 0 ? 1 : -1;
    }
    // ease across to the edge (2 m of offset per look-ahead), never a sudden swerve at speed
    const want = this.side * (tr.half + 0.9), aim = car.t + clamp(want - car.t, -2, 2);
    const p = tr.pointAt(car.s + 8 + v * 0.6, aim, this._p || (this._p = {}));
    const qb = car.q, fx = 1 - 2 * (qb.y * qb.y + qb.z * qb.z), fz = 2 * (qb.x * qb.z - qb.w * qb.y);
    let ang = Math.atan2(p.z - car.pos.z, p.x - car.pos.x) - Math.atan2(fz, fx);
    while (ang > Math.PI) ang -= 2 * Math.PI; while (ang < -Math.PI) ang += 2 * Math.PI;
    const kappa = 2 * Math.sin(ang) / Math.max(1, Math.hypot(p.x - car.pos.x, p.z - car.pos.z));
    c.steer = v > 0.5 ? clamp(Math.atan(kappa * car.def.wheelbase) / (car.def.steering.maxAngle * Math.PI / 180), -1, 1) : 0;
    c.throttle = 0; c.starter = false;
    if (this.react == null) this.react = 0.12 + Math.random() * 0.33;   // how quickly the clutch goes in (a seizure spins a slow one)
    c.clutch = this.outT > this.react ? 1 : 0;
    const off = this.side * car.t > tr.half - 0.2;          // wheels over the edge on its side
    // still slow for the corners ahead, otherwise coast (it must get off the road under its own momentum)
    const vt = this.targetSpeed(car.s + v * 0.12 + 15), corner = v > vt ? clamp((v - vt) * 0.16, 0, 0.9) : 0;
    c.brake = off ? (v < 2 ? 1 : 0.35) : this.outT < 0.8 ? 0 : v < 7 ? 0 : Math.max(corner, v > 25 ? 0.22 : 0.06);
    // stopped short on the road: the marshals push it onto the verge
    if (!off && v < 1.5 && this.outT > 1.5) {
      c.brake = 0; c.steer = 0;
      const f = tr.frameAt(car.s, this._f || (this._f = {})), rx = f.rx * this.side, rz = f.rz * this.side;
      car.pos.x += rx * dt; car.pos.z += rz * dt;      // ~1 m/s sideways
    }
  }

  update(dt, world) {
    const car = this.car, tr = this.track, c = car.ctrl;
    if (car.mech.failed) { this.retire(dt); return; }
    const v = Math.max(0, car.vfw || 0);
    const s = car.s;
    // --- steering (pure pursuit on racing line + lateral bias)
    const Ld = 7 + v * 0.42;
    const sT = s + Ld;
    this.traffic(dt, world, v);
    let off = tr.lineOffset(sT) + this.lineBias + this.overtake;
    // off the grid: hold our lane, then filter onto the racing line before the braking zone for Copse
    let startPhase = 0;
    if (this.gridT != null) {
      const L = tr.length, ahead = s > L / 2 ? s - L : s, u = clamp((ahead - 15) / 110, 0, 1), w = u * u * (3 - 2 * u);
      off = (this.gridT + this.overtake * 0.5) * (1 - w) + off * w;
      startPhase = 1 - clamp((ahead - 150) / 300, 0, 1);
      if (ahead > 450) this.gridT = null;
    }
    // corridor: never steer into the lane of a car alongside
    if (world && world.cars.length > 1) {
      let lo = -1e9, hi = 1e9; const L = tr.length;
      for (const o of world.cars) {
        if (o === car) continue;
        let ds = o.s - s; if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
        if (ds > -7 && ds < 7 && Math.abs(o.t - car.t) < 4.5) { if (o.t > car.t) hi = Math.min(hi, o.t - 2.7); else lo = Math.max(lo, o.t + 2.7); }
      }
      off = lo > hi ? (lo + hi) / 2 : clamp(off, lo, hi);
    }
    const lim = tr.half - 1.1;
    const p = tr.pointAt(sT, clamp(off, -lim, lim), this._p || (this._p = {}));
    const dx = p.x - car.pos.x, dz = p.z - car.pos.z;
    // to body frame
    const qb = car.q; const fx = 1 - 2 * (qb.y * qb.y + qb.z * qb.z), fz = 2 * (qb.x * qb.z - qb.w * qb.y);
    const heading = Math.atan2(fz, fx);
    let ang = Math.atan2(dz, dx) - heading;
    while (ang > Math.PI) ang -= 2 * Math.PI; while (ang < -Math.PI) ang += 2 * Math.PI;
    const dist = Math.hypot(dx, dz);
    const kappa = 2 * Math.sin(ang) / Math.max(dist, 1);
    const wb = car.def.wheelbase;
    let delta = Math.atan(kappa * wb * 1.0);
    // yaw-rate damping & slip-angle compensation (catch slides)
    const yawRate = -car.w.y; // body y is up; positive heading change (right) is negative w.y
    const expected = v * kappa;
    delta += (expected - yawRate) * 0.035;
    const maxA = car.def.steering.maxAngle * Math.PI / 180;
    // "feel" for the front limit: don't wind on lock beyond peak front slip angle
    const W0 = car.wheels;
    const aF = (W0[0].st.tanA + W0[1].st.tanA) / 2;
    const apk = car.def.tyres.model.alphaPk * 1.05;
    if (Math.abs(aF) > apk && Math.sign(delta) === -Math.sign(aF)) {
      this.steerTrim = Math.max(0.45, (this.steerTrim ?? 1) - dt * 4 * (Math.abs(aF) - apk) / apk);
    } else this.steerTrim = Math.min(1, (this.steerTrim ?? 1) + dt * 2);
    const want = clamp(delta / maxA, -1, 1);
    const fwdSlip = Math.abs(W0[0].st.kappa) < 0.3;
    c.steer = Math.abs(want) > 0.12 && fwdSlip ? want * this.steerTrim : want;
    this.recover(dt, world);
    if (this.learning !== false) this.learn(dt);

    // --- speed control
    const look = s + v * 0.12;
    let vt = this.targetSpeed(look);
    if (startPhase > 0) vt *= 1 - 0.022 * (this.gridRank || 0) * startPhase; // the field strings out into Copse
    if (this.followSpeed !== null) vt = Math.min(vt, this.followSpeed);
    if (world && world.raceState === 'grid') vt = 0;
    const err = vt - v;
    const W = car.wheels;
    // slip judged against max(v, 6 m/s): at launch speeds the slip *ratio* is meaningless
    const rearSlip = v > 8 ? Math.max(W[2].st.kappa, W[3].st.kappa) : Math.max(W[2].st.vsx, W[3].st.vsx) / 8;
    const frontLock = Math.min(W[0].st.kappa, W[1].st.kappa);
    let thr = 0, brk = 0;
    if (err > -0.3) thr = clamp(0.4 + err * 0.5, 0, 1);
    else brk = clamp((-err - 0.3) * 0.16, 0, 0.92);
    // driver "feel": a learned traction limit (eases off on wheelspin, feeds back in progressively)
    const ra = Math.max(Math.abs(W[2].st.tanA), Math.abs(W[3].st.tanA));
    const slipExcess = Math.max(rearSlip - 0.09, 0) * 7 + Math.max(ra - 0.085, 0) * 6;
    if (slipExcess > 0) this.tc = Math.max(0.05, this.tc - slipExcess * dt * 12);
    else this.tc = Math.min(1, this.tc + dt * 1.2);
    thr = Math.min(thr, this.tc);
    // friction circle: throttle authority shrinks with lateral load; squeeze it on progressively
    const ayg = Math.abs(car.accBody.z) / G;
    thr = Math.min(thr, clamp(1.35 - ayg * 1.0, 0.12, 1));
    const prev = this.thrPrev ?? 0;
    thr = Math.min(thr, prev + dt * 2.2);
    this.thrPrev = thr;
    if (frontLock < -0.10) this.bc = Math.max(0.3, this.bc - dt * 6); else this.bc = Math.min(1, this.bc + dt * 2);
    brk *= this.bc;
    c.throttle = thr; c.brake = brk; c.clutch = 0;
    if (world && world.raceState === 'running' && this.reaction > 0 && world.raceStart != null && world.time - world.raceStart < this.reaction) {
      c.clutch = 1; c.brake = 0; c.throttle = car.rpm < 7600 ? 0.55 : 0.08; this.thrPrev = 0.7; return; // reaction to the flag
    }
    if (world && world.raceState === 'countdown') {
      // on the grid: clutch in, foot on the brake, holding the revs up for the flag
      c.clutch = 1; c.brake = 0.5; c.throttle = car.rpm < 7600 - this.lineBias * 300 ? 0.55 : 0.08; c.steer = 0; this.thrPrev = 0.7;
      this.gridT = car.t;
      if (this.gridRank == null) {
        let r = 0; for (const o of world.cars) if (o !== car && o.timing.totalDist + o.s * 0 > -1 && ((o.s - car.s + tr.length * 1.5) % tr.length) - tr.length / 2 > 0.5) r++;
        this.gridRank = r; this.reaction = 0.12 + ((this.skill * 7919 + r * 0.37) % 1) * 0.45;
      }
      return;
    }

    // --- gears (chosen from road speed, not engine speed, so lock-ups/wheelspin don't fool it)
    this.lastShift += dt;
    const gear = car.targetGear, max = car.def.gearbox.ratios.length - 1;
    const Rr = car.wheels[2].R;
    const rpmIn = (g) => Math.max(v, 0) / Rr * car.gearRatio(g) * 60 / (2 * Math.PI);
    if (car.shiftT <= 0 && this.lastShift > 0.3) {
      const k = (car.def.engine.redline || 9500) / 9500;   // shift points scale with each engine's redline
      if (gear === 1 && (!world || world.raceState === 'running' || world.raceState === undefined)) { car.shiftUp(); this.lastShift = 0; }
      else if (gear >= 2 && gear < max && rpmIn(gear) > 9500 * k && thr > 0.3) { car.shiftUp(); this.lastShift = 0; }
      else if (gear > 2 && rpmIn(gear - 1) < 9000 * k && rpmIn(gear) < 7400 * k) { car.shiftDown(); this.lastShift = 0; }
    }
  }
}
