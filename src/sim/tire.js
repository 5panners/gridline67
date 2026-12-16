// Tyre model: normalised combined-slip Magic Formula with load sensitivity, transient slip
// (relaxation length), a two-node thermal model (tread / carcass) and pneumatic trail.
import { clamp } from './vec.js';

function mf(B, C, E, s) {
  const bs = B * s;
  return Math.sin(C * Math.atan(bs - E * (bs - Math.atan(bs))));
}
// Find B so the curve peaks at normalised slip 1
function solveB(C, E) {
  // bisection on the slope at s = 1 (positive → peak lies beyond 1 → increase B)
  let lo = 0.05, hi = 30;
  for (let i = 0; i < 80; i++) {
    const B = (lo + hi) / 2;
    const d = mf(B, C, E, 1.0001) - mf(B, C, E, 0.9999);
    if (d > 0) lo = B; else hi = B;
  }
  return (lo + hi) / 2;
}

export class TireModel {
  constructor(p) {
    this.p = p;
    this.Bx = solveB(p.Cx, p.Ex);
    this.By = solveB(p.Cy, p.Ey);
    // cornering-stiffness-like slope at origin (per unit normalised slip) for small-slip limit
    this.slopeX = this.Bx * p.Cx * (1 - p.Ex) + 1e-9;
    this.slopeY = this.By * p.Cy * (1 - p.Ey) + 1e-9;
  }

  // Temperature → grip multiplier. Cross-ply 1960s rubber: broad window around ~80°C.
  thermalGrip(T) {
    const p = this.p, d = (T - p.tOpt) / p.tWindow;
    return clamp(1 - p.tLoss * d * d, 0.72, 1.0);
  }

  // Compute forces. st: wheel state with kappa, tanA, tread temp. Returns into out.
  forces(Fz, st, surfGrip, out) {
    const p = this.p;
    if (Fz <= 0) { out.fx = 0; out.fy = 0; out.mz = 0; out.rho = 0; return out; }
    const dfz = (Fz - p.Fz0) / p.Fz0;
    const g = surfGrip * this.thermalGrip(st.tTread) * (1 - 0.35 * st.wear) * st.gripMul;
    const mux = Math.max(0.3, p.mux * (1 - p.loadSens * dfz)) * g;
    const muy = Math.max(0.3, p.muy * (1 - p.loadSens * dfz)) * g;
    const kpk = p.kappaPk * (1 + 0.08 * dfz);
    const apk = p.alphaPk * (1 + 0.12 * dfz);
    const sx = st.kappa / kpk, sy = st.tanA / apk;
    const rho = Math.sqrt(sx * sx + sy * sy);
    let fxn, fyn;
    if (rho < 1e-6) { fxn = this.slopeX * sx; fyn = this.slopeY * sy; }
    else {
      // blend normalised curves by slip direction so pure-slip shapes are kept
      const cx = sx / rho, cy = sy / rho;
      const Fx = mf(this.Bx, p.Cx, p.Ex, rho), Fy = mf(this.By, p.Cy, p.Ey, rho);
      fxn = Fx * cx; fyn = Fy * cy;
    }
    out.fx = mux * Fz * fxn;
    out.fy = -muy * Fz * fyn;
    // pneumatic trail collapses as the tyre saturates
    const trail = p.trail * clamp(1 - Math.abs(sy) * 0.85, -0.15, 1);
    out.mz = -out.fy * trail; // aligning (positive steers wheel toward slip direction)
    out.rho = rho; out.mu = muy;
    return out;
  }
}

// Advance slip states with first-order relaxation (stable at any speed: exact exponential)
export function updateSlip(st, Vx, Vy, omegaR, p, dt) {
  const aVx = Math.abs(Vx);
  const Vsx = omegaR - Vx;
  // relaxation length shrinks at parking speeds (carcass deflection settles faster than it rolls out),
  // which removes the classic low-speed slip/force limit cycle of first-order transient models
  const lsf = clamp(aVx / 6, 0.15, 1);
  // longitudinal
  {
    const sig = p.relaxX * lsf, rate = aVx / sig;
    if (aVx > 0.5) { const kss = Vsx / aVx, e = Math.exp(-rate * dt); st.kappa = kss + (st.kappa - kss) * e; }
    else st.kappa += (Vsx - aVx * st.kappa) / sig * dt;
    st.kappa = clamp(st.kappa, -1.0, 3.0);
  }
  // lateral (tan alpha), sign: positive when contact patch slides to the right
  {
    const sig = p.relaxY * lsf, rate = aVx / sig;
    if (aVx > 0.5) { const ass = Vy / aVx, e = Math.exp(-rate * dt); st.tanA = ass + (st.tanA - ass) * e; }
    else st.tanA += (Vy - aVx * st.tanA) / sig * dt;
    st.tanA = clamp(st.tanA, -3, 3);
  }
  st.vsx = Vsx; st.vsy = Vy;
}

// Two-node thermal model and wear
export function updateThermal(st, fx, fy, Fz, Vx, p, env, surf, dt) {
  const v = Math.abs(Vx);
  const slipPower = Math.abs(fx * st.vsx) + Math.abs(fy * st.vsy);
  const qIn = slipPower * p.heatFrac + p.hysteresis * Fz * v;
  const qTreadAir = p.hTread * (1 + 0.045 * v) * (st.tTread - env.airTemp);
  const qTreadRoad = p.hRoad * (st.tTread - env.trackTemp) * (surf === 0 ? 1 : 0.6) * (Fz > 0 ? 1 : 0);
  const qCond = p.hCond * (st.tTread - st.tCarcass);
  st.tTread += (qIn - qTreadAir - qTreadRoad - qCond) / p.cTread * dt;
  st.tCarcass += (qCond - p.hCarcass * (1 + 0.02 * v) * (st.tCarcass - env.airTemp)) / p.cCarcass * dt;
  st.wear = Math.min(1, st.wear + slipPower * p.wearRate * dt);
}
