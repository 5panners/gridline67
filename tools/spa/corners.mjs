import tdef from '../../src/data/tracks/spa1967.js'; import { Track } from '../../src/sim/track.js';
const T = new Track(tdef); console.log('L', T.length, 'N', T.k.length);
for (const c of tdef.corners) { const d = Math.sign(c.angle); let best = 0, bs = 0; for (let s = c.s0 - 60; s < c.s1 + 60; s += 2) { const k = d * T.k[T.idx(s)]; if (k > best) { best = k; bs = s; } }
  let a = bs, b = bs; while (d * T.k[T.idx(a - 2)] > best * .3 && bs - a < 700) a -= 2; while (d * T.k[T.idx(b + 2)] > best * .3 && b - bs < 700) b += 2; let ang = 0; for (let s = a - 20; s < b + 20; s += 1) ang += T.k[T.idx(s)]; console.log(c.name, 'was', c.s0, c.s1, '| peak', bs, 'R', (1 / best).toFixed(0), 'span', a, b, 'ang', (ang * 57.3).toFixed(0)); }
