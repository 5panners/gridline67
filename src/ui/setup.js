// Car setup: every number in the player's car definition, live-editable. Edits apply to the player's own
// copy of the definition (rivals keep the stock car), re-derive the sim's cached values via Car.retune(),
// and are saved per car in this browser.
import { PANEL_CSS } from './tuner.js';

const KEY = (id) => 'gridline.setup.' + id + '.v1';
const SKIP = new Set(['id', 'name', 'year', 'era', 'constructor', 'engineName', 'model', 'eye', 'livery', 'sound', 'type']);

// section, path prefix
const SECTIONS = [
  ['Mass & layout', ['mass', 'driverMass', 'fuel', 'wheelbase', 'trackF', 'trackR', 'frontWeight', 'cgHeight', 'inertia']],
  ['Front suspension', ['susp.front']], ['Rear suspension', ['susp.rear']],
  ['Front tyres', ['tyres.front']], ['Rear tyres', ['tyres.rear']], ['Tyre compound (both axles)', ['tyres.model']],
  ['Brakes', ['brakes']], ['Steering', ['steering']], ['Aerodynamics', ['aero']],
  ['Engine', ['engine.idle', 'engine.stall', 'engine.redline', 'engine.floatRpm', 'engine.inertia', 'engine.bsfc', 'engine.pump']],
  ['Torque curve (full throttle, flywheel)', ['engine.torque']],
  ['Gearbox', ['gearbox']], ['Differential', ['diff']],
];

// label, unit, help, [min, max] (ranges are optional; default is 0…3× stock, or symmetric about 0)
const META = {
  mass: ['Dry mass', 'kg'], driverMass: ['Driver mass', 'kg'],
  'fuel.capacity': ['Fuel tank capacity', 'L'], 'fuel.density': ['Fuel density', 'kg/L', '', [0.6, 0.9]],
  'fuel.x': ['Fuel load position (fore/aft)', 'm from CG', '+ forward', [-1, 1]], 'fuel.y': ['Fuel load height', 'm from CG', '', [-0.3, 0.3]],
  wheelbase: ['Wheelbase', 'm', '', [1.8, 3.6]], trackF: ['Front track', 'm', '', [1, 2]], trackR: ['Rear track', 'm', '', [1, 2]],
  frontWeight: ['Weight on front axle', 'fraction', 'static balance', [0.2, 0.7]], cgHeight: ['Centre of gravity height', 'm', '', [0.15, 0.6]],
  'inertia.roll': ['Roll inertia', 'kg m²'], 'inertia.yaw': ['Yaw inertia', 'kg m²'], 'inertia.pitch': ['Pitch inertia', 'kg m²'],
  k: ['Spring rate (wheel)', 'N/m'], bump: ['Damper bump, slow', 'N s/m'], rebound: ['Damper rebound, slow', 'N s/m'],
  bumpFast: ['Damper bump, fast', 'N s/m'], reboundFast: ['Damper rebound, fast', 'N s/m'], knee: ['Damper knee speed', 'm/s', 'slow → fast blow-off'],
  arb: ['Anti-roll bar', 'N/m'], travelBump: ['Bump travel', 'm'], travelDroop: ['Droop travel', 'm'], bumpStop: ['Bump-stop rate', 'N/m'],
  unsprung: ['Unsprung mass (corner)', 'kg'], rollCentre: ['Roll-centre height', 'm', '', [-0.1, 0.3]], anti: ['Anti-dive / anti-squat', 'fraction', '', [0, 1]],
  camber: ['Static camber', '°', '− = top in', [-5, 3]], camberGain: ['Camber gain', '° per m', 'with suspension travel', [-30, 10]],
  radius: ['Loaded radius', 'm', 'physics only — the 3D wheel keeps its size', [0.2, 0.45]], width: ['Tread width', 'm'], inertia: ['Wheel + tyre inertia', 'kg m²'],
  Fz0: ['Nominal load', 'N', 'load the grip figures refer to'], kt: ['Vertical stiffness', 'N/m'],
  mux: ['Peak grip, longitudinal', 'μ', '', [0.5, 3]], muy: ['Peak grip, lateral', 'μ', '', [0.5, 3]], loadSens: ['Load sensitivity', '', 'grip lost as load rises', [0, 0.5]],
  kappaPk: ['Peak slip ratio', '', 'braking/traction', [0.03, 0.4]], alphaPk: ['Peak slip angle', 'rad', '', [0.03, 0.4]],
  Cx: ['Shape C, longitudinal', '', 'Magic Formula', [1.05, 2]], Ex: ['Curvature E, longitudinal', '', 'how fast grip falls past the peak', [-3, 0.95]],
  Cy: ['Shape C, lateral', '', 'Magic Formula', [1.05, 2]], Ey: ['Curvature E, lateral', '', '', [-3, 0.95]],
  relaxX: ['Relaxation length, long.', 'm'], relaxY: ['Relaxation length, lateral', 'm'], ct: ['Vertical damping', 'N s/m'],
  trail: ['Pneumatic trail', 'm', 'steering feel / self-aligning'], camberThrust: ['Camber thrust', ''], rollRes: ['Rolling resistance', 'coeff.'],
  tOpt: ['Optimum tread temperature', '°C', '', [20, 150]], tWindow: ['Temperature window', '°C'], tLoss: ['Grip loss outside window', 'fraction', '', [0, 0.6]],
  heatFrac: ['Slip heat into tread', 'fraction', '', [0, 0.5]], hysteresis: ['Hysteresis heating', ''], hTread: ['Tread → air cooling', ''],
  hRoad: ['Tread → road cooling', ''], hCond: ['Tread ↔ carcass conduction', ''], cTread: ['Tread heat capacity', 'J/K'], cCarcass: ['Carcass heat capacity', 'J/K'],
  hCarcass: ['Carcass cooling', ''], wearRate: ['Wear rate', '', '', [0, 1e-8]],
  maxTorque: ['Max brake torque (total)', 'Nm'], bias: ['Brake bias to front', 'fraction', '', [0.3, 0.85]], discDia: ['Disc diameter', 'm'],
  maxAngle: ['Max road-wheel lock', '°', '', [5, 40]], ackermann: ['Ackermann', 'fraction', '', [-0.5, 1.2]], wheelRange: ['Steering-wheel rotation each way', '°', 'visual + ratio', [60, 540]],
  CdA: ['Drag area CdA', 'm²'], ClAf: ['Downforce area, front ClA', 'm²', '', [-0.5, 3]], ClAr: ['Downforce area, rear ClA', 'm²', '', [-0.5, 3]],
  cop: ['Centre of pressure', 'm from CG', '+ forward', [-1, 1]], height: ['Aero force height', 'm', '', [0, 0.8]],
  idle: ['Idle', 'rpm'], stall: ['Stall', 'rpm'], redline: ['Redline / rev limiter', 'rpm', 'also moves the auto-shift points', [5000, 20000]],
  floatRpm: ['Valve float', 'rpm', 'damage risk above this', [5000, 22000]], bsfc: ['Fuel consumption (BSFC)', 'kg/kWh'],
  'engine.inertia': ['Engine inertia', 'kg m²', 'lower = revs faster'],
  'engine.pump.0': ['Engine braking, constant', 'Nm'], 'engine.pump.1': ['Engine braking, × rpm', 'Nm/rpm'], 'engine.pump.2': ['Engine braking, × rpm²', 'Nm/rpm²'],
  final: ['Final drive', ':1', '', [2, 7]], efficiency: ['Driveline efficiency', '', '', [0.7, 1]], shiftTime: ['Shift time', 's', '', [0.02, 0.6]],
  clutchTorque: ['Clutch capacity', 'Nm'],
  preload: ['Diff preload', 'Nm'], rampPower: ['Diff lock on power', 'fraction', '', [0, 1]], rampCoast: ['Diff lock on coast', 'fraction', '', [0, 1]],
};
// values that must stay above zero (a zero spring, inertia or radius would divide by zero in the sim)
const POS = new Set(['mass', 'driverMass', 'capacity', 'density', 'k', 'kt', 'Fz0', 'inertia', 'roll', 'yaw', 'pitch', 'radius', 'width', 'unsprung', 'bumpStop',
  'cTread', 'cCarcass', 'relaxX', 'relaxY', 'knee', 'travelBump', 'travelDroop', 'tWindow', 'idle', 'stall', 'floatRpm', 'redline', 'shiftTime', 'final', 'efficiency', 'discDia', 'clutchTorque']);
const GEAR = ['Reverse', 'Neutral', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

const get = (o, path) => path.split('.').reduce((a, k) => a && a[k], o);
const set = (o, path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
export const cloneDef = (d) => JSON.parse(JSON.stringify(d));

// every editable number: [path, label, unit, help, min, max, step]
function paramsOf(stock) {
  const out = [];
  const walk = (o, path) => {
    for (const k of Object.keys(o)) {
      if (SKIP.has(k) && (path === '' || k === 'sound' || k === 'type')) continue;   // 'model' is also the tyre compound block
      const p = path ? path + '.' + k : k, v = o[k];
      if (p === 'engine.torque') { v.forEach(([rpm], i) => out.push(row(p + '.' + i + '.1', `Torque @ ${rpm.toLocaleString('en-GB')} rpm`, 'Nm', '', null, v[i][1]))); continue; }
      if (p === 'gearbox.ratios') { v.forEach((r, i) => { if (r !== 0) out.push(row(p + '.' + i, GEAR[i] + ' gear ratio', ':1', '', r < 0 ? [-5, -1] : [0.5, 4.5], r)); }); continue; }
      if (Array.isArray(v)) { v.forEach((x, i) => typeof x === 'number' && out.push(row(p + '.' + i, null, '', '', null, x))); continue; }
      if (v && typeof v === 'object') walk(v, p);
      else if (typeof v === 'number') out.push(row(p, null, '', '', null, v));
    }
  };
  const row = (p, label, unit, help, range, v) => {
    const m = META[p] || META[p.split('.').pop()] || [];
    label = label || m[0] || p.split('.').pop(); unit = unit || m[1] || ''; help = m[2] || help || '';
    range = range || m[3] || (v > 0 ? [0, v * 3] : v < 0 ? [v * 3, 0] : [-1, 1]);
    const floor = POS.has(p.split('.').pop()) || /^gearbox\.ratios\.[2-9]/.test(p) ? Math.abs(v) * 0.1 : -Infinity;
    if (range[0] < floor) range = [floor, range[1]];
    const span = range[1] - range[0], step = Math.pow(10, Math.floor(Math.log10(span / 400)));
    return [p, label, unit, help, range[0], range[1], step, floor];
  };
  walk(stock, '');
  return out;
}

const fmt = (v, step) => {
  if (Math.abs(v) > 0 && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e6)) return v.toExponential(2);
  const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(step))));
  return Number(v).toFixed(d);
};

export function loadSetup(id) { try { return JSON.parse(localStorage.getItem(KEY(id)) || '{}'); } catch { return {}; } }
// player's copy of a car with their saved setup applied
export function setupDef(stock) {
  const d = cloneDef(stock), ov = loadSetup(stock.id);
  for (const p in ov) if (typeof get(d, p) === 'number') set(d, p, ov[p]);
  return d;
}

export function buildSetup(getCar, stockOf) {
  if (!document.getElementById('panelCss2')) {
    const st = document.createElement('style'); st.id = 'panelCss2';
    st.textContent = PANEL_CSS.replaceAll('#tuner', '#setup') + `
#setup{left:14px;right:auto;width:380px}
#setup h3{font:700 14px Oswald,sans-serif;text-transform:uppercase;letter-spacing:.05em;color:#e3b23c;margin:14px 0 2px;cursor:pointer}
#setup h3:after{content:' ▾';opacity:.6} #setup h3.shut:after{content:' ▸'}
#setup .sec.shut{display:none}
#setup .p.mod .top b{color:#ffd77a} #setup .p.mod .top b:before{content:'● ';color:#e3b23c}
#setup .top input[type=number]{width:96px;height:24px;min-height:0;box-sizing:border-box;align-self:center;background:rgba(0,0,0,.25);color:#e3b23c;border:1px solid rgba(227,178,60,.4);border-radius:3px;font:13px "Josefin Sans";text-align:right;padding:1px 4px}
#setup .find{width:100%;box-sizing:border-box;margin-top:8px;padding:6px 8px;background:rgba(0,0,0,.25);color:#f1e9d2;border:1px solid rgba(227,178,60,.5);border-radius:4px;font:14px "Josefin Sans"}
#setup .stock{font-size:11px;opacity:.5}`;
    document.head.appendChild(st);
  }
  const el = document.createElement('div'); el.id = 'setup'; el.className = 'hidden';
  el.innerHTML = `<header><h2>Car setup</h2><div class="note">Every physics value of your car, live. Rivals keep the stock car. Double-click a slider to restore stock. Saved in this browser. G closes.</div>
    <input class="find" placeholder="Filter, e.g. spring, camber, torque, gear"></header>
    <div class="list"></div>
    <div class="btns"><button id="setupReset">Reset all to stock</button><button id="setupCopy">Copy changes</button><button id="setupCollapse">Collapse all</button><button class="primary" id="setupClose">Close</button></div>`;
  document.body.appendChild(el);
  const list = el.querySelector('.list'), find = el.querySelector('.find');
  let car = null, stock = null, rows = [];

  const save = () => {
    const ov = {};
    for (const r of rows) { const v = get(car.def, r.p); if (v !== get(stock, r.p)) ov[r.p] = v; }
    try { Object.keys(ov).length ? localStorage.setItem(KEY(stock.id), JSON.stringify(ov)) : localStorage.removeItem(KEY(stock.id)); } catch {}
    return ov;
  };
  const apply = (r, v) => {
    if (!Number.isFinite(v)) { r.num.value = fmt(get(car.def, r.p), r.step); return; }
    v = Math.max(r.floor, v);
    set(car.def, r.p, v); car.retune();
    r.num.value = fmt(v, r.step); r.rng.value = v;
    r.row.classList.toggle('mod', v !== get(stock, r.p));
    save();
  };

  const build = () => {
    car = getCar(); stock = stockOf(car.def.id); list.innerHTML = ''; rows = [];
    el.querySelector('h2').textContent = 'Car setup — ' + car.def.name;
    const params = paramsOf(stock), used = new Set();
    for (const [title, prefixes] of SECTIONS) {
      const mine = params.filter(q => !used.has(q[0]) && prefixes.some(px => q[0] === px || q[0].startsWith(px + '.')));
      if (!mine.length) continue;
      const h = document.createElement('h3'); h.textContent = title; const sec = document.createElement('div'); sec.className = 'sec';
      h.addEventListener('click', () => { h.classList.toggle('shut'); sec.classList.toggle('shut'); });
      list.append(h, sec);
      for (const [p, label, unit, help, min, max, step, floor] of mine) {
        used.add(p);
        const v = get(car.def, p), sv = get(stock, p);
        const lo = Math.min(min, v), hi = Math.max(max, v);
        const row = document.createElement('div'); row.className = 'p';
        row.innerHTML = `<div class="top"><b>${label}</b><input type="number" step="any"></div>
          <input type="range" min="${lo}" max="${hi}" step="${step}"><div class="help">${unit ? unit + (help ? ' · ' : '') : ''}${help}<span class="stock"> · stock ${fmt(sv, step)}</span></div>`;
        const r = { p, step, floor, row, rng: row.querySelector('input[type=range]'), num: row.querySelector('input[type=number]'), text: (title + ' ' + label + ' ' + p).toLowerCase(), h, sec };
        r.rng.value = v; r.num.value = fmt(v, step); row.classList.toggle('mod', v !== sv);
        r.rng.addEventListener('input', () => apply(r, parseFloat(r.rng.value)));
        r.rng.addEventListener('pointerup', () => r.rng.blur()); r.rng.addEventListener('change', () => r.rng.blur());
        r.rng.addEventListener('dblclick', () => apply(r, sv));
        r.num.addEventListener('change', () => { apply(r, parseFloat(r.num.value)); r.num.blur(); });
        r.num.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') r.num.blur(); e.stopPropagation(); });
        rows.push(r); sec.appendChild(row);
      }
    }
    filter();
  };
  const filter = () => {
    const q = find.value.trim().toLowerCase();
    for (const r of rows) r.row.style.display = !q || q.split(/\s+/).every(w => r.text.includes(w)) ? '' : 'none';
    for (const h of list.querySelectorAll('h3')) { const sec = h.nextSibling, any = [...sec.children].some(c => c.style.display !== 'none'); h.style.display = any ? '' : 'none'; if (q) { h.classList.remove('shut'); sec.classList.remove('shut'); } }
  };
  find.addEventListener('input', filter);
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Enter') find.blur(); e.stopPropagation(); });
  el.querySelector('#setupReset').addEventListener('click', (e) => { for (const r of rows) set(car.def, r.p, get(stock, r.p)); car.retune(); save(); build(); e.target.blur(); });
  el.querySelector('#setupCopy').addEventListener('click', async (e) => {
    const txt = JSON.stringify({ car: stock.id, changes: save() }, null, 1);
    try { await navigator.clipboard.writeText(txt); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Copy failed'; console.log(txt); }
    setTimeout(() => { e.target.textContent = 'Copy changes'; }, 1500); e.target.blur();
  });
  el.querySelector('#setupCollapse').addEventListener('click', (e) => {
    const shut = !list.querySelector('h3:not(.shut)') ? false : true;
    for (const h of list.querySelectorAll('h3')) { h.classList.toggle('shut', shut); h.nextSibling.classList.toggle('shut', shut); }
    e.target.textContent = shut ? 'Expand all' : 'Collapse all'; e.target.blur();
  });
  const close = () => { el.classList.add('hidden'); if (el.contains(document.activeElement)) document.activeElement.blur(); };
  el.querySelector('#setupClose').addEventListener('click', close);
  return {
    el, close,
    open() { if (!getCar()) return; build(); el.classList.remove('hidden'); },
    toggle() { el.classList.contains('hidden') ? this.open() : close(); },
    get visible() { return !el.classList.contains('hidden'); },
  };
}
