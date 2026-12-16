// fires the car into the banks at speed and different angles; flags runaway spin / energy gain
import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
let worst = 0; const stats = [];
for (const s0 of [300, 1200, 2400, 3300, 4000]) for (const ang of [0.15, 0.4, 0.8, 1.3]) for (const side of [-1, 1]) for (const v0 of [40, 70]) {
  const world = new World(track, { mode: 'practice' });
  const car = world.addCar(cdef, { fuel: 60 });
  car.place(s0, 0, v0);
  // yaw toward the bank
  const h = Math.atan2(car.vel.z, car.vel.x) + side * ang;
  car.q.setAxisAngle(0, 1, 0, -h); car.vel.set(Math.cos(h) * v0, 0, Math.sin(h) * v0);
  car.ctrl.throttle = 0.6;
  let maxW = 0, maxY = 0, maxV = 0, t = 0, fast = 0;
  for (let i = 0; i < 6000; i++) {
    world.step(1 / 1000);
    const w = Math.hypot(car.w.x, car.w.y, car.w.z); if (w > 8) fast++; if (w > maxW) { maxW = w; t = world.time; }
    maxY = Math.max(maxY, car.pos.y - track.heightAtST(car.s, car.t, car.pos.x, car.pos.z));
    maxV = Math.max(maxV, car.speed);
    if (!isFinite(car.pos.x)) { maxW = 1e9; break; }
  }
  worst = Math.max(worst, maxW);
  stats.push([maxW, maxY, fast]); if (process.env.V && fast > 2000) console.log(`fast=${fast} s=${s0} ang=${ang} side=${side} v=${v0}: maxW=${maxW.toFixed(1)} @${t.toFixed(2)} maxHeight=${maxY.toFixed(1)} maxV=${maxV.toFixed(0)}`);
}
console.log('worst spin rad/s', worst.toFixed(1));
const med = (k) => { const a = stats.map(x => x[k]).sort((p, q) => p - q); return `median ${a[a.length >> 1].toFixed(1)} p90 ${a[Math.floor(a.length * 0.9)].toFixed(1)} max ${a[a.length - 1].toFixed(1)}`; };
console.log('spin rad/s:', med(0)); console.log('height m:', med(1));
console.log('ms above 8 rad/s:', med(2));
