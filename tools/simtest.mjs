import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track, { mode: 'practice' });
const skill = +(process.argv[2] || 0.97);
const car = world.addCar(cdef, { ai: { skill }, fuel: 40 });
car.place(track.length - 150, 0, 0);
const t0 = performance.now();
let lastPrint = 0, maxSpeed = 0, minS=1e9;
for (let i = 0; i < 1000 * 400; i++) {
  world.step(1/1000);
  maxSpeed = Math.max(maxSpeed, car.speed);
  const win = process.argv[4] ? process.argv[4].split(',').map(Number) : null;
  if ((win && car.s > win[0] && car.s < win[1] && world.time - lastPrint >= 0.2) || (!win && world.time - lastPrint >= +(process.argv[3]||2))) {
    lastPrint = world.time;
    const W=car.wheels;
    console.log(`t=${world.time.toFixed(0)} s=${car.s.toFixed(0)} t=${car.t.toFixed(1)} v=${(car.speed*3.6).toFixed(0)} g=${car.gearLabel()} rpm=${car.rpm.toFixed(0)} thr=${car.ctrl.throttle.toFixed(2)} brk=${car.ctrl.brake.toFixed(2)} st=${car.ctrl.steer.toFixed(2)} off=${track.lineOffset(car.s).toFixed(1)} yaw=${(-car.w.y).toFixed(2)} kapR=${car.wheels[2].st.kappa.toFixed(2)} aR=${car.wheels[2].st.tanA.toFixed(2)} aF=${car.wheels[0].st.tanA.toFixed(2)} Fz=${W.map(w=>w.Fz.toFixed(0)).join('/')} T=${W.map(w=>w.st.tTread.toFixed(0)).join('/')} ay=${(car.accBody.z/9.81).toFixed(2)} ax=${(car.accBody.x/9.81).toFixed(2)} y=${car.pos.y.toFixed(2)}`);
  }
  if (car.timing.laps.length >= 3) break;
  if (!isFinite(car.pos.x)) { console.log('NaN!'); break; }
}
console.log('laps', car.timing.laps.map(t => t.toFixed(2)), 'vmax km/h', (maxSpeed*3.6).toFixed(0), 'cpu ms', (performance.now()-t0).toFixed(0), 'sim s', world.time.toFixed(1));
