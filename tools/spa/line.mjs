// Centreline samples (4 m) for line.py, which solves the racing line. Usage: node line.mjs out.json
import fs from 'fs';
import def from '../../src/data/tracks/spa1967.js';
import { Track } from '../../src/sim/track.js';
const tr = new Track({ ...def, line: new Array(Math.round(def.length / 4)).fill(0) }), m = tr.line.m, st = tr.line.st, f = {}, out = [];
for (let i = 0; i < m; i++) { tr.frameAt(i * st, f); out.push([f.x, f.z, f.rx, f.rz]); }
fs.writeFileSync(process.argv[2], JSON.stringify({ st, half: tr.half, pts: out }));
