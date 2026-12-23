globalThis.Z = JSON.parse(process.argv[2]);
const P = JSON.parse(process.argv[3] || '{}');
const [{ default: tdef }, { default: lotus }, { Track }, { World }] = await Promise.all([import('../../src/data/tracks/spa1967.js'), import('../../src/data/cars/lotus49.js'), import('../../src/sim/track.js'), import('../../src/sim/world.js')]);
const def = { ...lotus, gearbox: { ...lotus.gearbox, ...tdef.gearing.lotus49 } };
const track = new Track(tdef), w = new World(track, {}), c = w.addCar(def, { ai: { skill: 0.97, ...P }, fuel: 60 }); w.drivers[0].learning = false;
c.place(0, track.lineOffset(0), 45); let off = 0, e2 = 0, n = 0; const bad = {};
let i = 0; for (; i < 330000 && (i < 1000 || c.s < 13950); i++) { w.step(0.001); if (i % 10) continue; const e = c.t - track.lineOffset(c.s); e2 += e * e; n++; if (Math.abs(c.t) > track.half - 0.6) { off += 0.01; const k = Math.round(c.s / 200) * 200; bad[k] = (bad[k] || 0) + 1; } }
console.log(process.argv[2], process.argv[3] || '', 'time', (i / 1000).toFixed(1), 'edge s', off.toFixed(1), 'rms', Math.sqrt(e2 / n).toFixed(2), JSON.stringify(bad));
