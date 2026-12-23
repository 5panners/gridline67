// Brabant BT24 (1967) — Ripley RB740 2996 cc 90° V8 (SOHC, exhausts inside the vee), Hewland 5-speed, cross-ply tyres.
// Published figures: ≈335 bhp at 8,000 rpm, 94 in wheelbase, 52.5 / 55 in track, ≈517 kg. The rest are engineering
// estimates for the class, and are labelled as such.
import lotus49 from './lotus49.js';

export default {
  id: 'bt24',
  name: 'Brabant BT24',
  year: 1967,
  era: '1960s',
  constructor: 'Brabant',
  engineName: 'Ripley RB740 2996cc V8',
  model: 'bt24',
  mass: 517,
  driverMass: 72,
  fuel: { capacity: 160, density: 0.74, x: -0.12, y: 0.02 },   // estimate: a thirsty-light engine needed less
  wheelbase: 2.388,
  trackF: 1.334, trackR: 1.397,
  frontWeight: 0.39,      // estimate
  cgHeight: 0.30,         // estimate
  inertia: { roll: 82, yaw: 560, pitch: 535 },                 // estimate: short, light and narrow
  susp: {
    front: { ...lotus49.susp.front, k: 12800, arb: 4000 },     // outboard coil-overs (rates estimated)
    rear: { ...lotus49.susp.rear, k: 18000, arb: 3000 },
  },
  tyres: lotus49.tyres,
  brakes: { maxTorque: 3000, bias: 0.6, discDia: 0.27 },
  steering: { maxAngle: 17, ackermann: 0.25, wheelRange: 180 },
  aero: { CdA: 0.63, ClAf: 0.05, ClAr: 0.04, cop: -0.1, height: 0.33 },   // small frontal area (estimate)
  engine: {
    idle: 2500, stall: 1000, redline: 8500, floatRpm: 9300, inertia: 0.11, bsfc: 0.29,
    // less power than the Kentblock or the Tran, but a broad, early spread of torque (Nm at the flywheel)
    torque: [[0, 65], [1000, 115], [2000, 172], [3000, 218], [4000, 256], [5000, 288], [5500, 300], [6000, 309], [6500, 314],
      [7000, 313], [7500, 307], [8000, 298], [8500, 276], [9000, 244], [9500, 205], [10000, 160]],
    pump: [10, 0.0032, 2.6e-7],
    sound: {
      type: 'v8flat', cylinders: 8, recording: 'dfv', pipeLen: [0.96, 0.96], intake: 0.45, mech: 0.45, rasp: 0.6,   // same recording, voiced lower and rounder
      tune: { sampleRpm: 6550, bass: 1.35, bright: 4700, rasp: 0.45, mech: 0.85 },
    },
  },
  gearbox: {
    ratios: [-2.9, 0, 2.75, 2.00, 1.58, 1.30, 1.09], // R, N, 1..5 (estimate, geared for ~8,500 rpm at Silverwood)
    final: 3.38, efficiency: 0.93, shiftTime: 0.17, type: 'H', clutchTorque: 600,
  },
  diff: { preload: 50, rampPower: 0.35, rampCoast: 0.22 },
  eye: [0.10, 0.49, 0],
  livery: { body: '#103824', stripe: '#ba9a58', number: '2', numberBg: '#ffffff', wheels: '#2c2d31', helmet: '#f0efe8' },
};
