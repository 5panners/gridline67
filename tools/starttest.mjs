// standing start of a full AI grid: launch quality and first-corner contact
import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import trim from '../src/data/ai/silverstone1967_lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track, { mode: 'race', laps: 2 });
for (let i = 0; i < 11; i++) { const g = track.gridSlot(i); const c = world.addCar(cdef, { name: 'AI' + i, fuel: 60, ai: { skill: 0.95 + 0.045 * ((i * 7919) % 10) / 10, trim, lineBias: ((i * 37) % 9 - 4) * 0.18 } }); c.place(g.s, g.t, 0); c.gear = 2; c.targetGear = 2; }
world.raceState = 'countdown'; world.raceClock = 3;
for (let i = 0; i < 1000 * 200 && world.finishOrder.length < 11; i++) {
  world.step(1 / 1000);
  const t = world.time - 3;
  if ([0.5, 1, 2, 3, 4, 6, 10, 15, 20, 30, 45, 60].some(x => Math.abs(t - x) < 0.0005)) console.log('t+' + t.toFixed(1), world.cars.map(c => (c.speed * 3.6).toFixed(0) + '@' + c.s.toFixed(0) + ',' + c.t.toFixed(1)).join(' '));
}
for (const c of world.standings()) console.log(c.name, c.timing.laps.map(t => t.toFixed(2)).join(' '), 'impulse', c.collisionImpulse.toFixed(0));
