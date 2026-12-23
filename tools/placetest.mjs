// Put a car down all round both circuits, standing and moving: it must settle, not jump.
import { ERAS } from '../src/data/eras.js'; import { Track } from '../src/sim/track.js'; import { World } from '../src/sim/world.js';
for (const ev of ERAS[0].events) { const T = new Track(ev.track); let worst = 0, at = 0, tilt = 1, bad = 0; for (let s = 5; s < T.length; s += T.length / 160) for (const t of [-3, 0, 3]) for (const v of [0, 40]) { const w = new World(T, {}), c = w.addCar(ev.car, {}); c.place(s, t, v); let h = 0;
  for (let i = 0; i < 500; i++) { c.ctrl.brake = v ? 0 : 1; w.step(.001); const u = c.pos.y - T.heightAtST(c.s, c.t, c.pos.x, c.pos.z); h = Math.max(h, u); } if (h > .42) bad++; if (h > worst) { worst = h; at = [Math.round(s), t, v]; } tilt = Math.min(tilt, c.q.rotate({ x: 0, y: 1, z: 0 }, {}).y); }
  console.log(ev.id, 'highest body', worst.toFixed(2), 'at', at, 'least upright', tilt.toFixed(3), 'over 0.42 m:', bad); }
