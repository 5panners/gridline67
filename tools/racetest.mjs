import tdef from '../src/data/tracks/silverstone1967.js';
import cdef from '../src/data/cars/lotus49.js';
import trim from '../src/data/ai/silverstone1967_lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const track = new Track(tdef);
const world = new World(track, { mode: 'race', laps: 3 });
const N = 10;
for (let i = 0; i < N; i++) {
  const c = world.addCar(cdef, { ai: { skill: 0.94 + Math.random() * 0.06, trim, lineBias: (Math.random() - 0.5) * 0.8 }, fuel: 60, name: 'AI' + i });
  const row = Math.floor(i / 2), col = i % 2;
  c.place(track.length - 20 - row * 8 - col * 4, col ? -3 : 3, 0);
}
world.raceState = 'countdown'; world.raceClock = 3;
const t0 = performance.now(); let contacts = 0;
for (let i = 0; i < 1000 * 330 && world.finishOrder.length < N; i++) {
  world.step(1 / 1000);
  if (i % 30000 === 0) console.log(world.time.toFixed(0), world.standings().map(c => `${c.name}:${c.timing.lap}`).join(' '));
}
console.log('cpu ms', (performance.now() - t0).toFixed(0), 'sim', world.time.toFixed(0));
for (const c of world.standings()) console.log(c.name, c.timing.laps.map(t => t.toFixed(2)).join(' '), 'impulse', c.collisionImpulse.toFixed(0));
