// Bot laps of Francorbois for each car: lap times, top speed, revs, speed at each corner, worst line error and lightest wheel load.
import tdef from '../../src/data/tracks/spa1967.js';
import lotus from '../../src/data/cars/lotus49.js';
import fer from '../../src/data/cars/ferrari312.js';
import bt from '../../src/data/cars/bt24.js';
import { Track } from '../../src/sim/track.js';
import { World } from '../../src/sim/world.js';
import * as trimMod from '../../src/data/ai/spa1967_lotus49.js';
const only = process.argv[2], LAPS = +(process.argv[3] || 2), trim = process.argv[4] === 'raw' ? null : trimMod.default;
const track = new Track(tdef);
for (const def0 of [lotus, fer, bt]) {
  if (only && only !== 'all' && def0.id !== only) continue;
  const def = { ...def0, gearbox: { ...def0.gearbox, ...(tdef.gearing && tdef.gearing[def0.id]) } };
  const w = new World(track, {}), c = w.addCar(def, { ai: { skill: 0.97, trim }, fuel: 60 });
  c.place(track.length - 60, 0, 40); let top = 0, topS = 0, mr = 0, gmax = 0, off = 0, air = 0; const vs = {}, bad = {};
  for (let i = 0; i < 1000 * 300 * LAPS && c.timing.laps.length < LAPS; i++) {
    w.step(0.001); if (i % 10) continue;
    if (c.speed > top) { top = c.speed; topS = c.s; } mr = Math.max(mr, c.rpm); gmax = Math.max(gmax, c.gear - 1);
    if (Math.abs(c.t) > track.half) { off += 0.01; const k = Math.round(c.s / 50) * 50; bad[k] = (bad[k] || 0) + 1; }
    if (c.wheels.every((x) => !(x.Fz > 0))) air += 0.01;
    for (const k of track.corners) if (track.inSpan(c.s, k.s0, k.s1)) vs[k.name] = Math.min(vs[k.name] ?? 999, c.speed * 2.237);
  }
  console.log(def.id, 'laps', c.timing.laps.map((t) => (t / 60 | 0) + ':' + (t % 60).toFixed(1)).join(' '), 'top', (top * 2.237).toFixed(0), 'mph @', topS.toFixed(0), 'rpm', mr.toFixed(0), 'gear', gmax, 'off road s', off.toFixed(1), JSON.stringify(bad), 'airborne s', air.toFixed(2));
  console.log('  ', Object.entries(vs).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', '));
}
