// drives the car into the outside straw-bale wall of every corner: it must not pass through
import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
let fails = 0;
for (const c of track.corners) for (const v0 of [20, 45]) for (const ang of [0.5, 1.2]) {
  const world = new World(track, { mode: 'practice' });
  const car = world.addCar(cdef, { fuel: 60 });
  const bt = -c.dir * (track.boundary - 2.4), sgn = Math.sign(bt);
  car.place(c.apex, bt - sgn * 8, v0);
  const h = Math.atan2(car.vel.z, car.vel.x) + sgn * ang;
  car.q.setAxisAngle(0, 1, 0, -h); car.vel.set(Math.cos(h) * v0, 0, Math.sin(h) * v0);
  let maxBeyond = -9, maxW = 0, fast = 0;
  for (let i = 0; i < 4000; i++) { world.step(1 / 1000); maxBeyond = Math.max(maxBeyond, (car.t - bt) * sgn); const wm = Math.hypot(car.w.x, car.w.y, car.w.z); maxW = Math.max(maxW, wm); if (wm > 8) fast++; }
  const ok = maxBeyond < 0;
  if (!ok) fails++;
  console.log(`${c.name.padEnd(9)} v=${v0} ang=${ang}: CG closest to bale line ${(-maxBeyond).toFixed(2)} m ${ok ? 'held' : 'PASSED THROUGH'}  final v=${(car.speed * 3.6).toFixed(0)} km/h  peak spin ${maxW.toFixed(1)} (>8 rad/s for ${fast} ms)`);
}
console.log(fails ? `${fails} failures` : 'all held');
