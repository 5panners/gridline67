// AI driver: follows the computed racing line using pure-pursuit steering, a grip/power-limited
// speed profile, and driver-like traction & lock-up feel. Uses the same physics as the player.
import { clamp } from './vec.js';

const G = 9.81;

// Tunable driving parameters (live in the bot diagnostics panel, J). [key, label, min, max, step, default, help, rebuild]
// `rebuild` ones feed the speed profile, which is recomputed when they change.
const COOL_SPEED = 22, COOL_DECEL = 1.2;   // cool-down lap after the flag: ~50 mph, eased into at ~0.12 g
export const AI_PARAMS = [
  ['skill', 'Commitment', 0.8, 1.05, 0.005, 0.97, 'Fraction of the grip limit the driver plans to use', true],
  ['gripUse', 'Cornering grip used', 0.6, 1.0, 0.01, 0.86, 'Share of the tyre\'s peak grip allowed mid-corner', true],
  ['brakeUse', 'Braking grip used', 0.5, 1.0, 0.01, 0.92, 'How hard it plans to brake (share of the grip left over)', true],
  ['driveUse', 'Traction out of corners', 0.3, 0.9, 0.01, 0.62, 'Grip it plans to put down accelerating out', true],
  ['speedLook', 'Speed look-ahead (s)', 0, 0.5, 0.01, 0.12, 'How far ahead (in time) it reads the target speed', false],
  ['thrGain', 'Throttle gain', 0.1, 1.5, 0.05, 0.5, 'Throttle per m/s below target', false],
  ['brkGain', 'Brake gain', 0.04, 0.4, 0.01, 0.16, 'Brake per m/s over target', false],
  ['thrRamp', 'Throttle squeeze (/s)', 0.5, 6, 0.1, 2.2, 'How fast it feeds the throttle in', false],
  ['slipLimit', 'Wheelspin allowed', 0.03, 0.2, 0.005, 0.09, 'Rear slip ratio before it lifts', false],
  ['lookBase', 'Steering look-ahead (m)', 2, 16, 0.5, 7, 'Pure-pursuit distance at rest', false],
  ['lookGain', 'Look-ahead per m/s (s)', 0.1, 0.8, 0.01, 0.42, 'Extra pursuit distance with speed', false],
  ['yawDamp', 'Yaw damping', 0, 0.1, 0.002, 0.035, 'Counter-steer against unwanted yaw (catches slides)', false],
  ['followGap', 'Following gap (s)', 0.3, 2, 0.05, 0.9, 'Gap it keeps behind a car it can\'t pass', false],
  ['stopDecel', 'Stopping check: braking (m/s²)', 3, 10, 0.1, 6.5, 'Braking it counts on when closing on a slower car (lower = more cautious)', false],
  ['stopGap', 'Stopping check: gap kept (m)', 0, 15, 0.5, 5, 'Distance it still wants once down to the other car\'s speed', false],
  ['stopTime', 'Stopping check: reaction (s)', 0, 1, 0.05, 0.25, 'Extra time kept spare at its own speed', false],
  ['passClosing', 'Pass if closing by (m/s)', 0, 10, 0.5, 3, 'Speed advantage needed to try a pass', false],
  ['passWidth', 'Passing offset (m)', 2, 5, 0.1, 3, 'How far beside the other car it aims', false],
  ['aggression', 'Aggression', 0, 1, 0.05, 0.5, 'Below 0.2 it never attempts a pass', false],
  ['lineBias', 'Line bias (m)', -3, 3, 0.1, 0, 'Lateral preference off the racing line (+ = right)', false],
];
export const AI_DEFAULTS = Object.fromEntries(AI_PARAMS.map(p => [p[0], p[5]]));

export class AIDriver {
  constructor(car, track, opts = {}) {
    this.car = car; this.track = track;
    this.p = Object.assign({}, AI_DEFAULTS);
    for (const k in AI_DEFAULTS) if (opts[k] != null) this.p[k] = opts[k];
    this.base = Object.assign({}, this.p);     // this driver's own settings, for "reset"
    this.diag = null;                         // filled every tick while the diagnostics view watches this driver
    this.steerI = 0; this.prevErr = 0; this.lastShift = 0;
    this.overtake = 0; this.tc = 1; this.bc = 1; this.followSpeed = null;
    this.seedTrim = opts.trim || null;
    const O = opts.craft || {}, road = !!track.edge;      // driving style switches; a narrow road circuit has them all on
    this.pathCtl = O.path ?? road; this.queueing = O.queue ?? road; this.opener = O.open ?? road; this.stopCheck = this.stopBase = O.stop ?? road; this.mergeLen = O.merge ?? (road ? 300 : 110); this.openLen = O.openLen ?? (road ? 2300 : 450);
    this.plans = O.plan ?? false; this.block = 0; this.passT = 0;
    this.buildProfile();
  }

  get skill() { return this.p.skill; } set skill(v) { this.p.skill = v; }
  get aggression() { return this.p.aggression; } set aggression(v) { this.p.aggression = v; }
  get lineBias() { return this.p.lineBias; } set lineBias(v) { this.p.lineBias = v; }
  /** change tunables; recomputes the speed profile when a planning one changed */
  setParams(o) {
    let rb = false;
    for (const [k, , , , , , , r] of AI_PARAMS) if (o[k] != null && o[k] !== this.p[k]) { this.p[k] = o[k]; rb = rb || r; }
    if (rb) this.buildProfile();
  }
  resetLearning() { this.trim.fill(1); }

  buildProfile() { this.vProf = this.profile(this.p.gripUse); }

  /** speed plan for the whole lap at a given share of the tyres' grip */
  profile(gripUse) {
    const tr = this.track, L = tr.line, m = L.m, car = this.car, d = car.def;
    const P = this.p, M = car.totalMass, mu = d.tyres.model.muy * gripUse * this.skill;
    const rho = 1.18, cd = d.aero.CdA;
    const Pmax = 296000 * d.gearbox.efficiency; // ~ peak power at wheels
    const v = new Float64Array(m), hill = tr.hills ? tr.hills() : null;
    for (let i = 0; i < m; i++) {
      const k = Math.abs(L.k[i]) + 1e-5;
      // hills (surveyed circuits): a dip presses the car into the road, a crest lifts it
      v[i] = Math.min(hill ? Math.sqrt((mu + hill.camber[i]) * G / Math.max(k - mu * hill.kv[i], 1e-5)) : Math.sqrt(mu * G / k), 95);
    }
    const ds = L.st;
    for (let pass = 0; pass < 2; pass++) {
      // backward (braking)
      for (let j = 2 * m; j >= 0; j--) {
        const i = j % m, n = (i + 1) % m;
        const vn = v[n];
        const lat = vn * vn * Math.abs(L.k[i]);
        const avail = Math.sqrt(Math.max(0, (mu * (hill ? Math.max(3, G + vn * vn * hill.kv[i]) : G)) ** 2 - lat * lat));
        const a = Math.max(1, avail * P.brakeUse + 0.5 * rho * cd * vn * vn / M + (hill ? G * hill.g[i] : 0));
        v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * a * ds));
      }
      // forward (traction/power)
      for (let j = 0; j <= 2 * m; j++) {
        const i = j % m, n = (i + 1) % m;
        const vi = Math.max(v[i], 5);
        const lat = vi * vi * Math.abs(L.k[i]);
        const avail = Math.sqrt(Math.max(0, (mu * G * P.driveUse) ** 2 - lat * lat));
        const a = Math.max(0, Math.min(avail, Pmax / (M * vi)) - 0.5 * rho * cd * vi * vi / M - (hill ? G * hill.g[i] : 0));
        v[n] = Math.min(v[n], Math.sqrt(vi * vi + 2 * a * ds));
      }
    }
    if (!this.trim) {
      // learned per-section confidence (20 m bins); can be seeded from pre-trained data
      const nb = Math.ceil(tr.length / 20);
      this.trim = new Float32Array(nb).fill(1);
      const seed = this.seedTrim;
      if (seed && seed.length === nb) this.trim.set(seed);
    }
    return v;
  }

  /** seconds the plan takes over each of n equal parts of the lap (sim/levels.js) */
  planTimes(v, n) {
    const L = this.track.line, out = new Float64Array(n), nb = this.trim.length;
    for (let i = 0; i < L.m; i++) { const s = i * L.st, b = Math.floor(s / 20) % nb; out[Math.min(n - 1, Math.floor(s / this.track.length * n))] += L.st / Math.max(3, v[i] * this.trim[b]); }
    return out;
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
    this.followSpeed = null; let near = 1e9;
    const P = this.p, D = this.diag; if (D) { D.rel.length = 0; D.stop = null; }
    let want = 0;
    if (!world || world.cars.length < 2) { this.overtake *= 0.98; return; }
    const me = this.car, tr = this.track, L = tr.length;
    const myT = me.t;
    let kAhead = 0; for (let d = 30; d <= 120; d += 30) { const k = tr.lineK(me.s + d); if (Math.abs(k) > 0.004) { kAhead = Math.sign(k); break; } }
    // a pass is planned: after being held up for a while, pull out of the slipstream on a straight, for the inside of the next corner
    let straight = false, inside = 0;
    if (this.plans) {
      straight = !this.opening && v > 30; for (let d = 0; d <= v * 2.2 && straight; d += 25) if (Math.abs(tr.lineK(me.s + d)) > 1 / 500) straight = false;
      if (straight) for (let d = 50; d <= 700; d += 25) { const k = tr.lineK(me.s + d); if (Math.abs(k) > 1 / 400) { inside = Math.sign(k); break; } }
      if (this.passT > 0) { this.passT -= dt; const q = this.passCar ? ((this.passCar.s - me.s + 1.5 * L) % L) - L / 2 : 99; if ((!straight && q > 12) || q < -7) this.passT = 0; } if (this.passT <= 0) this.passCar = null;
      this.block = Math.max(0, this.block - dt * 0.3);
    }
    for (const o of world.cars) {
      if (o === me) continue;
      let ds = o.s - me.s; if (ds < -L / 2) ds += L; if (ds > L / 2) ds -= L;
      const lat = o.t - myT;
      if (ds > 0 && Math.abs(lat) < 2.4) near = Math.min(near, ds);
      // stopping distance: whatever else it is doing (even lining up a pass), never be faster than the speed from which
      // it could still brake to the other car's speed in the gap there is (a few metres plus a quarter second kept spare)
      if (ds > 4 && ds < 230 && Math.abs(lat) < (o === this.passCar ? 1.3 : 2.2)) {   // 230 m: what it takes to slow from flat out to a queue
        const vo = Math.max(0, o.vfw || 0);
        if (v > vo) {
          const spare = (P.stopGap + v * P.stopTime) * (o === this.passCar ? 0.35 : straight && this.block > 1 ? 0.3 : this.block > 1 && !this.opening ? 0.5 : 1), room = ds - spare, vcap = Math.sqrt(vo * vo + 2 * P.stopDecel * Math.max(0, room));
          const on = this.stopCheck === true || this.cooling, limiting = on && vcap < v + 2;   // default set per circuit, switchable in the diagnostics panel
          if (limiting) { this.followSpeed = Math.min(this.followSpeed ?? 1e9, vcap); if (D) D.rel.push({ car: o, kind: 'following' }); }
          // diagnostics: the distance it needs to get down to the other car's speed, against the gap it has
          if (D && (!D.stop || vcap < D.stop.vcap)) D.stop = { car: o, ds, vo, vcap, limiting, on, need: spare + (v * v - vo * vo) / (2 * P.stopDecel), spare };
        }
      }
      if (ds > -6 && ds < 6 && Math.abs(lat) < 3.2) {
        // alongside: hold our side
        want += lat > 0 ? -1.6 : 1.6;
        if (D) D.rel.push({ car: o, kind: 'alongside' });
        // into a corner side by side, the car on the outside gives way (unless clearly ahead)
        if (kAhead !== 0 && Math.sign(lat) === kAhead && ds > (this.plans ? -4.6 : -3)) this.followSpeed = Math.min(this.followSpeed ?? 1e9, Math.max(v * 0.9, (o.vfw || 0) - 2.5));   // just enough to drop behind, not on and on
      } else if (ds >= 6 && ds < 45 && Math.abs(lat) < 2.6) {
        const closing = v - Math.max(0, o.vfw || 0);
        if (closing > -1) {
          const myLine = tr.lineOffset(me.s + 30);
          // pass on the side with more room, if fast enough; otherwise follow
          const roomL = (o.t + tr.half), roomR = (tr.half - o.t);
          let side = roomR > roomL ? 1 : -1;
          if (this.plans) {
            if (ds < 40 && this.targetSpeed(me.s + 20) > (o.vfw || 0) + 0.5) this.block += dt * 1.3;
            if (straight && !this.passCar && ds < 16 + Math.max(0, closing) * 2 && this.block > 2 - 2 * this.aggression && this.aggression > 0.2) { this.passCar = o; this.passT = 8; this.passSide = inside && (inside > 0 ? roomR : roomL) > 3.6 ? inside : side; this.block = 0; }
          }
          if (o === this.passCar) {
            if (inside && ds > 9 && (inside > 0 ? roomR : roomL) > 4) this.passSide = inside;   // change its mind until nearly alongside: the inside is worth having
            want += (o.t + this.passSide * P.passWidth) - (myLine + this.lineBias);
            if (D) D.rel.push({ car: o, kind: 'passing', side: this.passSide });
          } else if (closing > (this.opening || (this.plans && straight) ? 6 : P.passClosing) && Math.max(roomL, roomR) > 3.6 && this.aggression > 0.2) {
            want += (o.t + side * P.passWidth) - (myLine + this.lineBias);
            if (D) D.rel.push({ car: o, kind: 'passing', side });
          } else {
            const tgap = ds / Math.max(v, 5), P0 = P.followGap, fg = P0 * (straight ? (this.block > 1 ? 0.12 : 0.3) : this.block > 1 && !this.opening ? 0.4 : 1);
            if (tgap < fg && !(this.opening && closing <= 0)) this.followSpeed = Math.min(this.followSpeed ?? 1e9, Math.max(0, (o.vfw || 0) - (fg - tgap) * 6));
            if (D) D.rel.push({ car: o, kind: tgap < P.followGap ? 'following' : 'watching' });
          }
        } else if (D) D.rel.push({ car: o, kind: 'watching' });
      } else if (D && ds > -15 && ds < 80 && Math.abs(lat) < 8) {
        D.rel.push({ car: o, kind: 'watching' });
      }
    }
    // a queue on a narrow road keeps rolling: each driver easing off a little more than the last would stop the tail of the field
    if (this.queueing && this.followSpeed !== null && !this.cooling) this.followSpeed = Math.max(this.followSpeed, clamp((near - 5.5) * 3, 0, 14));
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
    if (car.mech.failed) { this.retire(dt); if (this.diag) { const D = this.diag; D.state = 'retiring'; D.rel.length = 0; D.p = null; D.thr = car.ctrl.throttle; D.brk = car.ctrl.brake; D.steer = car.ctrl.steer; } return; }
    const P = this.p, D = this.diag;
    const v = Math.max(0, car.vfw || 0);
    const s = car.s;
    // --- steering (pure pursuit on racing line + lateral bias)
    let Ld = P.lookBase + v * P.lookGain;
    if (this.pathCtl) for (let d = 4; d < Ld; d += 4) { const k = Math.abs(tr.lineK(s + d)); if (k > 1 / 60) Ld = Math.min(Ld, Math.max(5.5, d, 0.5 / k)); }   // hairpin: aim closer
    const sT = s + Ld;
    this.cooling = !!(car.timing && car.timing.finished);   // cool-down lap: always use the stopping-distance check
    // narrow road circuits: the whole field reaches the first bends together, so mind the car in front until it strings out
    this.opening = this.opener && this.gridT != null;
    this.traffic(dt, world, v);
    let off = tr.lineOffset(sT) + this.lineBias + this.overtake;
    // off the grid: hold our lane, then filter onto the racing line before the braking zone for Copse
    let startPhase = 0;
    if (this.gridT != null) {
      const L = tr.length, ahead = s > L - 400 ? s - L : s, u = clamp((ahead - 15) / this.mergeLen, 0, 1), w = u * u * (3 - 2 * u);
      off = (this.gridT + this.overtake * 0.5) * (1 - w) + off * w;
      startPhase = 1 - clamp((ahead - 150) / 300, 0, 1);
      if (ahead > this.openLen) this.gridT = null;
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
      if (D) { D.lo = lo; D.hi = hi; }
    } else if (D) { D.lo = -1e9; D.hi = 1e9; }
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
    delta += (expected - yawRate) * P.yawDamp;
    // narrow, fast road circuits: track the line itself. Feed the line's own curvature forward, close on it with
    // critically damped position and heading feedback, and let a slow term learn the car's understeer
    if (this.pathCtl && v > 5) {
      const o = clamp(off, -lim, lim), sp = s + v * 0.18, slope = (tr.lineOffset(sp + 6) - tr.lineOffset(sp - 6)) / 12;
      const f = tr.frameAt(s, this._g || (this._g = {})), vh = Math.atan2(car.vel.z, car.vel.x);
      const here = tr.lineOffset(s) + (o - tr.lineOffset(sT));                  // where on the road to be right now
      let psi = vh - f.h - slope; while (psi > Math.PI) psi -= 2 * Math.PI; while (psi < -Math.PI) psi += 2 * Math.PI;
      const w = clamp(1.6 + 12 / v, 1.1, 2.4), e = clamp(car.t - clamp(here, -lim, lim), -4, 4);
      const kp = tr.lineK(sp) - (1.9 * w / v) * Math.sin(psi) - (w * w / (v * v)) * e;
      const yawErr = v * clamp(kp, -Math.max(0.87, P.gripUse) * 14 / (v * v), Math.max(0.87, P.gripUse) * 14 / (v * v)) - yawRate;
      this.usI = clamp((this.usI || 0) * (1 - dt * 0.4) + yawErr * dt * 0.7, -0.05, 0.05);
      const ayd = clamp(kp * v * v / G, -1.15, 1.15), d1 = Math.atan(kp * wb) + 0.03 * ayd * (0.6 + 0.4 * ayd * ayd) + yawErr * 0.12 + this.usI, u = clamp((v - 5) / 5, 0, 1);
      delta = delta * (1 - u) + d1 * u;
    }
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
    if (D) { D.p = D.p || {}; D.p.x = p.x; D.p.y = p.y; D.p.z = p.z; D.Ld = Ld; D.off = off; D.steer = c.steer; D.steerTrim = this.steerTrim; D.yawErr = expected - yawRate; }
    this.recover(dt, world);
    if (this.learning !== false) this.learn(dt);

    // --- speed control
    const look = s + v * P.speedLook;
    let vt = this.targetSpeed(look);
    if (startPhase > 0) vt *= 1 - 0.022 * (this.gridRank || 0) * startPhase; // the field strings out into Copse
    // past the chequered flag: ease off gently (so the cars still racing behind aren't caught out) to a cruising cool-down lap
    let cool = false;
    if (car.timing && car.timing.finished && world) {
      if (this.coolFrom == null) this.coolFrom = Math.max(v, COOL_SPEED);
      const since = world.time - (car.timing.finishTime ?? world.time);
      vt = Math.min(vt, Math.max(COOL_SPEED, this.coolFrom - COOL_DECEL * since)); cool = true;
    }
    if (this.plans) {
      // form: nobody drives every lap alike (about ±1%, drifting over a minute or two)
      if (this.formA == null) { this.formA = Math.random() * 6.28; this.formW = 0.05 + Math.random() * 0.05; }
      vt *= 1 + 0.011 * Math.sin((world ? world.time : 0) * this.formW + this.formA) - 0.004;
      if (this.passCar) vt *= 1.025;       // committed: brakes a touch later
    }
    // off the ideal line on a narrow road, that line's cornering speed is too much
    if (tr.edge && v > 25 && this.gridT == null) { const e = Math.abs(car.t - tr.lineOffset(s)) - 0.9; if (e > 0) vt *= 1 - 0.035 * Math.min(2.5, e) * clamp((Math.abs(tr.lineK(s + v * 0.6)) + Math.abs(tr.lineK(s))) * 180 - 0.3, 0, 1); }
    if (this.followSpeed !== null) vt = Math.min(vt, this.followSpeed);
    if (world && world.raceState === 'grid') vt = 0;
    const err = vt - v;
    const W = car.wheels;
    // slip judged against max(v, 6 m/s): at launch speeds the slip *ratio* is meaningless
    const rearSlip = v > 8 ? Math.max(W[2].st.kappa, W[3].st.kappa) : Math.max(W[2].st.vsx, W[3].st.vsx) / 8;
    const frontLock = Math.min(W[0].st.kappa, W[1].st.kappa);
    let thr = 0, brk = 0;
    if (err > -0.3) thr = clamp(0.4 + err * P.thrGain, 0, 1);
    else brk = clamp((-err - 0.3) * P.brkGain, 0, 0.92);
    // driver "feel": a learned traction limit (eases off on wheelspin, feeds back in progressively)
    const ra = Math.max(Math.abs(W[2].st.tanA), Math.abs(W[3].st.tanA));
    const slipExcess = Math.max(rearSlip - P.slipLimit, 0) * 7 + Math.max(ra - 0.085, 0) * 6;
    if (slipExcess > 0) this.tc = Math.max(0.05, this.tc - slipExcess * dt * 12);
    else this.tc = Math.min(1, this.tc + dt * 1.2);
    thr = Math.min(thr, this.tc);
    // friction circle: throttle authority shrinks with lateral load; squeeze it on progressively
    const ayg = Math.abs(car.accBody.z) / G;
    thr = Math.min(thr, clamp(1.35 - ayg * 1.0, 0.12, 1));
    const prev = this.thrPrev ?? 0;
    thr = Math.min(thr, prev + dt * P.thrRamp);
    this.thrPrev = thr;
    if (frontLock < -0.10) this.bc = Math.max(0.3, this.bc - dt * 6); else this.bc = Math.min(1, this.bc + dt * 2);
    brk *= this.bc;
    c.throttle = thr; c.brake = brk; c.clutch = 0;
    if (D) {
      D.v = v; D.vt = vt; D.vPlan = this.targetSpeed(look); D.err = err; D.thr = thr; D.brk = brk; D.tc = this.tc; D.bc = this.bc; D.slipEx = slipExcess;
      D.follow = this.followSpeed; D.overtake = this.overtake; D.ayg = ayg;
      const nb = this.trim.length; D.bin = Math.floor(tr.wrapS(s) / 20) % nb; D.trim = this.trim[D.bin];
      D.state = world && world.raceState === 'grid' ? 'on the grid' : cool ? 'cool-down lap' : this.stuckT > 0.5 ? 'stuck' : startPhase > 0.3 ? 'start' :
        D.rel.some(r => r.kind === 'alongside') ? 'side by side' : D.rel.some(r => r.kind === 'passing') ? 'overtaking' :
        this.followSpeed !== null && vt <= this.followSpeed + 0.01 ? 'following' : brk > 0.02 ? 'braking' : this.tc < 0.9 ? 'traction limit' : thr > 0.9 ? 'full throttle' : 'cornering';
    }
    if (world && world.raceState === 'running' && this.reaction > 0 && world.raceStart != null && world.time - world.raceStart < this.reaction) {
      c.clutch = 1; c.brake = 0; c.throttle = car.rpm < 7600 ? 0.55 : 0.08; this.thrPrev = 0.7; if (D) D.state = 'reacting to flag'; return; // reaction to the flag
    }
    if (world && world.raceState === 'countdown') {
      // on the grid: clutch in, foot on the brake, holding the revs up for the flag
      c.clutch = 1; c.brake = 0.5; c.throttle = car.rpm < 7600 - this.lineBias * 300 ? 0.55 : 0.08; c.steer = 0; this.thrPrev = 0.7;
      if (D) { D.state = 'on the grid'; D.thr = c.throttle; D.brk = c.brake; }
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
