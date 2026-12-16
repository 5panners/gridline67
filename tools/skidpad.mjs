// Flat infinite plane for open-loop vehicle dynamics tests
import cdef from '../src/data/cars/lotus49.js';
import { Car } from '../src/sim/car.js';
const flat = {
  length: 1e9, half: 1e9, rx: [0], rz: [1], hd:[0],
  frameAt(s, o = {}) { o.x = s; o.z = 0; o.y = 0; o.h = 0; o.rx = 0; o.rz = 1; o.k = 0; return o; },
  heightAtST() { return 0; }, boundaryAt() { return 1e9; },
  locate(x, z, h, o) { o.idx = 0; o.s = x; o.t = z; return o; },
  surface(x, z, h, o) { o.idx = 0; o.s = x; o.t = z; o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.surf = 0; return o; },
};
const env = { airTemp: 22, trackTemp: 30, airDensity: 1.17, windX: 0, windZ: 0 };
const [mode, a1, a2] = [process.argv[2] || 'steer', +(process.argv[3] || 0.05), +(process.argv[4] || 0.3)];
const car = new Car(cdef, flat, { fuel: 40 });
const v0 = mode === 'brake' ? 60 : 40;
car.place(0, 0, v0); car.gear = 5; car.targetGear = 5;
let t = 0;
const log = () => { const W = car.wheels; console.log(`t=${t.toFixed(2)} v=${(car.vfw*3.6).toFixed(1)} g=${car.gearLabel()} rpm=${car.rpm.toFixed(0)} r=${(-car.w.y).toFixed(3)} ay=${(car.accBody.z/9.81).toFixed(2)} ax=${(car.accBody.x/9.81).toFixed(2)} kap=${W.map(w=>w.st.kappa.toFixed(3)).join('/')} tanA=${W.map(w=>w.st.tanA.toFixed(3)).join('/')} Fz=${W.map(w=>w.Fz.toFixed(0)).join('/')} xmm=${W.map(w=>(w.x*1000).toFixed(0)).join('/')} rollRate=${car.w.x.toFixed(3)}`); };
for (let i = 0; i < 8000; i++) {
  const c = car.ctrl;
  if (mode === 'steer') { if (t > 0.5) c.steer = a1; c.throttle = a2; }
  if (mode === 'ramp') { c.steer = Math.min(0.5, t * a1); c.throttle = a2; }
  if (mode === 'brake') { c.throttle = 0; c.brake = t > 0.3 ? a1 : 0; }
  if (mode === 'accel') { c.throttle = 1; car.gear = 2+Math.min(4,Math.floor(t/1.5)); }
  car.step(0.001, env); t += 0.001;
  if (i % 400 === 0) log();
  if (!isFinite(car.pos.x)) { console.log('NaN'); break; }
}
