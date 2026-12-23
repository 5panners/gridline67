// Every car, bot-driven for five flying laps with engine damage off and on: lap times should be close to each other,
// and the same with damage on (a car must not wear its engine out just by being driven at its own shift points).
//   npx esbuild tools/cartest.mjs --bundle --platform=node --format=esm --outfile=/tmp/cartest.mjs && node /tmp/cartest.mjs
import tdef from '../src/data/tracks/silverstone1967.js';
import lotus from '../src/data/cars/lotus49.js';
import fer from '../src/data/cars/ferrari312.js';
import bt from '../src/data/cars/bt24.js';
import trim from '../src/data/ai/silverstone1967_lotus49.js';
import { Track } from '../src/sim/track.js';
import { World } from '../src/sim/world.js';
for (const def of [lotus, fer, bt]) for (const damage of [false, true]) {
  let s = 1; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const track = new Track(tdef), world = new World(track, { mode: 'race', laps: 6 });
  const c = world.addCar(def, { ai: { skill: 0.975, trim, lineBias: 0 }, fuel: 60, name: def.id, damage });
  const g = track.gridSlot(0); c.place(g.s, g.t, 0); world.raceState = 'countdown'; world.raceClock = 1;
  const laps = []; let lap = 1, top = 0, over = 0, maxG = 0, maxR = 0;
  for (let i = 0; i < 800000 && c.timing.lap < 6; i++) { world.step(1 / 1000); if (i % 20 === 0) { top = Math.max(top, c.speed); maxG = Math.max(maxG, c.gear - 1); maxR = Math.max(maxR, c.rpm); if (c.rpm > 10900) over += 0.02; }
    if (c.timing.lap > lap) { lap = c.timing.lap; laps.push(c.timing.last?.toFixed(1) + '@' + (c.mech.engineHealth * 100).toFixed(0) + '%'); } }
  console.log(def.id.padEnd(11), 'damage', damage ? 'on ' : 'off', laps.join(' '), '| top', (top * 2.237).toFixed(0), 'gear', maxG, 'maxrpm', maxR.toFixed(0), 's>10900', over.toFixed(0));
}
