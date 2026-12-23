// Bots learn Silverwood: each car alone, backing off 20 m sections where it slides or strays, creeping up where it is tidy.
// node train67.mjs <car> <skill> <laps> <json ai> → prints the tidiest quick lap's trims as JSON
import { ERAS, CARS } from '../src/data/eras.js'; import { Track } from '../src/sim/track.js'; import { World } from '../src/sim/world.js';
const [car, skill, laps, js] = process.argv.slice(2), ev = ERAS[0].events[0], T = new Track(ev.track), L = T.length, w = new World(T, {});
const c = w.addCar(CARS[car], { ai: { skill: +skill, ...JSON.parse(js) }, fuel: 60 }), d = w.drivers[0]; c.place(L - 300, 0, 40);
let n = 0, wide = 0, slide = 0, best = 1e9, res = null; const log = [];
for (let i = 0; n < +laps && i < 1000 * 100 * +laps; i++) { w.step(.001); if (i % 10 === 0) { wide += Math.max(0, Math.abs(c.t - T.lineOffset(c.s)) - 0.8) / 100; slide += Math.max(0, Math.abs(c.wheels[2].st.tanA) - 0.09) / 100; }
  if (c.timing.laps.length > n) { const t = c.timing.laps[n++], cost = t + wide * 1.5 + slide * 40; log.push(`${t.toFixed(2)}/${wide.toFixed(2)}/${slide.toFixed(3)}`); if (n > 2 && cost < best) { best = cost; res = Array.from(d.trim); } wide = slide = 0; c.fuel = 60; } }
console.log(JSON.stringify({ car, skill, best: +best.toFixed(2), log, trim: res.map((x) => +x.toFixed(3)) }));
