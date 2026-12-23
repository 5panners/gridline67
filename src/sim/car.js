// Vehicle dynamics: 6-DOF sprung mass, 4 unsprung masses with vertical DOF, transient-slip tyres,
// engine + clutch + gearbox + limited-slip differential solved as bounded velocity constraints.
import { V3, Quat, clamp, interp, smoothstep, noise2 } from './vec.js';
import { TireModel, updateSlip, updateThermal } from './tire.js';
import { SURF_PROPS } from './track.js';

const G = 9.81;
const TAU = Math.PI * 2;
const RPM = 60 / TAU;

const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _f = new V3();
const _up = new V3(), _fw = new V3(), _rt = new V3(), _wW = new V3(), _g = new V3(), _h = new V3();
const _tf = {};
const BODY_UP = new V3(0, 1, 0), BODY_FW = new V3(1, 0, 0), BODY_RT = new V3(0, 0, 1);

export class Car {
  constructor(def, track, opts = {}) {
    this.def = def; this.track = track;
    this.name = opts.name || 'Player';
    this.id = opts.id ?? 0;
    this.isAI = !!opts.ai;
    const axleModel = (ax) => Object.assign({}, def.tyres.model, ax.Fz0 ? { Fz0: ax.Fz0 } : {}, ax.kt ? { kt: ax.kt } : {});
    this.tmF = new TireModel(axleModel(def.tyres.front)); this.tmR = new TireModel(axleModel(def.tyres.rear));
    this.fuelL = opts.fuel ?? 60;
    this.assists = Object.assign({ autoClutch: true, autoBlip: true, absent: true }, opts.assists || {});
    this.mech = { damage: opts.damage ?? true, engineHealth: 1, overRevT: 0, body: 1 };
    this.pos = new V3(); this.q = new Quat(); this.vel = new V3(); this.w = new V3();
    this.acc = new V3(); this.accBody = new V3(); this.prevVel = new V3();
    this.F = new V3(); this.T = new V3();
    this.engine = { omega: def.engine.idle / RPM, running: true, throttle: 0, torque: 0, load: 0, misfire: 0, starter: 0, blip: 0 };
    this.gear = 1; this.targetGear = 1; this.shiftT = 0; this.shiftEvent = 0; this.grind = 0;
    this.clutchCap = 0; this.clutchSlip = 0; this.clutchLambda = 0; this.diffLambda = 0;
    this.ctrl = { steer: 0, throttle: 0, brake: 0, clutch: 0, starter: false };
    this.slipstream = 0;
    this.distance = 0; this.locHint = -1; this.s = 0; this.t = 0;
    this.collisionImpulse = 0;
    this.buildWheels();
  }

  // Re-derive everything computed from the definition (tyre curves, wheel geometry, preload) after a
  // live setup change, keeping each wheel's dynamic state (spin, suspension travel, temperatures, wear).
  retune() {
    const d = this.def, axleModel = (ax) => Object.assign({}, d.tyres.model, ax.Fz0 ? { Fz0: ax.Fz0 } : {}, ax.kt ? { kt: ax.kt } : {});
    this.tmF = new TireModel(axleModel(d.tyres.front)); this.tmR = new TireModel(axleModel(d.tyres.rear));
    const old = this.wheels; this.buildWheels();
    if (!old) return;
    const keep = ['x', 'xv', 'yw', 'vy', 'omega', 'steer', 'Fz', 'Fs', 'fx', 'fy', 'mz', 'rho', 'st', 'surf', 'hint', 'q', 'contact', 'Tt', 'Trr', 'brakeT', 'camber', 'lambdaB', 'roughPhase', 'brakeTemp'];
    this.wheels.forEach((w, i) => { for (const k of keep) w[k] = old[i][k]; });
  }

  get totalMass() { return this.def.mass + this.def.driverMass + this.fuelL * this.def.fuel.density; }

  buildWheels() {
    const d = this.def, L = d.wheelbase;
    const M = this.totalMass;
    const a = L * (1 - d.frontWeight), b = L * d.frontWeight; // CG→front, CG→rear axle
    this.a = a; this.b = b;
    this.wheels = [];
    for (let i = 0; i < 4; i++) {
      const front = i < 2, side = (i % 2 === 0) ? -1 : 1;
      const tyre = front ? d.tyres.front : d.tyres.rear;
      const sp = front ? d.susp.front : d.susp.rear;
      const model = front ? this.tmF : this.tmR, tm = model.p;
      const cornerLoad = M * G * (front ? d.frontWeight : 1 - d.frontWeight) / 2;
      const defl = cornerLoad / tm.kt;
      const sprung = cornerLoad - sp.unsprung * G;
      const track = front ? d.trackF : d.trackR;
      this.wheels.push({
        i, front, side, sp, model, tm, R: tyre.radius, I: tyre.inertia, width: tyre.width,
        hp: new V3(front ? a : -b, tyre.radius - defl - d.cgHeight, side * track / 2),
        x0: sprung / sp.k, x: 0, xv: 0, yw: 0, vy: 0,
        omega: 0, steer: 0, Fz: cornerLoad, Fs: sprung, fx: 0, fy: 0, mz: 0, rho: 0, defl,
        st: { kappa: 0, tanA: 0, tTread: 28, tCarcass: 28, wear: 0, gripMul: 1, vsx: 0, vsy: 0 },
        surf: 0, hint: -1, q: {}, contact: new V3(), Tt: 0, Trr: 0, brakeT: 0, camber: 0, lambdaB: 0,
        roughPhase: Math.random() * 100, brakeTemp: 120,
      });
    }
  }

  // Place the car at rest on the track at arc length s, lateral t
  // Catastrophic engine failure (bots, per the race's reliability setting): 'seize' locks the crank, which drags the
  // rear wheels through the clutch until the driver dips it; 'blow' (a rod through the block) just stops it dead.
  // Either way the engine is finished for the race. failEvt is read and cleared by the presentation (smoke, bang).
  failEngine(kind) {
    if (this.mech.failed) return;
    this.mech.failed = kind; this.mech.engineHealth = 0; this.engine.running = false;
    if (kind === 'seize') this.mech.seized = true;
    this.failEvt = kind;
  }

  place(s, t = 0, speed = 0) {
    const tr = this.track, f = tr.frameAt(s);
    const x = f.x + f.rx * t, z = f.z + f.rz * t;
    const y = tr.heightAtST(s, t, x, z);
    this.q.setAxisAngle(0, 1, 0, -f.h);
    this.pos.set(x, y + this.def.cgHeight, z);
    // sit it square on the road: level on a steep hill, two wheels start deep in the tarmac and the springs throw it in the air
    const ch = Math.cos(f.h), sh = Math.sin(f.h), up = tr.heightAtST(s + 1.2, t, x + ch * 1.2, z + sh * 1.2), dn = tr.heightAtST(s - 1.2, t, x - ch * 1.2, z - sh * 1.2);
    const ri = tr.heightAtST(s, t + 0.75, x - sh * 0.75, z + ch * 0.75), le = tr.heightAtST(s, t - 0.75, x + sh * 0.75, z - ch * 0.75), gx = (up - dn) / 2.4, gz = (ri - le) / 1.5;
    if (Math.abs(gx) + Math.abs(gz) > 0.004) {
      const half = Math.sqrt(1 + gx * gx + gz * gz), nx = (-gx * ch + gz * sh) / half, ny = 1 / half, nz = (-gx * sh - gz * ch) / half;   // road normal
      const len = Math.hypot(nz, nx) || 1, ang = Math.acos(Math.min(1, ny)), S = Math.sin(ang / 2), c0 = Math.cos(ang / 2), ax = nz / len * S, az = -nx / len * S;   // turn 'up' on to it
      const { x: bx, y: by, z: bz, w: bw } = this.q;
      this.q.x = c0 * bx + ax * bw - az * by; this.q.y = c0 * by + az * bx - ax * bz; this.q.z = c0 * bz + az * bw + ax * by; this.q.w = c0 * bw - ax * bx - az * bz;
    }
    this.vel.set(ch * speed, gx * speed, sh * speed);
    this.w.set(0, 0, 0);
    this.locHint = -1;
    this._v10 = null;   // a placement is not an impact (crash-damage window restarts)
    for (const w of this.wheels) {
      this.q.rotate(w.hp, _a).add(this.pos);
      const s2 = tr.surface(_a.x, _a.z, -1, w.q);
      w.hint = s2.idx;
      w.yw = s2.y + w.R - w.defl; w.vy = 0; w.x = 0;
      w.omega = speed / w.R; w.st.kappa = 0; w.st.tanA = 0;
    }
    this.pos.y += this.wheels.reduce((m, w) => m + (w.yw - (this.pos.y + w.hp.y)), 0) / 4;
    this.gear = speed > 0 ? 4 : 1; this.targetGear = this.gear; this.shiftT = 0;
    const G0 = this.gearRatio(this.gear);
    this.engine.omega = Math.max(this.def.engine.idle / RPM, speed / this.wheels[2].R * G0);
    this.engine.running = true;
  }

  gearRatio(g) { const gb = this.def.gearbox; return gb.ratios[g] * gb.final; }
  gearLabel() { return this.gear === 0 ? 'R' : this.gear === 1 ? 'N' : String(this.gear - 1); }
  get rpm() { return this.engine.omega * RPM; }
  get speed() { return this.vel.len(); }

  shiftUp() { if (this.shiftT > 0) return; const max = this.def.gearbox.ratios.length - 1; if (this.targetGear < max) this.beginShift(this.targetGear + 1); }
  shiftDown() { if (this.shiftT > 0) return; if (this.targetGear > 0) { if (this.targetGear === 1 && this.speed > 2) return; this.beginShift(this.targetGear - 1); } }
  beginShift(g) {
    const manual = !this.assists.autoClutch;
    if (manual && this.ctrl.clutch < 0.6 && this.gear > 1 && g > 1) {
      // clutchless shift: needs reasonably matched revs or it grinds and fails
      const wheelOm = (this.wheels[2].omega + this.wheels[3].omega) / 2;
      const target = wheelOm * this.gearRatio(g);
      if (Math.abs(target - this.engine.omega) * RPM > 900) { this.grind = 0.25; this.shiftEvent++; return; }
    }
    this.targetGear = g; this.shiftDir = g > this.gear ? 1 : -1; this.gear = 1; this.shiftT = this.def.gearbox.shiftTime; this.shiftEvent++;
  }

  // ---------------------------------------------------------------------------------------- step
  step(dt, env) {
    const d = this.def, tr = this.track, ctrl = this.ctrl, eng = this.engine, ed = d.engine;
    const M = this.totalMass;
    let msprung = M; for (const w of this.wheels) msprung -= w.sp.unsprung;
    const q = this.q;
    q.rotate(BODY_UP, _up); q.rotate(BODY_FW, _fw); q.rotate(BODY_RT, _rt);
    // crash damage (for the health read-out): the jolt of an impact, i.e. the change in velocity over 10 ms (which
    // also catches car-to-car hits, applied outside this step) beyond ~8 g, which tyres, kerbs and landings don't reach
    if (++this._dc >= 10 || !this._v10) {
      if (this._v10) {   // recorded for every car (opts.damage only switches off engine wear)
        // energy-like: a light touch (a couple of m/s) costs almost nothing, a hard hit a lot
        const dv = Math.hypot(this.vel.x - this._v10.x, this.vel.y - this._v10.y, this.vel.z - this._v10.z) - 0.8 * this._dc * dt / 0.01;
        if (dv > 0) this.mech.body = Math.max(0, this.mech.body - dv * dv / 500);
      }
      (this._v10 || (this._v10 = new V3())).set(this.vel.x, this.vel.y, this.vel.z); this._dc = 0;
    }
    q.rotate(this.w, _wW);
    const F = this.F.set(0, -msprung * G, 0), T = this.T.set(0, 0, 0);

    // --- steering with Ackermann
    const sMax = d.steering.maxAngle * Math.PI / 180;
    const delta = clamp(ctrl.steer, -1, 1) * sMax;
    const ack = d.steering.ackermann;
    for (const w of this.wheels) {
      if (!w.front) { w.steer = 0; continue; }
      const inner = (delta > 0 && w.side > 0) || (delta < 0 && w.side < 0);
      w.steer = delta * (inner ? 1 + ack * Math.abs(delta) / sMax * 0.5 : 1 - ack * Math.abs(delta) / sMax * 0.5);
    }

    // --- per wheel: suspension & tyre
    const brakeTotal = clamp(ctrl.brake, 0, 1) * d.brakes.maxTorque;
    for (const w of this.wheels) {
      const sp = w.sp, tm = w.tm;
      q.rotate(w.hp, _a);                             // r (world) from CG to hardpoint
      const Px = this.pos.x + _a.x, Py = this.pos.y + _a.y, Pz = this.pos.z + _a.z;
      _b.crossVectors(_wW, _a).add(this.vel);         // hardpoint velocity
      const upY = Math.max(0.3, _up.y);
      // Rolled past ~57°: the vertical unsprung-mass model no longer describes the linkage, so the
      // wheel is carried rigidly with its hub (mid travel) and its tyre load goes straight into the tub
      w.rigid = _up.y < 0.55;
      if (w.rigid) { w.yw = Py; w.vy = _b.y; }
      w.x = w.rigid ? 0 : (w.yw - Py) / upY;
      w.xv = w.rigid ? 0 : (w.vy - _b.y) / upY;
      const Cx = Px + _up.x * w.x, Cy = Py + _up.y * w.x, Cz = Pz + _up.z * w.x;
      const s = tr.surface(Cx, Cz, w.hint, w.q);
      w.hint = s.idx; w.surf = s.surf;
      const sprops = SURF_PROPS[s.surf];
      let rough = 0;
      if (sprops.rough > 0) rough = sprops.rough * noise2(Cx * 1.7 + w.roughPhase, Cz * 1.7);
      const dn = (Cy - s.y - rough) * s.ny;
      const defl = w.R - dn;
      // wheel centre velocity
      const vCx = _b.x + _up.x * w.xv, vCy = _b.y + _up.y * w.xv, vCz = _b.z + _up.z * w.xv;
      const deflRate = -(vCx * s.nx + vCy * s.ny + vCz * s.nz);
      let Fz = 0;
      // tyre bottoms out on the rim (~9 cm): beyond that the hull/suspension take the impact, not a stiffer spring
      if (defl > 0) Fz = Math.min(18000, Math.max(0, tm.kt * Math.min(defl, 0.09) + tm.ct * (w.rigid ? 12 : 1) * deflRate)); // rolled: wheel/linkage crush, no bounce
      w.Fz = Fz; w.defl = defl;
      // suspension force (positive: pushes body up, wheel down)
      let fs = Math.max(0, sp.k * (w.x + w.x0));
      const v = w.xv;
      if (v > 0) fs += v < sp.knee ? sp.bump * v : sp.bump * sp.knee + sp.bumpFast * (v - sp.knee);
      else fs += -v < sp.knee ? sp.rebound * v : -(sp.rebound * sp.knee + sp.reboundFast * (-v - sp.knee));
      if (w.x > sp.travelBump) { const e = w.x - sp.travelBump; fs += sp.bumpStop * e * (1 + 40 * e); }
      if (w.x < -sp.travelDroop) fs -= sp.bumpStop * (-sp.travelDroop - w.x);
      w.Fs = w.rigid ? 0 : fs;
      w.P = w.P || new V3(); w.P.set(Px, Py, Pz);
      w.C = w.C || new V3(); w.C.set(Cx, Cy, Cz);
    }
    // anti-roll bars
    for (let ax = 0; ax < 2; ax++) {
      const l = this.wheels[ax * 2], r = this.wheels[ax * 2 + 1];
      const f = (l.rigid || r.rigid) ? 0 : l.sp.arb * (l.x - r.x);
      l.Fs += f; r.Fs -= f;
    }

    for (const w of this.wheels) {
      const sp = w.sp, s = w.q, tm = w.tm;
      // suspension force on body at hardpoint
      _c.copy(_up).scale(w.Fs);
      F.add(_c);
      _a.copy(w.P).sub(this.pos); _d.crossVectors(_a, _c); T.add(_d);

      // tyre frame
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      _e.set(cs, 0, sn); q.rotate(_e, _e);                        // wheel forward (world)
      const nx = s.nx, ny = s.ny, nz = s.nz;
      const dp = _e.x * nx + _e.y * ny + _e.z * nz;
      _e.x -= nx * dp; _e.y -= ny * dp; _e.z -= nz * dp; _e.normalize(); // ft
      // lt = ft x n
      _f.set(_e.y * nz - _e.z * ny, _e.z * nx - _e.x * nz, _e.x * ny - _e.y * nx);
      // contact point
      const rl = w.R - Math.max(0, w.defl);
      w.contact.set(w.C.x - nx * rl, w.C.y - ny * rl, w.C.z - nz * rl);
      _a.copy(w.contact).sub(this.pos);
      _b.crossVectors(_wW, _a).add(this.vel);
      const Vx = _b.dot(_e), Vy = _b.dot(_f);
      w.vx = Vx;
      const Rr = w.R - Math.max(0, w.defl) * 0.35; // effective rolling radius
      w.Rr = Rr;
      updateSlip(w.st, Vx, Vy, w.omega * Rr, tm, dt);
      const sprops = SURF_PROPS[w.surf];
      w.model.forces(w.Fz, w.st, sprops.grip, _tf);
      let fx = _tf.fx, fy = _tf.fy;
      // camber thrust (wheel lean toward lateral axis)
      const gam = (sp.camber + sp.camberGain * w.x) * Math.PI / 180;
      _c.set(0, Math.cos(gam), w.side * Math.sin(gam)); q.rotate(_c, _c);
      w.camber = Math.asin(clamp(_c.dot(_f), -1, 1));
      fy += w.Fz * tm.camberThrust * w.camber * 0.25;
      // low-speed damping to settle static friction
      const aVx = Math.abs(Vx);
      if (aVx < 3 && w.Fz > 0) {
        const lw = 1 - aVx / 3, cdmp = w.Fz * 0.9;
        fx += lw * cdmp * (w.omega * Rr - Vx);
        fy += -lw * cdmp * Vy;
        const lim = w.Fz * _tf.mu * 1.05 || 0, mag = Math.hypot(fx, fy);
        if (mag > lim && mag > 0) { fx *= lim / mag; fy *= lim / mag; }
      }
      w.fx = fx; w.fy = fy; w.mz = _tf.mz; w.rho = _tf.rho;
      updateThermal(w.st, fx, fy, w.Fz, Vx, tm, env, w.surf, dt);
      // forces on body. Lateral acts at roll centre height, longitudinal at anti-geometry height.
      const hLat = sp.rollCentre, hLong = sp.anti * d.cgHeight;
      _c.set(_f.x * fy, _f.y * fy, _f.z * fy);
      F.add(_c);
      _a.set(w.contact.x + nx * hLat - this.pos.x, w.contact.y + ny * hLat - this.pos.y, w.contact.z + nz * hLat - this.pos.z);
      _d.crossVectors(_a, _c); T.add(_d);
      _c.set(_e.x * fx, _e.y * fx, _e.z * fx);
      F.add(_c);
      _a.set(w.contact.x + nx * hLong - this.pos.x, w.contact.y + ny * hLong - this.pos.y, w.contact.z + nz * hLong - this.pos.z);
      _d.crossVectors(_a, _c); T.add(_d);
      // wheel torques
      w.Tt = -fx * Rr;
      w.Trr = w.Fz * (tm.rollRes + sprops.roll) * Rr;
      const bias = w.front ? d.brakes.bias : 1 - d.brakes.bias;
      w.brakeT = brakeTotal * bias / 2;
      // unsprung vertical force (world Y)
      w.netY = w.Fz * ny - w.Fs * _up.y - w.sp.unsprung * G;
      // horizontal component of the ground normal reaction is carried by the links into the body
      _c.set(w.Fz * nx, w.rigid ? w.Fz * ny : 0, w.Fz * nz); F.add(_c); _a.copy(w.contact).sub(this.pos); _d.crossVectors(_a, _c); T.add(_d);
    }

    // --- aerodynamics
    const rho = env.airDensity;
    _a.copy(this.vel); _a.x -= env.windX; _a.z -= env.windZ;
    const va = _a.len();
    const vfw = _a.dot(_fw);
    const drag = 0.5 * rho * d.aero.CdA * (1 - this.slipstream) * va;
    _c.copy(_a).scale(-drag); F.add(_c);
    _b.copy(_fw).scale(d.aero.cop); _b.addScaled(_up, d.aero.height - d.cgHeight); _d.crossVectors(_b, _c); T.add(_d);
    const q2 = 0.5 * rho * vfw * vfw;
    const Lf = q2 * d.aero.ClAf, Lr = q2 * d.aero.ClAr; // positive = lift
    _c.copy(_up).scale(Lf); F.add(_c); _b.copy(_fw).scale(this.a); _d.crossVectors(_b, _c); T.add(_d);
    _c.copy(_up).scale(Lr); F.add(_c); _b.copy(_fw).scale(-this.b); _d.crossVectors(_b, _c); T.add(_d);
    this.aeroDrag = drag * va;

    // --- body contact with ground (bottoming, banks)
    this.bodyContact(F, T, dt);

    // --- powertrain
    this.powertrain(dt);

    // --- integrate sprung mass
    this.prevVel.copy(this.vel);
    this.vel.addScaled(F, dt / msprung);
    this.pos.addScaled(this.vel, dt);
    this.acc.copy(this.vel).sub(this.prevVel).scale(1 / dt);
    q.invRotate(T, _a);
    const I = d.inertia, w = this.w;
    const Ix = I.roll, Iy = I.yaw, Iz = I.pitch;
    // Euler's equations (body frame)
    const ax = (_a.x - (Iz - Iy) * w.y * w.z) / Ix;
    const ay = (_a.y - (Ix - Iz) * w.z * w.x) / Iy;
    const az = (_a.z - (Iy - Ix) * w.x * w.y) / Iz;
    w.x += ax * dt; w.y += ay * dt; w.z += az * dt;
    // safety net: no real chassis tumbles faster than this; stops any residual numerical blow-up
    const wm = Math.hypot(w.x, w.y, w.z); if (wm > 18) { const k = 18 / wm; w.x *= k; w.y *= k; w.z *= k; }
    q.integrateBody(w.x, w.y, w.z, dt);

    // --- integrate unsprung masses
    for (const wh of this.wheels) {
      if (wh.rigid) continue;
      wh.vy += wh.netY / wh.sp.unsprung * dt;
      wh.yw += wh.vy * dt;
      // hard travel limits
      q.rotate(wh.hp, _a);
      const Py = this.pos.y + _a.y;
      const upY = Math.max(0.3, this.q.rotate(BODY_UP, _up).y);
      const x = (wh.yw - Py) / upY;
      const lim = wh.sp.travelBump + 0.035;
      if (x > lim || x < -wh.sp.travelDroop - 0.02) {
        const xc = clamp(x, -wh.sp.travelDroop - 0.02, lim);
        wh.yw = Py + xc * upY;
        _b.crossVectors(this.q.rotate(this.w, _wW), _a).add(this.vel);
        wh.vy = _b.y;
      }
    }

    // track position & telemetry
    const loc = tr.locate(this.pos.x, this.pos.z, this.locHint, _tf);
    this.locHint = loc.idx; this.s = loc.s; this.t = loc.t;
    q.invRotate(this.acc, this.accBody);
    this.vfw = vfw;
  }

  bodyContact(F, T, dt) {
    // simplified chassis hull points (body frame)
    if (!this._hull) this._hull = [
      new V3(1.95, -0.12, 0), new V3(1.2, -0.22, -0.28), new V3(1.2, -0.22, 0.28), new V3(-0.3, -0.24, -0.33),
      new V3(-0.3, -0.24, 0.33), new V3(-1.55, -0.12, 0), new V3(0.6, 0.55, 0) /* roll hoop region */, new V3(-0.4, 0.62, 0),
      new V3(this.a, -0.05, -0.82), new V3(this.a, -0.05, 0.82), new V3(-this.b, -0.05, -0.92), new V3(-this.b, -0.05, 0.92),
    ];
    const tr = this.track;
    let imp = 0, wallV = -1, wallKind = null;   // wallV: hardest approach speed into a barrier this step (-1: no contact)
    // Broad phase (same results, less work): sitting on all four tyres on open ground, the ground under the hull is
    // the plane through the tyre contacts to within a few cm (crown, ripples). A hull point more than 10 cm above
    // that plane, with no bale wall within reach, can't touch anything, so it skips the track lookups. Near the
    // ground, toward the banks, near a wall, airborne or rolled, every point gets the full test as before.
    const W = this.wheels;
    let plane = _up.y > 0.9;
    for (const w of W) if (!(w.Fz > 0) || w.rigid) plane = false;
    if (plane && Math.abs(this.t) > tr.boundaryAt(this.s, this.t >= 0 ? 1 : -1) - 4.5) plane = false;
    if (plane && tr.edge) for (const k of tr.blocksAt(this.s)) if (this.t > k.t0 - 4 && this.t < k.t1 + 4) plane = false;
    if (plane) for (let ds = -10; ds <= 10; ds += 10) for (const b of tr.barriersAt(this.s + ds)) if (tr.inSpan(this.s, b.s0 - 4, b.s1 + 4) && Math.abs(this.t - (b.tAt ? b.tAt(this.s) : b.t)) < 4) plane = false;
    let pcx = 0, pcy = 0, pcz = 0, pnx = 0, pny = 1, pnz = 0;
    if (plane) {
      const A = W[0].contact, B = W[1].contact, C = W[2].contact, D = W[3].contact;
      pcx = (A.x + B.x + C.x + D.x) / 4; pcy = (A.y + B.y + C.y + D.y) / 4; pcz = (A.z + B.z + C.z + D.z) / 4;
      const ux = D.x - A.x, uy = D.y - A.y, uz = D.z - A.z, vx = C.x - B.x, vy = C.y - B.y, vz = C.z - B.z;   // the two diagonals
      pnx = uy * vz - uz * vy; pny = uz * vx - ux * vz; pnz = ux * vy - uy * vx;
      const l = Math.hypot(pnx, pny, pnz) * (pny < 0 ? -1 : 1);
      if (l === 0) plane = false; else { pnx /= l; pny /= l; pnz /= l; }
    }
    for (const p of this._hull) {
      this.q.rotate(p, _a);
      const x = this.pos.x + _a.x, y = this.pos.y + _a.y, z = this.pos.z + _a.z;
      if (plane && (x - pcx) * pnx + (y - pcy) * pny + (z - pcz) * pnz > 0.1) continue;
      const s = tr.locate(x, z, this.locHint, _tf);
      const gy = tr.heightAtST(s.s, s.t, x, z);
      // straw-bale walls: horizontal contact on the face toward the car, damped (straw gives) & grippy
      for (const b of tr.barriersAt(s.s)) {
        if (!tr.inSpan(s.s, b.s0, b.s1) || y - gy > b.h + 0.15) continue;
        // a metre of wall whose bottom bale has been knocked out (render/bales.js, 1.02 m per bale) is open
        if (b.open && b.open[Math.round(tr.wrapS(s.s - b.s0) / 1.02)]) continue;
        const bt = b.tAt ? b.tAt(s.s) : b.t, side = this.t >= bt ? 1 : -1, u = (s.t - bt) * side;   // u: distance from bale centreline toward the car
        if (u >= 0.25 || u < -0.9) continue;
        const pen = Math.min(0.3, 0.25 - u), i = s.idx, bnx = tr.rx[i] * side, bnz = tr.rz[i] * side;
        _b.crossVectors(_wW, _a).add(this.vel);
        let vn = _b.x * bnx + _b.z * bnz;
        if (-vn > wallV) { wallV = Math.max(0, -vn); wallKind = b.fence ? 'fence' : 'bale'; }
        if (vn < 0) {
          // the hardest arrival into a bale wall this frame (read and cleared by render/bales.js; no effect here)
          if (!b.fence && -vn > (this.baleEvt ? this.baleEvt.v : 0.8)) {
            const e = this.baleEvt || (this.baleEvt = {});
            e.b = b; e.s = s.s; e.v = -vn; e.nx = bnx; e.nz = bnz; e.vx = this.vel.x; e.vz = this.vel.z; e.x = x; e.y = y; e.z = z;
          }
          // velocity-level contact: cancel the approach speed at this point (restitution 0.15), using the
          // effective mass of the rigid body at the contact (r x n through the body-frame inertia)
          const I = this.def.inertia, m = this.totalMass * 0.88;
          // bales crush and spread the load along the tub, so the impulse acts at CG height (yaw only, no flip)
          _h.set(_a.x, 0, _a.z);
          _e.set(0, _a.z * bnx - _a.x * bnz, 0);                               // r_h x n (n horizontal)
          this.q.invRotate(_e, _f); _f.x /= I.roll; _f.y /= I.yaw; _f.z /= I.pitch;  // I^-1 (r x n), body
          this.q.rotate(_f, _c); _g.crossVectors(_c, _h);                          // (I^-1 (r x n)) x r, world
          // crushable nose & displaced straw: the contact patch spreads, so only ~1/3 of the point-impulse
          // moment reaches the tub (a rigid point impact would spin the car like a top)
          const AM = 0.35, k = 1 / m + AM * (_g.x * bnx + _g.z * bnz);
          const j = -1.05 * vn / k;
          this.vel.x += bnx * j / m; this.vel.z += bnz * j / m;
          this.w.x += AM * _f.x * j; this.w.y += AM * _f.y * j; this.w.z += AM * _f.z * j;
          this.q.rotate(this.w, _wW); vn = 0;
        }
        // positional correction so a deep, fast arrival never leaves the car inside the straw
        if (pen > 0.05) { this.pos.x += bnx * (pen - 0.05) * 0.2; this.pos.z += bnz * (pen - 0.05) * 0.2; }
        _b.crossVectors(_wW, _a).add(this.vel);
        const fn = Math.min(70000, Math.max(0, 150000 * pen - 16000 * Math.min(vn, 0)));
        const tx = _b.x - vn * bnx, ty = _b.y, tz = _b.z - vn * bnz, tl = Math.hypot(tx, ty, tz) || 1;
        const ff = Math.min(0.7 * fn, 5000 * tl);
        _c.set(bnx * fn - tx / tl * ff, -ty / tl * ff, bnz * fn - tz / tl * ff);
        F.add(_c); _d.crossVectors(_a, _c); T.add(_d);

      }
      // buildings (pit counter, garages): horizontal contact on the nearest face. The outer 0.3 m of brickwork
      // crumbles (the force it can take is limited, so it soaks up some of the hit); past that it is solid.
      for (const k of tr.blocksAt(s.s)) {
        if (!tr.inSpan(s.s, k.s0, k.s1) || s.t < k.t0 || s.t > k.t1 || y - gy > k.h) continue;
        const d0 = tr.wrapS(s.s - k.s0), d1 = (k.s1 - k.s0) - d0, e0 = s.t - k.t0, e1 = k.t1 - s.t, m = Math.min(d0, d1, e0, e1), i = s.idx;
        const fx = Math.cos(tr.hd[i]), fz = Math.sin(tr.hd[i]);
        const bnx = m === d0 ? -fx : m === d1 ? fx : m === e0 ? -tr.rx[i] : tr.rx[i], bnz = m === d0 ? -fz : m === d1 ? fz : m === e0 ? -tr.rz[i] : tr.rz[i];
        _b.crossVectors(_wW, _a).add(this.vel);
        const vn = _b.x * bnx + _b.z * bnz;
        if (-vn > wallV) { wallV = Math.max(0, -vn); wallKind = 'brick'; }
        if (vn < 0) {
          if (-vn > (this.wallEvt ? this.wallEvt.v : 3)) { const e = this.wallEvt || (this.wallEvt = {}); e.v = -vn; e.nx = bnx; e.nz = bnz; e.vx = this.vel.x; e.vz = this.vel.z; e.x = x; e.y = y; e.z = z; }
          const I = this.def.inertia, mm = this.totalMass * 0.88, AM = 0.35;
          _h.set(_a.x, 0, _a.z); _e.set(0, _a.z * bnx - _a.x * bnz, 0);
          this.q.invRotate(_e, _f); _f.x /= I.roll; _f.y /= I.yaw; _f.z /= I.pitch;
          this.q.rotate(_f, _c); _g.crossVectors(_c, _h);
          const kk = 1 / mm + AM * (_g.x * bnx + _g.z * bnz);
          let j = -1.1 * vn / kk;
          if (m < 0.3) j = Math.min(j, 220000 * dt);   // crumbling brick: at most ~220 kN at any one point
          this.vel.x += bnx * j / mm; this.vel.z += bnz * j / mm;
          this.w.x += AM * _f.x * j; this.w.y += AM * _f.y * j; this.w.z += AM * _f.z * j;
          this.q.rotate(this.w, _wW);
        }
        if (m > 0.3) { const c = Math.min(0.05, (m - 0.3) * 0.2); this.pos.x += bnx * c; this.pos.z += bnz * c; }
      }
      if (gy - y <= 0) continue;
      // true local surface normal (banks, crests), penetration measured along it and capped so a deep
      // landing can't produce an explosive spring force
      tr.surface(x, z, s.idx, _tf);
      const nx = _tf.nx, ny = _tf.ny, nz = _tf.nz;
      const pen = Math.min(0.25, (gy - y) * ny);
      _b.crossVectors(_wW, _a).add(this.vel);
      const vn = _b.x * nx + _b.y * ny + _b.z * nz;
      // earth banks behave like soil: heavily damped (the car ploughs in rather than bouncing off)
      const soil = Math.abs(s.t) > tr.half + 1;
      let fn = 160000 * pen - (soil ? 26000 : 9000) * Math.min(vn, 0);
      fn = Math.min(Math.max(0, fn), 90000);
      // friction
      const tx = _b.x - vn * nx, ty = _b.y - vn * ny, tz = _b.z - vn * nz, tl = Math.hypot(tx, ty, tz) || 1;
      const ff = Math.min((soil ? 0.85 : 0.55) * fn, 4000 * tl);
      _c.set(nx * fn - tx / tl * ff, ny * fn - ty / tl * ff, nz * fn - tz / tl * ff);
      F.add(_c); _d.crossVectors(_a, _c); T.add(_d);
      imp += fn * dt;
      // where the floor is grinding on a hard surface (read by the sparks; does not feed back into the physics)
      if (!soil && fn > (this.sparkFn || 0)) { this.sparkFn = fn; (this.sparkAt || (this.sparkAt = new V3())).set(x, gy, z); }
    }
    this.scrape = imp;   // the floor grinding on the ground (a continuous sound); barriers only bump, below
    // barrier bump: one event when contact begins (after ~0.3 s clear of every barrier), or when a fresh hard
    // arrival lands while already touching (another corner swinging in) - never for staying in contact
    this._bumpT = (this._bumpT ?? 1) + dt;
    if (wallV >= 0) {
      if ((this._wallFree > 0.3 && wallV > 0.4) || (wallV > 2.5 && this._bumpT > 0.25)) {
        this.bumpEvt = (this.bumpEvt || 0) + 1; this.bumpV = wallV; this.bumpKind = wallKind; this._bumpT = 0;
      }
      this._wallFree = 0;
    } else this._wallFree = (this._wallFree ?? 1) + dt;
  }

  // ------------------------------------------------------------------------------- powertrain
  powertrain(dt) {
    const d = this.def, ed = d.engine, eng = this.engine, ctrl = this.ctrl, gb = d.gearbox;
    const W = this.wheels;
    // shift sequencing
    if (this.shiftT > 0) {
      this.shiftT -= dt;
      if (this.shiftT <= 0) { this.gear = this.targetGear; this.shiftT = 0; }
    }
    if (this.grind > 0) this.grind -= dt;
    const shifting = this.shiftT > 0;
    const Gr = this.gearRatio(this.gear);
    const rearOm = (W[2].omega + W[3].omega) / 2;
    const rpm = eng.omega * RPM;

    // --- throttle processing (driver + assists)
    let thr = clamp(ctrl.throttle, 0, 1);
    if (shifting && this.assists.autoBlip) {
      if (this.shiftDir > 0) thr = 0; // lift on upshift
      else { const tg = rearOm * this.gearRatio(this.targetGear); thr = clamp((tg - eng.omega) * 0.02, 0, 1); }
    }
    // idle control (slide-throttle stop / hand-set idle)
    const idleThr = clamp((ed.idle - rpm) / 900, 0, 0.14);
    thr = Math.max(thr, idleThr);
    eng.throttle += (thr - eng.throttle) * Math.min(1, dt * 40); // throttle linkage + manifold lag

    // --- engine torque
    let Te = 0;
    if (eng.running) {
      let full = interp(ed.torque, rpm) * this.mech.engineHealth;
      eng.misfire = 0;
      if (rpm > ed.floatRpm) { // valve float: power collapses, rough running
        const f = clamp(1 - (rpm - ed.floatRpm) / 900, 0.05, 1);
        full *= f; eng.misfire = 1 - f;
      }
      const a = Math.pow(eng.throttle, 0.85);
      const pump = ed.pump[0] + ed.pump[1] * rpm + ed.pump[2] * rpm * rpm;
      Te = a * full - (1 - a) * pump;
      if (rpm < ed.stall) eng.running = false;
      // fuel
      const P = Math.max(0, Te * eng.omega);
      this.fuelL = Math.max(0, this.fuelL - P * ed.bsfc / 3.6e6 / d.fuel.density * dt);
      if (this.fuelL <= 0) eng.running = false;
      eng.load = clamp(a, 0, 1);
      // mechanical damage from over-revving
      // the limit belongs to the engine: 600 rpm past its valve float (10,900 for the Kentblock, higher for the V12)
      const over = ed.floatRpm + 600;
      if (this.mech.damage && rpm > over) { this.mech.overRevT += dt * (rpm - over) / 400; if (this.mech.overRevT > 1.5) this.mech.engineHealth = Math.max(0.35, this.mech.engineHealth - dt * 0.2); }
    } else {
      Te = -(ed.pump[0] + ed.pump[1] * rpm + ed.pump[2] * rpm * rpm) - 25;
      eng.load = 0;
      if (this.mech.seized) Te = eng.omega > 0.5 ? -2500 : -eng.omega * ed.inertia / dt;   // locked solid: stops within a few revs
      else if (ctrl.starter && !this.mech.failed) { Te = 160; if (rpm > 1800 && this.fuelL > 0) eng.running = true; }
    }
    // gearbox drag + efficiency loss
    Te -= (1 - gb.efficiency) * Math.abs(this.clutchLambda / dt) + 0.004 * eng.omega * (Gr !== 0 ? 1 : 0.3);
    eng.torque = Te;

    // --- clutch engagement
    let engage;
    if (this.assists.autoClutch) {
      if (shifting || Gr === 0) engage = Gr === 0 ? 0 : 0;
      else {
        const wheelRpm = Math.abs(rearOm * Gr) * RPM;
        // launch: progressive bite with revs; anti-stall: open below idle
        const launch = smoothstep(ed.idle + 2000, ed.idle + 4000, rpm) * clamp(0.3 + ctrl.throttle, 0, 1);
        // lock up once the clutch plates are (nearly) synchronised, never by surprise
        const sync = wheelRpm > ed.idle + 300 ? smoothstep(-1600, -150, wheelRpm - rpm) : 0;
        engage = Math.max(launch, sync);
        if (wheelRpm < ed.idle - 300 && ctrl.throttle < 0.1) engage = 0;
      }
      engage = Math.max(engage, 0) * (1 - clamp(ctrl.clutch, 0, 1));
    } else {
      engage = 1 - smoothstep(0.15, 0.85, clamp(ctrl.clutch, 0, 1));
      if (shifting) engage = 0;
    }
    this.clutchCap = engage * gb.clutchTorque;

    // --- explicit torque integration
    const Ie = ed.inertia;
    eng.omega += Te / Ie * dt;
    for (const w of W) w.omega += w.Tt / w.I * dt;

    // --- constraint solve (sequential impulses)
    const capC = this.clutchCap * dt;
    const Tin = Math.abs(this.clutchLambda / dt) * Math.abs(Gr);
    const power = this.clutchLambda < 0;
    const capD = (d.diff.preload + (power ? d.diff.rampPower : d.diff.rampCoast) * Tin) * dt;
    let lc = 0, ld = 0;
    for (const w of W) w.lambdaB = 0;
    const L = W[2], R = W[3];
    const haveClutch = Gr !== 0 && capC > 0;
    const meffC = haveClutch ? 1 / (1 / Ie + Gr * Gr / 4 / L.I + Gr * Gr / 4 / R.I) : 0;
    const meffD = 1 / (1 / L.I + 1 / R.I);
    for (let it = 0; it < 10; it++) {
      // brakes & rolling resistance (friction to ground frame)
      for (const w of W) {
        const cap = (w.brakeT + w.Trr) * dt;
        if (cap <= 0) continue;
        const old = w.lambdaB;
        w.lambdaB = clamp(old - w.omega * w.I, -cap, cap);
        w.omega += (w.lambdaB - old) / w.I;
      }
      if (haveClutch) {
        const cd = eng.omega - Gr * (L.omega + R.omega) / 2;
        const old = lc;
        lc = clamp(old - cd * meffC, -capC, capC);
        const dl = lc - old;
        eng.omega += dl / Ie; L.omega -= dl * Gr / 2 / L.I; R.omega -= dl * Gr / 2 / R.I;
      }
      {
        const cd = L.omega - R.omega;
        const old = ld;
        ld = clamp(old - cd * meffD, -capD, capD);
        const dl = ld - old;
        L.omega += dl / L.I; R.omega -= dl / R.I;
      }
    }
    this.clutchLambda = lc; this.diffLambda = ld;
    if (eng.omega < 0) eng.omega = 0;
    this.clutchSlip = haveClutch ? (eng.omega - Gr * (L.omega + R.omega) / 2) : 0;
    // brake temperatures (very simple, for the HUD/fade)
    for (const w of W) {
      const p = Math.abs(w.lambdaB / dt * w.omega);
      w.brakeTemp += (p * 0.0016 - (w.brakeTemp - 30) * (0.02 + 0.0009 * this.speed)) * dt * 3;
    }
  }

  // telemetry snapshot (for HUD/audio)
  wheelSpeedKmh() { return this.vfw * 3.6; }
}
