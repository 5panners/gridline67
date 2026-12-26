// Bot diagnostics (J): pick an AI driver and see its thinking drawn on the track (render/botdiag.js), a live
// readout of its decisions, and a control panel to tweak its driving in real time.
//   J        open (overlay + readout + panel) → hide the panel → close
//   [ / ]    previous / next bot
import { AI_PARAMS } from '../sim/ai.js';
import { BotDiagOverlay } from '../render/botdiag.js';

const CSS = `
#bdPanel{position:fixed;right:14px;top:14px;bottom:14px;width:330px;z-index:40;background:rgba(9,18,26,.93);color:#e8eef2;
  border:1px solid #3dd6ff;border-radius:6px;font:13px/1.3 "Josefin Sans",sans-serif;display:flex;flex-direction:column;box-shadow:0 8px 30px rgba(0,0,0,.5)}
#bdPanel.hidden,#bdRead.hidden{display:none}
#bdPanel header{padding:10px 12px 8px;border-bottom:1px solid rgba(232,238,242,.15)}
#bdPanel h2{margin:0 0 6px;font:700 18px Oswald,sans-serif;text-transform:uppercase;letter-spacing:.05em;color:#3dd6ff}
#bdPanel .row{display:flex;gap:6px;align-items:center;margin-top:6px}
#bdPanel select{flex:1;font:600 13px "Josefin Sans",sans-serif;background:#13232f;color:#e8eef2;border:1px solid #3dd6ff;border-radius:4px;padding:4px}
#bdPanel label{display:flex;gap:6px;align-items:center;font-size:12px;opacity:.9;cursor:pointer}
#bdPanel .list{overflow:auto;padding:4px 12px;flex:1}
#bdPanel .p{padding:6px 0;border-bottom:1px solid rgba(232,238,242,.07)}
#bdPanel .top{display:flex;justify-content:space-between;gap:8px}
#bdPanel .top span{font-variant-numeric:tabular-nums;color:#3dd6ff}
#bdPanel .top span.changed{color:#ffc23d}
#bdPanel .help{font-size:11px;opacity:.55}
#bdPanel input[type=range]{width:100%;accent-color:#3dd6ff;margin:3px 0 0}
#bdPanel .btns{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:8px 12px 12px;border-top:1px solid rgba(232,238,242,.15)}
#bdPanel button{font:600 12px "Josefin Sans",sans-serif;padding:6px;border-radius:4px;border:1px solid #3dd6ff;background:transparent;color:#e8eef2;cursor:pointer}
#bdPanel button.primary{background:#3dd6ff;color:#09121a}
#bdRead{position:fixed;left:14px;bottom:14px;width:300px;z-index:30;background:rgba(9,18,26,.82);color:#e8eef2;border-left:3px solid #3dd6ff;
  border-radius:4px;padding:10px 12px;font:12px/1.35 "Josefin Sans",sans-serif;pointer-events:none}
#bdRead .nm{font:700 16px Oswald,sans-serif;letter-spacing:.03em}
#bdRead .st{display:inline-block;margin:4px 0 6px;padding:2px 8px;border-radius:10px;font:700 11px Oswald,sans-serif;letter-spacing:.06em;text-transform:uppercase;background:#3dd6ff;color:#09121a}
#bdRead .ln{display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums}
#bdRead .ln span:first-child{opacity:.65}
#bdRead .bar{position:relative;height:7px;background:rgba(255,255,255,.1);border-radius:3px;margin:2px 0 5px;overflow:hidden}
#bdRead .bar i{position:absolute;top:0;bottom:0;left:0;border-radius:3px}
#bdRead .bar b{position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff}
#bdRead .leg{margin-top:6px;font-size:11px;opacity:.75;display:flex;flex-wrap:wrap;gap:4px 10px}
#bdRead .leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
`;
const STATE_COL = { braking: '#ff5a3c', following: '#ff5a3c', overtaking: '#3dd6ff', 'side by side': '#ffc23d', 'traction limit': '#ffc23d', 'full throttle': '#3ddc6e', cornering: '#3dd6ff', retiring: '#9aa3a8', stuck: '#9aa3a8' };

// Settings are kept between sessions (localStorage), per driver name: only the sliders moved away from that
// driver's own values, plus the learning / stopping-check switches; and the panel's own options and chosen bot.
const LS = 'gridline.botdiag.v1';
const loadStore = () => { try { const o = JSON.parse(localStorage.getItem(LS)); if (o && o.bots) return o; } catch {} return { ui: {}, bots: {} }; };

export function buildBotDiag({ setWatch, message }) {
  const store = loadStore(); store.ui = store.ui || {};
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch {} }, 300); };
  const remember = (d) => {
    const o = {}; for (const [k, , , , step] of AI_PARAMS) if (Math.abs(d.p[k] - d.base[k]) > step / 2) o[k] = d.p[k];
    const e = {}; if (Object.keys(o).length) e.p = o; if (d.stopCheck !== d.stopBase) e.stopCheck = d.stopCheck; if (d.learning === false) e.learning = false;
    if (Object.keys(e).length) store.bots[d.car.name] = e; else delete store.bots[d.car.name];
    save();
  };
  const restore = (d) => {
    const e = store.bots[d.car.name]; if (!e) return;
    if (e.p) d.setParams(e.p); if (e.stopCheck != null) d.stopCheck = e.stopCheck; if (e.learning === false) d.learning = false;
  };
  const targets = () => ($('bdAll').checked ? drivers() : [cur()].filter(Boolean));
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const panel = document.createElement('div'); panel.id = 'bdPanel'; panel.className = 'hidden';
  panel.innerHTML = `<header><h2>Bot diagnostics</h2>
    <div class="row"><button id="bdPrev">◀\uFE0E [</button><select id="bdSel"></select><button id="bdNext">] ▶\uFE0E</button></div>
    <div class="row"><label><input type="checkbox" id="bdFollow" checked>Camera follows bot</label><label><input type="checkbox" id="bdAll">Apply to all bots</label></div>
    <div class="row"><label><input type="checkbox" id="bdLearn" checked>Learning (backs off where it slid)</label></div>
    <div class="row"><label><input type="checkbox" id="bdStop">Stopping-distance check (brakes for slower cars ahead)</label></div></header>
    <div class="row help" style="opacity:.55;font-size:11px">Changes are saved for each driver and kept for next time.</div>
    <div class="list" id="bdList"></div>
    <div class="btns"><button id="bdReset">Reset this bot</button><button id="bdUnlearn">Forget learning</button><button id="bdCopy">Copy settings</button><button class="primary" id="bdHide">Hide panel (J)</button></div>`;
  document.body.appendChild(panel);
  const read = document.createElement('div'); read.id = 'bdRead'; read.className = 'hidden'; document.body.appendChild(read);
  const $ = (id) => panel.querySelector('#' + id);
  const blurAfter = (el) => { el.addEventListener('pointerup', () => el.blur()); el.addEventListener('change', () => el.blur()); };

  let mode = 0, world = null, overlay = null, scene = null, idx = 0, readAcc = 0;
  const drivers = () => (world ? world.drivers : []);
  const cur = () => drivers()[idx] || null;

  // sliders
  const inputs = {};
  const fmt = (v, step) => step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step < 0.01 ? 3 : 2);
  for (const [k, label, min, max, step, , help] of AI_PARAMS) {
    const row = document.createElement('div'); row.className = 'p';
    row.innerHTML = `<div class="top"><b>${label}</b><span></span></div><input type="range" min="${min}" max="${max}" step="${step}"><div class="help">${help}</div>`;
    const inp = row.querySelector('input'), out = row.querySelector('span'); blurAfter(inp);
    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value); out.textContent = fmt(v, step);
      for (const d of targets()) { d.setParams({ [k]: v }); remember(d); }
      out.classList.toggle('changed', cur() && Math.abs(v - cur().base[k]) > step / 2);
    });
    inp.addEventListener('dblclick', () => { const d = cur(); if (!d) return; inp.value = d.base[k]; inp.dispatchEvent(new Event('input')); });
    inputs[k] = { inp, out, step };
    $('bdList').appendChild(row);
  }
  const syncSliders = () => {
    const d = cur(); if (!d) return;
    for (const k in inputs) { const { inp, out, step } = inputs[k]; inp.value = d.p[k]; out.textContent = fmt(d.p[k], step); out.classList.toggle('changed', Math.abs(d.p[k] - d.base[k]) > step / 2); }
    $('bdLearn').checked = d.learning !== false; $('bdStop').checked = d.stopCheck === true;
  };
  const fillSelect = () => {
    const sel = $('bdSel'); sel.innerHTML = '';
    drivers().forEach((d, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${d.car.name} · ${d.car.def.name || d.car.def.id}`; sel.appendChild(o); });
    sel.value = idx;
  };
  const select = (i) => {
    const ds = drivers(); if (!ds.length) return;
    for (const d of ds) d.diag = null;
    idx = ((i % ds.length) + ds.length) % ds.length;
    const d = ds[idx]; d.diag = { rel: [], lo: -1e9, hi: 1e9 };
    $('bdSel').value = idx; syncSliders();
    if ($('bdFollow').checked) setWatch(d.car);
    store.ui.sel = d.car.name; save();
  };
  if (store.ui.follow === false) $('bdFollow').checked = false;
  if (store.ui.all === true) $('bdAll').checked = true;
  $('bdSel').addEventListener('change', (e) => { select(parseInt(e.target.value, 10)); e.target.blur(); });
  $('bdPrev').addEventListener('click', (e) => { select(idx - 1); e.target.blur(); });
  $('bdNext').addEventListener('click', (e) => { select(idx + 1); e.target.blur(); });
  $('bdFollow').addEventListener('change', (e) => { const d = cur(); setWatch(e.target.checked && d ? d.car : null); store.ui.follow = e.target.checked; save(); e.target.blur(); });
  $('bdAll').addEventListener('change', (e) => { store.ui.all = e.target.checked; save(); e.target.blur(); });
  $('bdLearn').addEventListener('change', (e) => { const on = e.target.checked; for (const d of targets()) { d.learning = on; remember(d); } e.target.blur(); });
  $('bdStop').addEventListener('change', (e) => { const on = e.target.checked; for (const d of targets()) { d.stopCheck = on; remember(d); } e.target.blur(); message(on ? 'Stopping-distance check on' : 'Stopping-distance check off: bots only keep a time gap', 2); });
  $('bdReset').addEventListener('click', (e) => { for (const d of targets()) { d.setParams(d.base); d.stopCheck = d.stopBase; d.learning = true; remember(d); } syncSliders(); e.target.blur(); });
  $('bdUnlearn').addEventListener('click', (e) => { for (const d of targets()) d.resetLearning(); e.target.blur(); message('Learned corner confidence cleared', 1.5); });
  $('bdCopy').addEventListener('click', (e) => {
    const d = cur(); if (!d) return; const o = {}; for (const [k, , , , step] of AI_PARAMS) o[k] = +d.p[k].toFixed(step < 0.01 ? 3 : 2);
    navigator.clipboard && navigator.clipboard.writeText(JSON.stringify(o)); message('Bot settings copied', 1.5); e.target.blur();
  });
  $('bdHide').addEventListener('click', (e) => { setMode(2); e.target.blur(); });

  function setMode(m) {
    if (m > 0 && !drivers().length) { message('No bots in this session: start a race or add rivals', 2.5); m = 0; }
    mode = m;
    panel.classList.toggle('hidden', mode !== 1); read.classList.toggle('hidden', mode === 0);
    if (mode === 0) { for (const d of drivers()) d.diag = null; if (overlay) overlay.hide(); if (cur()) setWatch(null); }
    else if (!cur() || !cur().diag) { fillSelect(); select(idx); }
  }

  const bar = (frac, col, mark) => `<div class="bar"><i style="width:${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%;background:${col}"></i>${mark != null ? `<b style="left:${(Math.max(0, Math.min(1, mark)) * 100).toFixed(1)}%"></b>` : ''}</div>`;
  const sbar = (v) => { const a = Math.max(-1, Math.min(1, v)); const l = a < 0 ? 50 + a * 50 : 50, w = Math.abs(a) * 50; return `<div class="bar"><i style="left:${l}%;width:${w}%;background:#3dd6ff"></i><b style="left:50%"></b></div>`; };
  // stopping-distance check: the slower car ahead it is watching, the gap, the distance it needs, the speed cap
  function stopLine(D, cv, U, on) {
    const S = D.stop;
    if (!S) return `<div class="ln"><span>Stopping check</span><span style="color:${on ? '#3ddc6e' : '#8a96a0'}">${on ? 'clear' : 'OFF'}</span></div>`;
    const col = S.limiting ? '#ff5a3c' : !S.on && S.need > S.ds ? '#ffc23d' : '#3ddc6e';
    const what = S.limiting ? `braking: cap ${Math.round(S.vcap * cv)} ${U}` : !S.on ? (S.need > S.ds ? 'OFF: would brake' : 'OFF') : 'room to stop';
    return `<div class="ln"><span>Stopping check · ${S.car.name}</span><span style="color:${col}">${what}</span></div>
      <div class="ln"><span>Gap / needs</span><span>${S.ds.toFixed(0)} m / ${S.need.toFixed(0)} m</span></div>${bar(Math.min(1, S.need / Math.max(1, S.ds) / 2), col, 0.5)}`;
  }
  function readout(units) {
    const d = cur(), D = d && d.diag; if (!D) return;
    const c = d.car, cv = units === 'kmh' ? 3.6 : 2.23694, U = units === 'kmh' ? 'km/h' : 'mph';
    const v = c.speed * cv, vt = (D.vt ?? 0) * cv, vmax = Math.max(v, vt, 60) * 1.15;
    const pos = world.standings ? world.standings().indexOf(c) + 1 : 0, state = D.state || '—';
    read.innerHTML = `<div class="nm">${c.name} <span style="opacity:.6;font-size:12px">${pos ? 'P' + pos : ''} · ${c.def.name || c.def.id}</span></div>
      <div class="st" style="background:${STATE_COL[state] || '#3dd6ff'}">${state}</div>
      <div class="ln"><span>Speed / target</span><span>${Math.round(v)} / ${Math.round(vt)} ${U}</span></div>${bar(v / vmax, '#e8eef2', vt / vmax)}
      <div class="ln"><span>Throttle</span><span>${Math.round((D.thr || 0) * 100)}%</span></div>${bar(D.thr || 0, '#3ddc6e')}
      <div class="ln"><span>Brake</span><span>${Math.round((D.brk || 0) * 100)}%</span></div>${bar(D.brk || 0, '#ff5a3c')}
      <div class="ln"><span>Steering</span><span>${((D.steer || 0) * 100).toFixed(0)}%</span></div>${sbar(D.steer || 0)}
      <div class="ln"><span>Traction limiter</span><span>${Math.round((D.tc ?? 1) * 100)}%</span></div>
      <div class="ln"><span>Lock-up limiter</span><span>${Math.round((D.bc ?? 1) * 100)}%</span></div>
      <div class="ln"><span>Steering trim (front grip)</span><span>${Math.round((D.steerTrim ?? 1) * 100)}%</span></div>
      <div class="ln"><span>Lateral g</span><span>${(D.ayg || 0).toFixed(2)}</span></div>
      <div class="ln"><span>Gear · rpm</span><span>${c.gearLabel()} · ${Math.round(c.rpm / 100) * 100}</span></div>
      <div class="ln"><span>Look-ahead</span><span>${(D.Ld || 0).toFixed(1)} m</span></div>
      <div class="ln"><span>Following at</span><span>${D.follow != null ? Math.round(D.follow * cv) + ' ' + U : '—'}</span></div>
      ${stopLine(D, cv, U, d.stopCheck === true)}
      <div class="ln"><span>Off racing line (plan)</span><span>${((d.lineBias || 0) + (D.overtake || 0)).toFixed(1)} m</span></div>
      <div class="ln"><span>Corner confidence (learned)</span><span>${D.trim != null ? (D.trim * 100).toFixed(1) + '%' : '—'}</span></div>
      <div class="leg"><span><i style="background:#3ddc6e"></i>speeding up</span><span><i style="background:#3da6ff"></i>holding</span><span><i style="background:#ff5a3c"></i>braking</span>
      <span><i style="background:#ff4d3d"></i>following</span><span><i style="background:#ff00c8"></i>stopping distance</span><span><i style="background:#3dd6ff"></i>passing</span><span><i style="background:#ffc23d"></i>alongside</span></div>`;
  }

  return {
    get on() { return mode > 0; },
    get selected() { const d = cur(); return mode > 0 && d ? d.car : null; },
    /** new session: the overlay lives in the scene, the drivers in the world */
    attach(sc, w) {
      if (sc !== scene) { scene = sc; overlay = new BotDiagOverlay(sc); }
      // a new session starts in your own car with diagnostics closed; the saved settings still apply, and J picks up
      // the bot you last had selected
      if (mode) setMode(0);
      world = w; for (const d of drivers()) restore(d);
      idx = Math.max(0, drivers().findIndex(d => d.car.name === store.ui.sel));
    },
    detach() { if (mode) setMode(0); world = null; },
    toggle() { setMode((mode + 1) % 3); },
    next(dir) { if (mode > 0) select(idx + dir); },
    close() { if (mode) setMode(0); },
    update(dt, units, camPos) {
      if (!mode || !world || !overlay) return;
      overlay.update(cur(), world, units, camPos);
      readAcc += dt; if (readAcc > 0.1) { readAcc = 0; readout(units); }
    },
  };
}
