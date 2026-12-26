// Adaptive bots against a stand-in for the player: a driver of fixed ability (skill × grip), with the odd mistake.
// node adapttest.mjs <player grip> <bots> <laps> [car]   → does the field settle round the player, and is it a race?
import { ERAS, CARS, RIVALS } from '../src/data/eras.js'; import { Track } from '../src/sim/track.js'; import { World } from '../src/sim/world.js'; import { botSettings, AdaptiveField } from '../src/sim/levels.js';
const [pg, n, laps] = process.argv.slice(2, 5).map(Number), pc = process.argv[5] || 'lotus49', ev = ERAS[0].events.find((e) => e.id === (process.env.EVENT || 'gb1967')), T = new Track(ev.track);
let sd = 7; Math.random = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
const geared = (d) => (ev.track.gearing ? { ...d, gearbox: { ...d.gearbox, ...ev.track.gearing[d.id] } } : d), w = new World(T, { mode: 'race', laps }), slot = Math.floor((n + 1) * 0.55); let me, k = 0;
for (let i = 0; i <= n; i++) { const g = T.gridSlot(i); let c; if (i === slot) c = me = w.addCar(geared(CARS[pc]), { ai: { ...botSettings(ev, 'medium', 3), skill: 1, gripUse: pg }, fuel: 60, name: 'You' }); else { const r = RIVALS[k % RIVALS.length]; c = w.addCar(geared(CARS[r.car] || ev.car), { ai: botSettings(ev, 'adaptive', k), fuel: 60, name: r.name }); k++; } c.place(g.s, g.t, 0); c.gear = c.targetGear = 2; }
const pd = w.drivers.find((d) => d.car === me), all = w.drivers; w.drivers = all.filter((d) => d !== pd); const A = new AdaptiveField(w, me, {}); w.drivers = all;
w.raceState = 'countdown'; w.raceClock = 3; const pos = [], est = [A.lap.toFixed(1)]; let L0 = 0;
for (let i = 0; i < 1000 * 420 * laps && !me.timing.finished; i++) { w.step(.001); if (i % 16 === 0) A.update(.016); if (me.timing.laps.length > L0) { L0++; est.push(A.lap.toFixed(1)); pos.push(w.standings().indexOf(me) + 1); } }
const f = (c) => c.timing.laps.slice(1).map((x) => x.toFixed(1)).join(' ');
console.log(`player grip ${pg} ${pc}: laps ${f(me)} | field's estimate ${est.join(' ')} | position ${pos.join(' ')} of ${n + 1}`); console.log('  ' + w.cars.filter((c) => c !== me).map((c) => c.def.id[0] + ':' + c.timing.laps.slice(-1).map((x) => x.toFixed(1))).join(' '));
