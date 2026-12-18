// Cool-down lap check: a 1-lap race, logs speeds after the flag and any contacts (racing / finished).
// Usage: node tools/cooltest.mjs [cars=6]
import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import trim from '../src/data/ai/silverstone1967_lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track, { mode: 'race', laps: 1 });
const N = +(process.argv[2] || 6);
for (let i = 0; i < N; i++) { const c = world.addCar(cdef, { ai: { skill: 0.95, trim }, fuel: 60, name: 'AI' + i }); const g = track.gridSlot(i); c.place(g.s, g.t, 0); }
world.raceState = 'countdown'; world.raceClock = 3;
let doneAt = null, next = 0;
for (let i = 0; i < 1000 * 400; i++) {
  world.step(1 / 1000);
  for (const c of world.cars) { if ((c._ci ?? 0) !== c.collisionImpulse) { if (c.collisionImpulse - (c._ci ?? 0) > 50) console.log("CONTACT", world.time.toFixed(1), c.name, c.timing.finished ? "finished" : "racing", (c.speed * 2.237).toFixed(0)); c._ci = c.collisionImpulse; } }
  if (doneAt == null && world.finishOrder.length === N) doneAt = world.time;
  if (world.finishOrder.length && world.time >= next) { next = world.time + 3; console.log(world.time.toFixed(0), world.cars.map(c => `${c.name}${c.timing.finished ? '*' : ''}:${(c.speed * 2.237).toFixed(0)}`).join(' ')); }
  if (doneAt != null && world.time > doneAt + 30) break;
}
for (const c of world.cars) console.log(c.name, 'impulse', c.collisionImpulse.toFixed(0));
