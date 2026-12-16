import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track);
const car = world.addCar(cdef, { ai: { skill: +(process.argv[2]||0.97) }, fuel: 40 });
const ai = world.drivers[0];
car.place(track.length - 150, 0, 0);
const rows = {}; let lapIdx = 0;
for (let i = 0; i < 1000 * 600 && car.timing.laps.length < 4; i++) {
  world.step(1/1000);
  if (i % 50 === 0 && car.timing.laps.length >= 2) {
    const b = Math.floor(car.s / 100);
    if (!rows[b]) rows[b] = { v: car.vfw*3.6, vt: ai.targetSpeed(car.s)*3.6, t: car.t, off: track.lineOffset(car.s), aF: car.wheels[0].st.tanA, aR: car.wheels[2].st.tanA, g: car.gearLabel(), thr: car.ctrl.throttle, brk: car.ctrl.brake, st: car.ctrl.steer, tc: ai.tc };
  }
}
const names = track.corners.map(c => [c.name, c.s0, c.s1]);
for (const k of Object.keys(rows).map(Number).sort((a,b)=>a-b)) {
  const r = rows[k]; const s = k * 100; const cn = names.find(n => s + 100 > n[1] && s < n[2]);
  console.log(`${String(s).padStart(4)} ${(cn?cn[0]:'').padEnd(9)} v=${r.v.toFixed(0).padStart(3)} tgt=${r.vt.toFixed(0).padStart(3)} t=${r.t.toFixed(1).padStart(5)} line=${r.off.toFixed(1).padStart(5)} g=${r.g} thr=${r.thr.toFixed(2)} brk=${r.brk.toFixed(2)} st=${r.st.toFixed(2)} aF=${r.aF.toFixed(2)} aR=${r.aR.toFixed(2)} tc=${r.tc.toFixed(2)}`);
}
console.log('laps', car.timing.laps.map(t=>t.toFixed(2)));
