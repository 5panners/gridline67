// Linus 49 (1967) — Kentblock DFV 2993 cc 90° V8, ZF 5-speed, Firestone cross-ply tyres.
// Values from period specifications where known; remainder engineering estimates for the class.
export default {
  id: 'lotus49',
  name: 'Linus 49',
  year: 1967,
  era: '1960s',
  constructor: 'Team Linus',
  engineName: 'Kentblock DFV 2993cc V8',
  // --- mass & geometry (body frame: x forward, y up, z right; origin at CG)
  mass: 501,              // dry, kg (rules minimum 500 kg)
  driverMass: 72,
  fuel: { capacity: 182, density: 0.74, x: -0.15, y: 0.02 }, // litres; tanks in tub sides & behind seat
  wheelbase: 2.413,       // 95 in
  trackF: 1.524, trackR: 1.549,
  frontWeight: 0.385,     // static fraction on front axle (with driver, ~half fuel)
  cgHeight: 0.305,
  inertia: { roll: 95, yaw: 620, pitch: 590 }, // kg m^2 incl. driver
  // --- suspension (wheel rates)
  susp: {
    front: { k: 13500, bump: 1300, rebound: 2100, bumpFast: 650, reboundFast: 1100, knee: 0.12,
      arb: 3800, travelBump: 0.055, travelDroop: 0.07, bumpStop: 120000, unsprung: 17,
      rollCentre: 0.045, anti: 0.18, camber: -0.6, camberGain: -9.0 /*deg per m*/ },
    rear: { k: 19000, bump: 1700, rebound: 2700, bumpFast: 850, reboundFast: 1400, knee: 0.12,
      arb: 3400, travelBump: 0.06, travelDroop: 0.08, bumpStop: 140000, unsprung: 23,
      rollCentre: 0.09, anti: 0.25, camber: -0.4, camberGain: -7.0 },
  },
  // --- tyres: Firestone Indy-pattern cross-ply, 1967
  tyres: {
    front: { radius: 0.287, width: 0.24, inertia: 0.85, Fz0: 1250, kt: 150000 },  // 10.0-15 front
    rear: { radius: 0.318, width: 0.36, inertia: 1.35, Fz0: 2100, kt: 185000 },   // 14.0-15 rear
    model: {
      mux: 1.30, muy: 1.24, loadSens: 0.14, Fz0: 1500,
      kappaPk: 0.13, alphaPk: 0.135,     // cross-ply: late, soft peak
      Cx: 1.45, Ex: 0.3, Cy: 1.35, Ey: -0.3,
      relaxX: 0.30, relaxY: 0.55,
      kt: 165000, ct: 260, trail: 0.045, camberThrust: 0.55, rollRes: 0.014,
      tOpt: 82, tWindow: 55, tLoss: 0.16,
      heatFrac: 0.11, hysteresis: 0.0028, hTread: 7.5, hRoad: 3, hCond: 25, cTread: 2600, cCarcass: 9000, hCarcass: 6,
      wearRate: 1.5e-10,
    },
  },
  brakes: { maxTorque: 3050, bias: 0.6, discDia: 0.27 }, // Girling, outboard front, inboard rear
  steering: { maxAngle: 17, ackermann: 0.25, wheelRange: 180 /* steering-wheel degrees each way at full lock (one turn lock to lock, ~10.6:1) */ },
  aero: { CdA: 0.70, ClAf: 0.06, ClAr: 0.04, cop: -0.1, height: 0.35 },
  engine: {
    idle: 3000, stall: 1100, redline: 9500, floatRpm: 10300, inertia: 0.115, bsfc: 0.30,
    // full-throttle torque at the flywheel (Nm). The DFV came "on cam" abruptly around 6500 rpm.
    torque: [[0, 60], [1000, 95], [2000, 140], [3000, 172], [4000, 198], [5000, 222], [6000, 248], [6500, 288],
      [7000, 318], [7500, 331], [8000, 336], [8500, 332], [9000, 322], [9500, 303], [10000, 274], [10500, 232], [11000, 185]],
    pump: [10, 0.0032, 2.6e-7], // closed-throttle drag: a + b rpm + c rpm^2 (Nm)
    sound: { type: 'v8flat', cylinders: 8, recording: 'dfv', pipeLen: [0.86, 0.86], intake: 0.5, mech: 0.35, rasp: 0.8 },
  },
  gearbox: {
    // ZF 5DS12 ratios as typically fitted for Silverwood; final drive in crownwheel
    ratios: [-2.9, 0, 2.86, 2.08, 1.64, 1.32, 1.11], // R, N, 1..5
    final: 3.70, efficiency: 0.93, shiftTime: 0.16, type: 'H', clutchTorque: 620,
  },
  diff: { preload: 50, rampPower: 0.35, rampCoast: 0.22 },
  // visual body parameters
  livery: { body: '#0d4f2b', stripe: '#f2c12e', number: '5', numberBg: '#ffffff', wheels: '#c9c2a6', helmet: '#1d2f6b' },
};
