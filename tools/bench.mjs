// Physics cost benchmark: a 21-car race for 20 s of sim time, headless. Reports ms of CPU per second of racing
// (at 60 fps the browser has ~16.7 ms a frame for everything; physics for one second must stay well under 1000 ms).
//   node tools/bench.mjs [cars=21] [seconds=20]
// (Math.random is seeded so runs are repeatable: the tyres' road-roughness phases use it)
{ let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }
import tdef from '../src/data/tracks/silverstone1967.js';
import lotus from '../src/data/cars/lotus49.js';
import ferrari from '../src/data/cars/ferrari312.js';
import trim from '../src/data/ai/silverstone1967_lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
const N = +(process.argv[2] || 21), S = +(process.argv[3] || 20);
const track = new Track(tdef), world = new World(track, { mode: 'race', laps: 3 });
for (let i = 0; i < N; i++) { const c = world.addCar(i % 4 === 2 ? ferrari : lotus, { ai: { skill: 0.95 + 0.045 * ((i * 7919) % 10) / 10, trim, lineBias: ((i * 37) % 9 - 4) * 0.18 }, fuel: 60, name: 'AI' + i }); const g = track.gridSlot(i); c.place(g.s, g.t, 0); }
world.raceState = 'countdown'; world.raceClock = 2;
for (let i = 0; i < 3000; i++) world.step(1 / 1000);   // warm up the JIT
const t0 = performance.now();
for (let i = 0; i < S * 1000; i++) world.step(1 / 1000);
const ms = performance.now() - t0;
console.log(`${N} cars: ${(ms / S).toFixed(0)} ms CPU per sim second (${(ms / S / 60).toFixed(2)} ms per 60 fps frame), lead lap ${world.standings()[0].timing.lap}, s ${world.standings()[0].s.toFixed(0)}`);
