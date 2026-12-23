// Procedural canvas textures — everything is generated at load, no external assets.
import * as THREE from 'three';

const rnd = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
export const rand = rnd;
const pick = (a) => a[Math.floor(rnd() * a.length)];

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function tex(c, { repeat = false, srgb = true, aniso = 8, mips = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso; t.generateMipmaps = mips;
  if (!mips) t.minFilter = THREE.LinearFilter;
  return t;
}

function speckle(ctx, w, h, n, colors, size = [0.5, 2]) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = pick(colors);
    const s = size[0] + rnd() * (size[1] - size[0]);
    ctx.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

// Weathered 1960s tarmac: coarse aggregate, bitumen bleed, longitudinal patching, cracks
export function asphalt() {
  const W = 1024, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = '#4a4a48'; x.fillRect(0, 0, W, W);
  speckle(x, W, W, 90000, ['#3b3b3a', '#555452', '#5f5d59', '#2f2f2f', '#6b6964', '#444'], [0.6, 2.2]);
  // tar-bleed and weathering: soft irregular blotches rather than hard-edged patches
  for (let i = 0; i < 26; i++) {
    const cx = rnd() * W, cy = rnd() * W, r = 40 + rnd() * 160, dark = rnd() < 0.6;
    for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, dark ? `rgba(28,28,30,${0.06 + rnd() * 0.08})` : `rgba(110,108,102,${0.04 + rnd() * 0.05})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(cx + ox - r, cy + oy - r, 2 * r, 2 * r);
    }
  }
  // cracks
  x.strokeStyle = 'rgba(20,20,20,0.55)'; x.lineWidth = 1.2;
  for (let i = 0; i < 26; i++) {
    let px = rnd() * W, py = rnd() * W; x.beginPath(); x.moveTo(px, py);
    for (let j = 0; j < 12; j++) { px += (rnd() - 0.5) * 30; py += (rnd() - 0.3) * 30; x.lineTo(px, py); }
    x.stroke();
  }
  // oil drips
  for (let i = 0; i < 50; i++) { x.fillStyle = `rgba(15,15,18,${0.1 + rnd() * 0.2})`; x.beginPath(); x.ellipse(rnd() * W, rnd() * W, 2 + rnd() * 8, 3 + rnd() * 14, 0, 0, Math.PI * 2); x.fill(); }
  return tex(c, { repeat: true });
}

export function grass() {
  const W = 512, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = '#5c7a35'; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 26000; i++) {
    const g = 90 + rnd() * 70, r = 60 + rnd() * 50, b = 30 + rnd() * 25;
    x.strokeStyle = `rgba(${r},${g},${b},0.7)`; x.lineWidth = 1;
    const px = rnd() * W, py = rnd() * W; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 3, py - 2 - rnd() * 5); x.stroke();
  }
  speckle(x, W, W, 1500, ['#c9c27a', '#e6e2b0', '#7d6a3e'], [1, 2]); // clover, daisies, dry bits
  return tex(c, { repeat: true });
}

export function concrete() {
  const W = 512, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = '#a8a69c'; x.fillRect(0, 0, W, W);
  speckle(x, W, W, 40000, ['#9d9b91', '#b4b2a8', '#8e8c84', '#bdbbb0'], [0.5, 1.8]);
  x.strokeStyle = 'rgba(60,60,55,0.6)'; x.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(0, i * 128); x.lineTo(W, i * 128); x.stroke(); }
  x.beginPath(); x.moveTo(256, 0); x.lineTo(256, W); x.stroke();
  for (let i = 0; i < 14; i++) { x.fillStyle = `rgba(70,65,55,${0.05 + rnd() * 0.12})`; x.beginPath(); x.ellipse(rnd() * W, rnd() * W, 10 + rnd() * 60, 10 + rnd() * 50, rnd() * 3, 0, Math.PI * 2); x.fill(); }
  return tex(c, { repeat: true });
}

export function straw() {
  const W = 256, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = '#c9a85a'; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 5000; i++) {
    x.strokeStyle = pick(['#e0c37a', '#b08b3e', '#d8b866', '#a07c38', '#ead49a']); x.lineWidth = 1;
    const px = rnd() * W, py = rnd() * W, a = (rnd() - 0.5) * 0.6; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * 14, py + Math.sin(a) * 14); x.stroke();
  }
  x.strokeStyle = 'rgba(120,90,40,0.8)'; x.lineWidth = 3; // twine
  x.beginPath(); x.moveTo(0, 80); x.lineTo(W, 80); x.moveTo(0, 176); x.lineTo(W, 176); x.stroke();
  return tex(c, { repeat: true });
}

export function planks(base = '#6d5b45') {
  const W = 256, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 8; i++) {
    x.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`; x.fillRect(0, i * 32, W, 32);
    x.fillStyle = 'rgba(20,15,10,0.6)'; x.fillRect(0, i * 32, W, 2);
    for (let j = 0; j < 30; j++) { x.fillStyle = `rgba(30,20,10,${rnd() * 0.15})`; x.fillRect(rnd() * W, i * 32 + rnd() * 30, 20 + rnd() * 60, 1); }
  }
  return tex(c, { repeat: true });
}

export function corrugated(base = '#7d8077') {
  const W = 256, c = canvas(W, W), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 16, 0);
  g.addColorStop(0, base); g.addColorStop(0.5, '#a3a69c'); g.addColorStop(1, base);
  x.fillStyle = g; for (let i = 0; i < 16; i++) { x.save(); x.translate(i * 16, 0); x.fillRect(0, 0, 16, W); x.restore(); }
  for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(110,60,30,${rnd() * 0.25})`; x.fillRect(rnd() * W, rnd() * W, 3 + rnd() * 10, 20 + rnd() * 80); }
  return tex(c, { repeat: true });
}

export function brick() {
  const W = 256, c = canvas(W, W), x = c.getContext('2d');
  x.fillStyle = '#8a8478'; x.fillRect(0, 0, W, W);
  for (let r = 0; r < 16; r++) for (let k = -1; k < 8; k++) {
    x.fillStyle = pick(['#8e4c35', '#9a553b', '#7f4430', '#a35f45', '#864a36']);
    x.fillRect(k * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14);
  }
  return tex(c, { repeat: true });
}

// ---------------------------------------------------------------- advertising hoardings
// Fictional period brands (no real trademarks), set in 1960s poster style.
const BRANDS = [
  { t: 'REGAL', s: 'MOTOR SPIRIT', bg: '#c8102e', fg: '#ffffff', ac: '#ffd200', style: 'block' },
  { t: 'KESTREL', s: 'SPARKING PLUGS', bg: '#123d8f', fg: '#ffd200', ac: '#ffffff', style: 'italic' },
  { t: 'ARMADA', s: 'MOTOR OIL', bg: '#0a6b3d', fg: '#ffffff', ac: '#e63223', style: 'block' },
  { t: 'The Daily Clarion', s: 'BRITAIN’S BRIGHTEST MORNING PAPER', bg: '#f4f0e4', fg: '#111111', ac: '#b3121b', style: 'serif' },
  { t: 'MERIDIAN', s: 'RACING TYRES', bg: '#ffcc00', fg: '#111111', ac: '#c8102e', style: 'block' },
  { t: 'VULCAN', s: 'BATTERIES', bg: '#111111', fg: '#ff7a00', ac: '#ffffff', style: 'block' },
  { t: "Hartley's", s: 'BEST BITTER', bg: '#5a2d14', fg: '#f3e3c3', ac: '#d6a23b', style: 'script' },
  { t: 'SOVEREIGN', s: 'WATCHES · TIMEKEEPERS', bg: '#0c1f44', fg: '#d9b45a', ac: '#ffffff', style: 'serif' },
  { t: 'ATLAS', s: 'BRAKE LININGS', bg: '#e63223', fg: '#111111', ac: '#ffffff', style: 'block' },
  { t: 'NORTHERN STAR', s: 'PETROL', bg: '#ffffff', fg: '#0b3c8c', ac: '#e30613', style: 'italic' },
  { t: 'Pennant', s: 'THE TEA OF THE NATION', bg: '#1f5e3a', fg: '#f4ead2', ac: '#e8b33a', style: 'script' },
  { t: 'ORBIT', s: 'RADIO & TELEVISION', bg: '#1b1b1b', fg: '#ffffff', ac: '#25a7e0', style: 'block' },
  { t: 'GALLANT', s: 'SHOCK ABSORBERS', bg: '#f2b705', fg: '#1d2b53', ac: '#1d2b53', style: 'italic' },
  { t: 'Maison Duval', s: 'CHAMPAGNE', bg: '#18120c', fg: '#e8d49a', ac: '#e8d49a', style: 'serif' },
  { t: 'TRIDENT', s: 'GEAR OILS', bg: '#007a7a', fg: '#ffffff', ac: '#ffcf33', style: 'block' },
  { t: 'BRITANNIA', s: 'MOTOR INSURANCE', bg: '#ffffff', fg: '#c8102e', ac: '#012169', style: 'serif' },
];
// Belgium, French and Dutch side by side as on the roadsides of the day (all invented)
const BRANDS_BE = [
  { t: 'BELGOR', s: 'SUPER CARBURANT', bg: '#c8102e', fg: '#ffffff', ac: '#ffd200', style: 'block' },
  { t: 'Abbaye de Montclair', s: 'BIÈRE BRUNE DES MOINES', bg: '#4a2412', fg: '#f3e3c3', ac: '#d6a23b', style: 'serif' },
  { t: 'NOORDERBAND', s: 'AUTOBANDEN', bg: '#ffcc00', fg: '#111111', ac: '#c8102e', style: 'block' },
  { t: 'Chocolat Lambiot', s: 'LE BON LAIT DES ARDENNES', bg: '#123d8f', fg: '#f7edd2', ac: '#e8b33a', style: 'script' },
  { t: 'De Morgenbode', s: 'HET NIEUWS VAN DE DAG', bg: '#f4f0e4', fg: '#111111', ac: '#b3121b', style: 'serif' },
  { t: 'LUBRIMA', s: 'HUILE POUR MOTEURS', bg: '#0a6b3d', fg: '#ffffff', ac: '#ffcf33', style: 'block' },
  { t: 'Sultane', s: 'CIGARETTES · TABAC D’ORIENT', bg: '#7d1430', fg: '#e8d49a', ac: '#e8d49a', style: 'serif' },
  { t: 'DE GOUDEN HAAN', s: 'PILS · FRIS VAN ’T VAT', bg: '#f2b705', fg: '#7a1712', ac: '#7a1712', style: 'block' },
  { t: 'Bougies ÉCLATOR', s: 'L’ÉTINCELLE DES CHAMPIONS', bg: '#ffffff', fg: '#0b3c8c', ac: '#e30613', style: 'italic' },
  { t: 'Clairbois', s: 'EAU MINÉRALE · SOURCE DES FAGNES', bg: '#dcecf2', fg: '#1b5e8a', ac: '#1f7a55', style: 'script' },
  { t: 'RADIO ONDINE', s: 'POSTES DE RADIO ET TÉLÉVISION', bg: '#1b1b1b', fg: '#ffffff', ac: '#25a7e0', style: 'block' },
  { t: 'Le Courrier Mosan', s: 'TOUTE LA COURSE · CHAQUE MATIN', bg: '#f1ead6', fg: '#16161a', ac: '#1d2b53', style: 'serif' },
  { t: 'FREINS TITANOR', s: 'SÛRS PAR TOUS LES TEMPS', bg: '#e63223', fg: '#111111', ac: '#ffffff', style: 'block' },
  { t: 'Gaufres Mère Colette', s: 'AU VRAI SUCRE PERLÉ', bg: '#f7e3b0', fg: '#8a2a17', ac: '#8a2a17', style: 'script' },
  { t: 'Oude Jenever Van Rook', s: 'GESTOOKT SEDERT 1874', bg: '#1f3d2b', fg: '#f4ead2', ac: '#d6a23b', style: 'serif' },
  { t: 'ACCUS VOLTAR', s: 'DÉMARRE TOUJOURS · START ALTIJD', bg: '#111111', fg: '#ff7a00', ac: '#ffffff', style: 'italic' },
];
export const brandsOf = (country) => (country === 'BE' ? BRANDS_BE : BRANDS);

export function adBoard(b, w = 1024, h = 256) {
  const c = canvas(w, h), x = c.getContext('2d');
  x.fillStyle = b.bg; x.fillRect(0, 0, w, h);
  x.strokeStyle = b.ac; x.lineWidth = h * 0.04; x.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  const fam = b.style === 'serif' ? '"Didot","Bodoni 72","Times New Roman",Georgia,serif' : b.style === 'script' ? '"Snell Roundhand","Brush Script MT","Apple Chancery",cursive' : '"Gill Sans","Gill Sans MT","Futura","Arial Black",Impact,sans-serif';
  const weight = b.style === 'block' ? '900' : b.style === 'italic' ? 'italic 900' : '700';
  x.fillStyle = b.fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = h * 0.5; x.font = `${weight} ${fs}px ${fam}`;
  while (x.measureText(b.t).width > w * 0.84 && fs > 10) { fs -= 4; x.font = `${weight} ${fs}px ${fam}`; }
  x.fillText(b.t, w / 2, h * 0.42);
  x.fillStyle = b.ac; let fs2 = h * 0.14; x.font = `700 ${fs2}px "Gill Sans","Futura",Arial,sans-serif`;
  while (x.measureText(b.s).width > w * 0.8) { fs2 -= 2; x.font = `700 ${fs2}px "Gill Sans","Futura",Arial,sans-serif`; }
  x.fillText(b.s, w / 2, h * 0.78);
  weather(x, w, h);
  return tex(c);
}
function weather(x, w, h) {
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(80,70,50,${rnd() * 0.08})`; x.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 30, 2 + rnd() * h * 0.5); }
  const g = x.createLinearGradient(0, h * 0.7, 0, h); g.addColorStop(0, 'rgba(60,50,30,0)'); g.addColorStop(1, 'rgba(60,50,30,0.22)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
}

export function textBoard(text, { w = 512, h = 128, bg = '#ffffff', fg = '#111', font = '"Gill Sans","Futura",Arial,sans-serif', weight = '700', border = null } = {}) {
  const c = canvas(w, h), x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  if (border) { x.strokeStyle = border; x.lineWidth = h * 0.06; x.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1); }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = h * 0.62; x.font = `${weight} ${fs}px ${font}`;
  while (x.measureText(text).width > w * 0.88) { fs -= 2; x.font = `${weight} ${fs}px ${font}`; }
  x.fillText(text, w / 2, h * 0.54);
  weather(x, w, h);
  return tex(c);
}

// ---------------------------------------------------------------- flags
export function flag(kind) {
  const w = 256, h = 128, c = canvas(w, h), x = c.getContext('2d');
  const tri = (a, b, cc, horiz) => { const cs = [a, b, cc]; for (let i = 0; i < 3; i++) { x.fillStyle = cs[i]; horiz ? x.fillRect(0, i * h / 3, w, h / 3 + 1) : x.fillRect(i * w / 3, 0, w / 3 + 1, h); } };
  if (kind === 'uk') {
    x.fillStyle = '#012169'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#fff'; x.lineWidth = h * 0.2; x.beginPath(); x.moveTo(0, 0); x.lineTo(w, h); x.moveTo(w, 0); x.lineTo(0, h); x.stroke();
    x.strokeStyle = '#c8102e'; x.lineWidth = h * 0.066; x.beginPath(); x.moveTo(0, 0); x.lineTo(w, h); x.moveTo(w, 0); x.lineTo(0, h); x.stroke();
    x.fillStyle = '#fff'; x.fillRect(w / 2 - h * 0.167, 0, h * 0.333, h); x.fillRect(0, h / 2 - h * 0.167, w, h * 0.333);
    x.fillStyle = '#c8102e'; x.fillRect(w / 2 - h * 0.1, 0, h * 0.2, h); x.fillRect(0, h / 2 - h * 0.1, w, h * 0.2);
  } else if (kind === 'fr') tri('#002395', '#fff', '#ed2939');
  else if (kind === 'it') tri('#009246', '#fff', '#ce2b37');
  else if (kind === 'de') tri('#000', '#dd0000', '#ffce00', true);
  else if (kind === 'be') tri('#000', '#fdda24', '#ef3340');
  else if (kind === 'nl') tri('#ae1c28', '#fff', '#21468b', true);
  else if (kind === 'ch') { x.fillStyle = '#d52b1e'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.fillRect(w / 2 - 12, h / 2 - 40, 24, 80); x.fillRect(w / 2 - 40, h / 2 - 12, 80, 24); }
  else if (kind === 'chequered') { for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#f5f5f5'; x.fillRect(i * 32, j * 32, 32, 32); } }
  else if (kind === 'sc') { x.fillStyle = '#005eb8'; x.fillRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 22; x.beginPath(); x.moveTo(0, 0); x.lineTo(w, h); x.moveTo(w, 0); x.lineTo(0, h); x.stroke(); }
  else { x.fillStyle = kind; x.fillRect(0, 0, w, h); }
  return tex(c);
}

// ---------------------------------------------------------------- crowd atlas
// 16 people x 2 poses (row 0: standing, row 1: arms raised / cheering)
export function crowdAtlas() {
  const cw = 64, ch = 128, cols = 16, c = canvas(cw * cols, ch * 2), x = c.getContext('2d');
  const skins = ['#f1c9a5', '#e0b08a', '#c68e64', '#f5d5b8', '#d9a47c', '#8d5a3b'];
  const coats = ['#3d4a5c', '#5a4632', '#6b6b63', '#2f3d2a', '#7a2e2a', '#c9b48a', '#2b2b30', '#45618a', '#8c7a5b', '#a63c2f', '#d8d1bd', '#556b2f', '#704c84', '#b06030'];
  const trousers = ['#2b2b2b', '#4a4238', '#3a3f4a', '#5e5a50', '#7b6d58', '#20263a'];
  const hair = ['#2a1d12', '#5b3a1e', '#a77945', '#141414', '#7a7a7a', '#c9a76a'];
  for (let i = 0; i < cols; i++) {
    const skin = pick(skins), coat = pick(coats), tr = pick(trousers), hr = pick(hair);
    const female = rnd() < 0.35, hat = rnd(), kid = rnd() < 0.12;
    for (let pose = 0; pose < 2; pose++) {
      x.save(); x.translate(i * cw + cw / 2, pose * ch);
      const sc = kid ? 0.72 : 1; x.translate(0, ch * (1 - sc)); x.scale(sc, sc);
      // legs
      x.fillStyle = female ? skin : tr;
      if (female) { x.fillRect(-9, 92, 6, 34); x.fillRect(3, 92, 6, 34); x.fillStyle = coat; x.beginPath(); x.moveTo(-15, 54); x.lineTo(15, 54); x.lineTo(19, 96); x.lineTo(-19, 96); x.fill(); }
      else { x.fillRect(-11, 84, 9, 42); x.fillRect(2, 84, 9, 42); }
      x.fillStyle = '#1b1612'; x.fillRect(-12, 122, 10, 5); x.fillRect(2, 122, 10, 5);
      // torso
      x.fillStyle = coat; x.beginPath(); x.moveTo(-15, 36); x.lineTo(15, 36); x.lineTo(13, 88); x.lineTo(-13, 88); x.fill();
      if (rnd() < 0.5) { x.fillStyle = '#e8e4d8'; x.beginPath(); x.moveTo(-4, 36); x.lineTo(4, 36); x.lineTo(0, 50); x.fill(); }
      // arms
      x.fillStyle = coat;
      if (pose === 0) { x.fillRect(-21, 38, 7, 40); x.fillRect(14, 38, 7, 40); x.fillStyle = skin; x.fillRect(-21, 76, 7, 7); x.fillRect(14, 76, 7, 7); }
      else {
        x.save(); x.translate(-15, 40); x.rotate(2.6); x.fillRect(-3, 0, 7, 38); x.fillStyle = skin; x.fillRect(-3, 36, 7, 7); x.restore();
        x.fillStyle = coat; x.save(); x.translate(15, 40); x.rotate(-2.4 - rnd() * 0.3); x.fillRect(-3, 0, 7, 38); x.fillStyle = skin; x.fillRect(-3, 36, 7, 7); x.restore();
      }
      // head
      x.fillStyle = skin; x.beginPath(); x.ellipse(0, 24, 10, 12, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = hr;
      if (female) { x.beginPath(); x.ellipse(0, 18, 12, 9, 0, Math.PI, 0); x.fill(); x.fillRect(-12, 18, 5, 14); x.fillRect(7, 18, 5, 14); }
      else { x.beginPath(); x.ellipse(0, 16, 10, 6, 0, Math.PI, 0); x.fill(); }
      if (hat < 0.25 && !female) { x.fillStyle = pick(['#4b4135', '#2d2d2d', '#5c5040']); x.fillRect(-13, 11, 26, 4); x.fillRect(-9, 2, 18, 10); } // trilby / flat cap
      else if (hat < 0.4 && female) { x.fillStyle = pick(['#c03a3a', '#e7d9a8', '#3b6fb6', '#e3a33b']); x.beginPath(); x.ellipse(0, 18, 14, 11, 0, Math.PI, 0); x.fill(); x.fillRect(-4, 26, 8, 8); } // headscarf
      else if (hat < 0.5) { x.fillStyle = '#ece6d2'; x.beginPath(); x.ellipse(0, 13, 17, 4, 0, 0, Math.PI * 2); x.fill(); x.fillRect(-9, 4, 18, 9); } // sun hat
      x.restore();
    }
  }
  const t = tex(c, { mips: true }); t.anisotropy = 1;
  return t;
}

// ---------------------------------------------------------------- gauges
export function tachFace(max = 10000, red = 9500, amber = 9000) {
  const W = 512, c = canvas(W, W), x = c.getContext('2d'), R = W / 2;
  x.fillStyle = '#0d0d0d'; x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#bfbfbf'; x.lineWidth = 10; x.beginPath(); x.arc(R, R, R - 6, 0, Math.PI * 2); x.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const ang = (r) => a0 + (a1 - a0) * r / max;
  x.strokeStyle = '#c8102e'; x.lineWidth = 26; x.beginPath(); x.arc(R, R, R - 46, ang(red), ang(max)); x.stroke();
  x.strokeStyle = '#e8a33b'; x.beginPath(); x.arc(R, R, R - 46, ang(amber), ang(red)); x.stroke();
  x.fillStyle = '#f2f2ea'; x.strokeStyle = '#f2f2ea'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let r = 0; r <= max; r += 250) {
    const a = ang(r), big = r % 1000 === 0, l = big ? 40 : 18;
    x.lineWidth = big ? 6 : 3; x.beginPath(); x.moveTo(R + Math.cos(a) * (R - 22), R + Math.sin(a) * (R - 22)); x.lineTo(R + Math.cos(a) * (R - 22 - l), R + Math.sin(a) * (R - 22 - l)); x.stroke();
    if (big) { x.font = 'bold 52px "Gill Sans",Futura,Arial'; x.fillText(String(r / 1000), R + Math.cos(a) * (R - 100), R + Math.sin(a) * (R - 100)); }
  }
  x.font = 'bold 30px "Gill Sans",Arial'; x.fillText('R.P.M. x 1000', R, R + 110); x.font = '24px "Gill Sans",Arial'; x.fillText('SMITHSON', R, R - 110);
  return tex(c);
}
export function smallGauge(label, ticks) {
  const W = 256, c = canvas(W, W), x = c.getContext('2d'), R = W / 2;
  x.fillStyle = '#0d0d0d'; x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#a0a0a0'; x.lineWidth = 8; x.beginPath(); x.arc(R, R, R - 5, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#eee'; x.strokeStyle = '#eee'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 0; i < ticks.length; i++) {
    const a = Math.PI * 0.8 + Math.PI * 1.4 * i / (ticks.length - 1);
    x.lineWidth = 4; x.beginPath(); x.moveTo(R + Math.cos(a) * 100, R + Math.sin(a) * 100); x.lineTo(R + Math.cos(a) * 84, R + Math.sin(a) * 84); x.stroke();
    x.font = 'bold 26px Arial'; x.fillText(ticks[i], R + Math.cos(a) * 64, R + Math.sin(a) * 64);
  }
  x.font = 'bold 22px "Gill Sans",Arial'; x.fillText(label, R, R + 60);
  return tex(c);
}

export function roundel(num, bg = '#fff', fg = '#111') {
  const W = 256, c = canvas(W, W), x = c.getContext('2d');
  x.clearRect(0, 0, W, W); x.fillStyle = bg; x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 4, 0, Math.PI * 2); x.fill();
  x.fillStyle = fg; x.font = 'bold 170px "Gill Sans","Futura",Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(num, W / 2, W / 2 + 10);
  return tex(c);
}

export function tyreTread() {
  const W = 128, H = 512, c = canvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#1c1c1c'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#0a0a0a'; x.lineWidth = 5;
  for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(20 + i * 29, 0); x.lineTo(20 + i * 29, H); x.stroke(); }
  for (let j = 0; j < 32; j++) { x.lineWidth = 3; x.beginPath(); x.moveTo(0, j * 16); x.lineTo(W, j * 16 + 6); x.stroke(); }
  return tex(c, { repeat: true });
}
export function sidewall() {
  const W = 512, c = canvas(W, W), x = c.getContext('2d'), R = W / 2;
  x.fillStyle = '#1a1a1a'; x.fillRect(0, 0, W, W);
  x.fillStyle = '#e6e2d6'; x.font = 'bold 34px "Gill Sans",Arial'; x.textAlign = 'center';
  for (const [txt, a] of [['MERIDIAN', -Math.PI / 2], ['SUPER SPORTS', Math.PI / 2]]) {
    x.save(); x.translate(R, R); x.rotate(a + Math.PI / 2);
    const chars = txt.split(''); const span = 0.07;
    chars.forEach((ch, i) => { x.save(); x.rotate((i - chars.length / 2) * span); x.fillText(ch, 0, -R + 52); x.restore(); });
    x.restore();
  }
  return tex(c);
}

export function scoreboard() {
  const w = 1024, h = 512, c = canvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#1d1d1b'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f4f0e4'; x.font = 'bold 44px "Gill Sans",Arial'; x.textAlign = 'center';
  x.fillText('LAP', 110, 60); x.fillText('LEADERS', 600, 60);
  for (let r = 0; r < 6; r++) for (let k = 0; k < 10; k++) {
    x.fillStyle = k === 0 ? '#c8102e' : '#f4f0e4'; x.fillRect(220 + k * 78, 100 + r * 66, 64, 54);
    x.fillStyle = '#111'; x.font = 'bold 40px Arial'; x.fillText(String(Math.floor(rnd() * 30) + 1), 252 + k * 78, 141 + r * 66);
  }
  x.fillStyle = '#f4f0e4'; x.fillRect(40, 100, 140, 110); x.fillStyle = '#111'; x.font = 'bold 90px Arial'; x.fillText('12', 110, 188);
  return tex(c);
}

// ---------------------------------------------------------------- footbridge posters
// Big painted panels for the girders of the footbridge: fictional brands, laid out like 1960s hoarding posters with a
// simple emblem drawn beside the name. One texture per panel.
const BRIDGE_ADS = {
  clarion: { t: 'The Daily Clarion', s: 'FIRST WITH THE RACING NEWS · EVERY MORNING · 4d', bg: '#f1ead6', fg: '#111111', ac: '#b3121b', band: '#b3121b', bandFg: '#f1ead6', style: 'serif', icon: 'paper' },
  regal: { t: 'REGAL', s: 'MOTOR SPIRIT · POWER WITH A CROWN', bg: '#c8102e', fg: '#ffffff', ac: '#ffd200', style: 'block', icon: 'crown', sun: '#d92a3e' },
  kestrel: { t: 'KESTREL', s: 'SPARKING PLUGS · FIRE FIRST TIME', bg: '#123d8f', fg: '#ffd200', ac: '#ffffff', style: 'italic', icon: 'plug' },
  sovereign: { t: 'SOVEREIGN', s: 'OFFICIAL TIMEKEEPERS · SWISS PRECISION SINCE 1891', bg: '#0c1f44', fg: '#d9b45a', ac: '#ffffff', band: '#d9b45a', bandFg: '#0c1f44', style: 'serif', icon: 'clock' },
  hartleys: { t: "Hartley's", s: "BEST BITTER · THE DRIVER'S REWARD", bg: '#5a2d14', fg: '#f3e3c3', ac: '#d6a23b', style: 'script', icon: 'pint' },
  armada: { t: 'ARMADA', s: 'MOTOR OIL · KEEPS YOUR ENGINE YOUNG', bg: '#0a6b3d', fg: '#ffffff', ac: '#e63223', style: 'block', icon: 'can', sun: '#11784a' },
};
const FAM = { serif: '"Didot","Bodoni 72","Times New Roman",Georgia,serif', script: '"Snell Roundhand","Brush Script MT","Apple Chancery",cursive', sans: '"Gill Sans","Gill Sans MT","Futura","Arial Black",Impact,sans-serif' };
function emblem(x, kind, cx, cy, r, b) {
  x.save(); x.translate(cx, cy); x.lineJoin = 'round';
  const fill = (c) => { x.fillStyle = c; x.fill(); };
  if (kind === 'crown') {
    x.beginPath(); x.moveTo(-r, r * 0.55); x.lineTo(-r, -r * 0.35); x.lineTo(-r * 0.5, r * 0.05); x.lineTo(0, -r * 0.65); x.lineTo(r * 0.5, r * 0.05); x.lineTo(r, -r * 0.35); x.lineTo(r, r * 0.55); x.closePath(); fill(b.ac);
    for (const px of [-r, 0, r]) { x.beginPath(); x.arc(px, px ? -r * 0.42 : -r * 0.72, r * 0.13, 0, 7); fill(b.ac); }
    x.fillStyle = b.bg; x.fillRect(-r * 0.85, r * 0.25, r * 1.7, r * 0.12);
  } else if (kind === 'plug') {
    x.rotate(-0.5); x.fillStyle = '#f4f1e8'; x.fillRect(-r * 0.22, -r, r * 0.44, r * 1.05);              // porcelain
    x.fillStyle = b.ac; for (let i = 0; i < 4; i++) x.fillRect(-r * 0.26, -r * 0.85 + i * r * 0.2, r * 0.52, r * 0.06);
    x.fillStyle = '#9aa0a6'; x.fillRect(-r * 0.32, r * 0.05, r * 0.64, r * 0.35); x.fillStyle = '#6d737a'; x.fillRect(-r * 0.16, r * 0.4, r * 0.32, r * 0.45);
    x.fillStyle = b.fg; x.beginPath(); x.moveTo(r * 0.05, r * 0.95); x.lineTo(r * 0.5, r * 0.75); x.lineTo(r * 0.3, r * 1.05); x.lineTo(r * 0.75, r * 0.95); x.lineTo(r * 0.2, r * 1.25); x.closePath(); x.fill();   // spark
  } else if (kind === 'clock') {
    x.beginPath(); x.arc(0, 0, r, 0, 7); fill(b.fg); x.beginPath(); x.arc(0, 0, r * 0.86, 0, 7); fill('#f6f1e2');
    x.fillStyle = '#111'; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; x.save(); x.rotate(a); x.fillRect(-r * 0.03, -r * 0.8, r * 0.06, i % 3 ? r * 0.1 : r * 0.18); x.restore(); }
    x.strokeStyle = '#111'; x.lineCap = 'round'; x.lineWidth = r * 0.07; x.beginPath(); x.moveTo(0, 0); x.lineTo(r * 0.35, -r * 0.3); x.stroke();
    x.lineWidth = r * 0.045; x.beginPath(); x.moveTo(0, 0); x.lineTo(-r * 0.1, -r * 0.7); x.stroke();
    x.strokeStyle = '#b3121b'; x.lineWidth = r * 0.02; x.beginPath(); x.moveTo(0, r * 0.2); x.lineTo(r * 0.45, -r * 0.55); x.stroke();
  } else if (kind === 'pint') {
    x.beginPath(); x.moveTo(-r * 0.5, -r * 0.8); x.lineTo(r * 0.5, -r * 0.8); x.lineTo(r * 0.38, r); x.lineTo(-r * 0.38, r); x.closePath(); fill('#c4741f');
    x.beginPath(); x.moveTo(-r * 0.52, -r * 0.8); x.quadraticCurveTo(-r * 0.4, -r * 1.12, 0, -r * 1.02); x.quadraticCurveTo(r * 0.4, -r * 1.15, r * 0.52, -r * 0.8); x.closePath(); fill('#f6ecd2');
    x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(-r * 0.36, -r * 0.65, r * 0.1, r * 1.5);
  } else if (kind === 'can') {
    x.fillStyle = b.ac; x.fillRect(-r * 0.6, -r * 0.55, r * 1.2, r * 1.45); x.fillStyle = b.fg; x.fillRect(-r * 0.6, -r * 0.2, r * 1.2, r * 0.5);
    x.fillStyle = '#c9ccc8'; x.fillRect(r * 0.15, -r * 0.85, r * 0.3, r * 0.3); x.fillStyle = b.bg; x.font = `900 ${r * 0.36}px ${FAM.sans}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SAE 30', 0, r * 0.05);
  } else if (kind === 'paper') {
    x.rotate(-0.12); x.fillStyle = '#fbf8ef'; x.fillRect(-r * 0.8, -r, r * 1.6, r * 2); x.strokeStyle = '#999'; x.lineWidth = 2; x.strokeRect(-r * 0.8, -r, r * 1.6, r * 2);
    x.fillStyle = '#111'; x.fillRect(-r * 0.7, -r * 0.9, r * 1.4, r * 0.25); x.fillStyle = '#b3121b'; x.fillRect(-r * 0.7, -r * 0.58, r * 1.4, r * 0.08);
    x.fillStyle = '#222'; x.font = `900 ${r * 0.2}px ${FAM.sans}`; x.textAlign = 'center'; x.fillText('G.P. SPECIAL', 0, -r * 0.3);
    x.fillStyle = '#777'; x.fillRect(-r * 0.7, -r * 0.15, r * 0.65, r * 0.55);
    x.fillStyle = '#aaa'; for (let i = 0; i < 9; i++) x.fillRect(r * 0.02, -r * 0.15 + i * r * 0.11, r * 0.66, r * 0.04);
    for (let i = 0; i < 4; i++) x.fillRect(-r * 0.7, r * 0.5 + i * r * 0.11, r * 1.4, r * 0.04);
  }
  x.restore();
}
export function bridgeAd(key, w = 2048, h = 256) {
  const b = BRIDGE_ADS[key], c = canvas(w, h), x = c.getContext('2d');
  x.fillStyle = b.bg; x.fillRect(0, 0, w, h);
  const ix = h * 0.75;   // emblem centre
  if (b.sun) { x.save(); x.translate(ix, h * 0.5); x.fillStyle = b.sun; for (let i = 0; i < 18; i++) { x.rotate(Math.PI / 9); x.beginPath(); x.moveTo(0, 0); x.lineTo(w, -w * 0.09); x.lineTo(w, w * 0.09); x.fill(); } x.restore(); }
  const bandH = b.band ? h * 0.24 : 0;
  if (b.band) { x.fillStyle = b.band; x.fillRect(0, h - bandH, w, bandH); }
  x.strokeStyle = b.ac; x.lineWidth = h * 0.035; x.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  emblem(x, b.icon, ix, (h - bandH) * 0.5 + h * 0.02, h * 0.3 * (b.band ? 0.85 : 1), b);
  const fam = b.style === 'serif' ? FAM.serif : b.style === 'script' ? FAM.script : FAM.sans;
  const weight = b.style === 'block' ? '900' : b.style === 'italic' ? 'italic 900' : '700';
  const tx0 = ix + h * 0.55, tw = w - tx0 - h * 0.25, cx = tx0 + tw / 2;
  x.fillStyle = b.fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = (h - bandH) * 0.62; x.font = `${weight} ${fs}px ${fam}`;
  while (x.measureText(b.t).width > tw * 0.95 && fs > 10) { fs -= 4; x.font = `${weight} ${fs}px ${fam}`; }
  x.fillText(b.t, cx, b.band ? (h - bandH) * 0.52 : h * 0.4);
  x.fillStyle = b.band ? b.bandFg : b.ac; let fs2 = h * 0.14; x.font = `700 ${fs2}px "Gill Sans","Futura",Arial,sans-serif`;
  const sx = b.band ? w / 2 : cx, sw = b.band ? w * 0.9 : tw * 0.95;
  while (x.measureText(b.s).width > sw) { fs2 -= 2; x.font = `700 ${fs2}px "Gill Sans","Futura",Arial,sans-serif`; }
  x.fillText(b.s, sx, b.band ? h - bandH / 2 : h * 0.8);
  weather(x, w, h);
  return tex(c);
}
