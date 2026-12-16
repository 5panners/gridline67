import def from '../src/data/tracks/silverstone1967.js';
import { Track } from '../src/sim/track.js';
const t0=performance.now(); const t = new Track(def); console.log('build ms', (performance.now()-t0).toFixed(0));
console.log('length', t.length.toFixed(1), 'lens', t.segLens.map(x=>x.toFixed(0)).join(','));
console.log(t.corners.map(c=>`${c.name} s=${c.s0.toFixed(0)}-${c.s1.toFixed(0)}`).join('\n'));
console.log('sectors', t.sectorS); console.log('closure', t.x[0], t.z[0], t.x[t.n-1], t.z[t.n-1], 'hd end', t.hd[t.n-1]);
let minx=1e9,maxx=-1e9,minz=1e9,maxz=-1e9; for(let i=0;i<t.n;i++){minx=Math.min(minx,t.x[i]);maxx=Math.max(maxx,t.x[i]);minz=Math.min(minz,t.z[i]);maxz=Math.max(maxz,t.z[i]);}
console.log('bbox', minx.toFixed(0),maxx.toFixed(0),minz.toFixed(0),maxz.toFixed(0));
// self-proximity check: min distance between non-adjacent parts
let md=1e9, at=null; for(let i=0;i<t.n;i+=5) for(let j=i+150;j<t.n;j+=5){ if (t.n-(j-i)<150) continue; const d=Math.hypot(t.x[i]-t.x[j],t.z[i]-t.z[j]); if(d<md){md=d;at=[i,j];}}
console.log('min separation', md.toFixed(1), at);
// ascii map
const W=80,H=40; const g=Array.from({length:H},()=>Array(W).fill(' '));
for(let i=0;i<t.n;i+=3){const gx=Math.round((t.x[i]-minx)/(maxx-minx)*(W-1)), gz=Math.round((t.z[i]-minz)/(maxz-minz)*(H-1)); g[gz][gx]= i<30?'S':'#';}
for (const c of t.corners){const f=t.frameAt(c.apex); const gx=Math.round((f.x-minx)/(maxx-minx)*(W-1)), gz=Math.round((f.z-minz)/(maxz-minz)*(H-1)); g[gz][gx]=c.name[0];}
console.log(g.map(r=>r.join('')).join('\n'));
const o=t.line.off; let mn=1e9,mx=-1e9; for (const v of o){mn=Math.min(mn,v);mx=Math.max(mx,v);} console.log('line off', mn, mx, 'line len', t.line.length.toFixed(0));
