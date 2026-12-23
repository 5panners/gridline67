// After training: extra margin where a slide ends in a farmhouse. node calm.mjs in.js out.js "s0,s1,k;..."
import { readFileSync, writeFileSync } from 'fs'; const a = JSON.parse(readFileSync(process.argv[2], 'utf8').match(/\[.*\]/s)[0]);
for (const [s0, s1, k] of process.argv[4].split(';').map((r) => r.split(',').map(Number))) for (let i = 0; i < a.length; i++) { const s = i * 20; if (s >= s0 && s <= s1) a[i] = +(a[i] * k).toFixed(3); }
writeFileSync(process.argv[3], '// Learned by tools/spa/train.mjs, with margin added by calm.mjs: speed confidence for each 20 m of the lap\nexport default ' + JSON.stringify(a) + ';\n');
