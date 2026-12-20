// Esferair 312/67 (1967) — Tipo 242 2989 cc 60° V12 (77 × 53.5 mm, three valves per cylinder,
// exhausts inside the vee), Esferair 5-speed, Firestone cross-ply tyres.
// Period figures where published (≈390 bhp at 10,500–10,800 rpm, 2400 mm wheelbase); the rest are
// engineering estimates for the class, and are labelled as such.
import lotus49 from './lotus49.js';

export default {
  id: 'ferrari312',
  name: 'Esferair 312/67',
  year: 1967,
  era: '1960s',
  constructor: 'Esferair',
  engineName: 'Esferair Tipo 242 2989cc V12',
  model: 'ferrari312',
  mass: 540,              // dry, kg — heavier than the Lotus (longer V12, more fuel)
  driverMass: 72,
  fuel: { capacity: 195, density: 0.74, x: -0.1, y: 0.02 },
  wheelbase: 2.4,
  trackF: 1.46, trackR: 1.48,   // estimate
  frontWeight: 0.37,      // estimate: the long V12 puts more mass behind the driver
  cgHeight: 0.315,
  inertia: { roll: 98, yaw: 690, pitch: 660 }, // longer engine → more yaw/pitch inertia (estimate)
  susp: {
    front: { ...lotus49.susp.front, k: 13000, arb: 3600 },   // rocker-arm inboard springs
    rear: { ...lotus49.susp.rear, k: 19500, arb: 3200 },
  },
  tyres: lotus49.tyres,     // Esferair also ran Firestone in 1967
  brakes: { maxTorque: 3100, bias: 0.6, discDia: 0.27 },
  steering: { maxAngle: 17, ackermann: 0.25, wheelRange: 180 },
  aero: { CdA: 0.68, ClAf: 0.05, ClAr: 0.04, cop: -0.1, height: 0.35 },
  engine: {
    idle: 3400, stall: 1300, redline: 10800, floatRpm: 11600, inertia: 0.105, bsfc: 0.31,
    // a high-revving, peaky V12: softer than the DFV below 7,000, stronger past 10,000 (Nm at the flywheel)
    torque: [[0, 50], [1000, 80], [2000, 112], [3000, 142], [4000, 168], [5000, 192], [6000, 218], [7000, 248],
      [8000, 274], [8500, 284], [9000, 290], [9500, 289], [10000, 282], [10500, 266], [11000, 244], [11500, 210], [12000, 170]],
    pump: [11, 0.0034, 2.4e-7],
    sound: {
      type: 'v12', cylinders: 12, recording: 'dfv',   // same real recording as the Lotus, re-voiced as a V12 below
      // V12 voicing: short primaries in the vee, twice the firing rate of the V8 — the high, smooth wail
      tune: { sample: 1, sampleLevel: 1, sampleLo: 3700, sampleRpm: 4170, sampleSmooth: 0.55, sampleHarm: 1.0, sampleWail: 6, sampleWailHz: 2600, sampleLowCut: 140,
        pipeLen: 0.6, collector: 0.45, reflect: 0.55, tone: 0.42, pulseWidth: 0.8, ring: 950, ringMix: 0.3,
        pulseNoise: 0.08, rasp: 0.45, bass: 0.5, bright: 9500, rumble: 0.07, intake: 0.55, mech: 0.55, whine: 0.45 },
    },
  },
  gearbox: {
    ratios: [-3.0, 0, 2.82, 2.05, 1.62, 1.33, 1.10], // R, N, 1..5 (estimate, geared for ~10,800 rpm at Silverwood)
    final: 4.25, efficiency: 0.93, shiftTime: 0.17, type: 'H', clutchTorque: 600,
  },
  diff: { preload: 50, rampPower: 0.35, rampCoast: 0.22 },
  // cockpit camera (body frame, m from the CG)
  eye: [0.26, 0.48, 0],
  livery: { body: '#c41510', stripe: '#b3120e', number: '8', numberBg: '#ffffff', wheels: '#b8aa86', helmet: '#f0efe8' },
};
