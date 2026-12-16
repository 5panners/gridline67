// straight-line launch with no steering: checks auto clutch & yaw stability
import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track, { mode: 'practice' });
const car = world.addCar(cdef, { fuel: 60 });
car.place(track.length - 160, +(process.argv[2] || -3), 0); car.gear = 2; car.targetGear = 2;
let tc = 1;
function tcStep(car, tc, dt) {
  const W = car.wheels, v = car.speed;
  let slip = 0;
  for (const w of [W[2], W[3]]) slip = Math.max(slip, v > 8 ? w.st.kappa : w.st.vsx / 8);
  const a = Math.max(Math.abs(W[2].st.tanA), Math.abs(W[3].st.tanA));
  const err = 0.10 - slip - Math.max(0, a - 0.09) * 1.5;
  return Math.max(0.12, Math.min(1, tc + dt * (err > 0 ? Math.min(2.5, err * 25) : err * 30)));
}
for (let i = 0; i < 9000; i++) {
  const W = car.wheels; tc = tcStep(car, tc, 0.001);
  car.ctrl.throttle = Math.min(Math.min(1, i / 300), process.argv[3] ? 1 : tc);
  if (car.rpm > 9800 && car.gear < 6 && car.shiftT <= 0) car.shiftUp();
  world.step(1 / 1000);
  if (i % (process.env.EV ? +process.env.EV : 250) === 0 && i <= (process.env.UNTIL ? +process.env.UNTIL : 1e9)) console.log(`t=${world.time.toFixed(2)} v=${(car.speed * 3.6).toFixed(0)} g=${car.gearLabel()} rpm=${car.rpm.toFixed(0)} thr=${car.ctrl.throttle.toFixed(2)} cl=${car.clutchCap?.toFixed?.(0)} fx=${W[2].fx.toFixed(0)} om=${W[2].omega.toFixed(1)} kR=${W[2].st.kappa.toFixed(2)}/${W[3].st.kappa.toFixed(2)} aR=${W[2].st.tanA.toFixed(3)} tpos=${car.t.toFixed(2)} yawRate=${car.w.y.toFixed(3)} FzR=${W[2].Fz.toFixed(0)}/${W[3].Fz.toFixed(0)} s=${car.s.toFixed(0)} fx=${W[2].fx.toFixed(0)} om=${W[2].omega.toFixed(1)}`);
}
