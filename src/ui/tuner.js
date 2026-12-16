// Real-time engine sound tuning panel. Every slider changes all engines immediately;
// settings are saved in the browser. Open with N (or from the pause menu).
import { TUNE_PARAMS, TUNE_DEFAULTS } from '../audio/enginesynth.js';
import { MIX_CHANNELS, MIX_DEFAULTS } from '../audio/audio.js';

export const PANEL_CSS = `
#tuner{position:fixed;right:14px;top:14px;bottom:14px;width:340px;z-index:40;background:rgba(11,42,26,.94);color:#f1e9d2;
  border:2px solid #e3b23c;border-radius:6px;font:14px/1.3 "Josefin Sans",sans-serif;display:flex;flex-direction:column;box-shadow:0 8px 30px rgba(0,0,0,.5)}
#tuner.hidden{display:none}
#tuner header{padding:12px 14px 8px;border-bottom:1px solid rgba(241,233,210,.2)}
#tuner h2{margin:0;font:700 20px Oswald,sans-serif;text-transform:uppercase;letter-spacing:.04em}
#tuner .note{font-size:12px;opacity:.75;margin-top:4px}
#tuner .list{overflow:auto;padding:6px 14px;flex:1}
#tuner .p{padding:7px 0;border-bottom:1px solid rgba(241,233,210,.08)}
#tuner .top{display:flex;justify-content:space-between;gap:8px}
#tuner .top b{font-weight:600}
#tuner .top span{font-variant-numeric:tabular-nums;color:#e3b23c}
#tuner .help{font-size:11px;opacity:.6}
#tuner input[type=range]{width:100%;accent-color:#e3b23c;margin:4px 0 0}
#tuner .btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 14px 14px;border-top:1px solid rgba(241,233,210,.2)}
#tuner button{font:600 13px "Josefin Sans",sans-serif;padding:8px;border-radius:4px;border:1px solid #e3b23c;background:transparent;color:#f1e9d2;cursor:pointer}
#tuner button.on,#tuner button.primary{background:#e3b23c;color:#0b2a1a}
#tuner .tabs{display:flex;gap:6px;margin-top:10px}
#tuner .tabs button{flex:1;padding:6px}
#tuner .tabs button.on{background:#e3b23c;color:#0b2a1a}
#tuner .pane.hidden{display:none}
#tuner .rpm{font:600 13px Oswald,sans-serif;color:#e3b23c;margin-top:6px;min-height:16px}
`;

export function buildTuner(audio, getRpm) {
  const st = document.createElement('style'); st.textContent = PANEL_CSS; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'tuner'; el.className = 'hidden';
  el.innerHTML = `<header><h2>Sound</h2><div class="tabs"><button id="tabEngine" class="on">Engine tuning</button><button id="tabMix">Audio levels</button></div>
    <div class="note" id="tunerNote"></div><div class="rpm" id="tunerRpm"></div></header>
    <div class="pane" id="paneEngine" style="display:contents"><div class="list" id="listEngine"></div>
    <div class="btns"><button id="tunerSweep">Free-rev sweep</button><button id="tunerReset">Reset to default</button><button id="tunerCopy">Copy settings</button><button class="primary tunerClose">Close</button></div></div>
    <div class="pane hidden" id="paneMix"><div class="list" id="listMix"></div>
    <div class="btns"><button id="mixReset">Reset levels</button><button class="primary tunerClose">Close</button></div></div>`;
  document.body.appendChild(el);
  const list = el.querySelector('#listEngine'), inputs = {};
  const fmt = (v, step) => step >= 1 ? String(Math.round(v)) : Number(v).toFixed(2);
  for (const [k, label, min, max, step, , help] of TUNE_PARAMS) {
    const row = document.createElement('div'); row.className = 'p';
    row.innerHTML = `<div class="top"><b>${label}</b><span></span></div><input type="range" min="${min}" max="${max}" step="${step}"><div class="help">${help || ''}</div>`;
    const inp = row.querySelector('input'), out = row.querySelector('span');
    inp.value = audio.tune[k]; out.textContent = fmt(audio.tune[k], step);
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); out.textContent = fmt(v, step); audio.setTune({ [k]: v }); });
    // don't let a focused slider eat the driving keys
    inp.addEventListener('pointerup', () => inp.blur()); inp.addEventListener('change', () => inp.blur());
    inp.addEventListener('dblclick', () => { inp.value = audio.tuneDefaultsFor(audio.tuneCar)[k]; inp.dispatchEvent(new Event('input')); });
    inputs[k] = { inp, out, step, row };
    list.appendChild(row);
  }
  const sync = () => {
    const T = audio.tune, rec = audio.tuneHasRecording;
    for (const k in inputs) { inputs[k].inp.value = T[k]; inputs[k].out.textContent = fmt(T[k], inputs[k].step); inputs[k].row.style.display = !rec && k.startsWith('sample') ? 'none' : ''; }
    el.querySelector('h2').textContent = 'Sound' + (audio.tuneCar ? ' — ' + audio.tuneCar.name : '');
  };
  const sweep = el.querySelector('#tunerSweep');
  sweep.addEventListener('click', () => { const on = !audio.demo; audio.setDemo(on); sweep.classList.toggle('on', on); sweep.blur(); });
  el.querySelector('#tunerReset').addEventListener('click', (e) => { audio.resetTune(); sync(); e.target.blur(); });
  el.querySelector('#tunerCopy').addEventListener('click', async (e) => {
    const txt = JSON.stringify(audio.tune, null, 1);
    try { await navigator.clipboard.writeText(txt); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Copy failed'; console.log(txt); }
    setTimeout(() => { e.target.textContent = 'Copy settings'; }, 1500); e.target.blur();
  });
  const close = () => { el.classList.add('hidden'); audio.setDemo(false); sweep.classList.remove('on'); };
  el.querySelectorAll('.tunerClose').forEach(b => b.addEventListener('click', close));
  // audio levels tab
  const listMix = el.querySelector('#listMix'), mixIn = {};
  const pct = (v) => Math.round(v * 100) + '%';
  for (const [k, label, help] of MIX_CHANNELS) {
    const row = document.createElement('div'); row.className = 'p';
    row.innerHTML = `<div class="top"><b>${label}</b><span></span></div><input type="range" min="0" max="2" step="0.01"><div class="help">${help || ''}</div>`;
    const inp = row.querySelector('input'), out = row.querySelector('span');
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); out.textContent = pct(v); audio.setMix({ [k]: v }); });
    inp.addEventListener('pointerup', () => inp.blur()); inp.addEventListener('change', () => inp.blur());
    inp.addEventListener('dblclick', () => { inp.value = MIX_DEFAULTS[k]; inp.dispatchEvent(new Event('input')); });
    mixIn[k] = { inp, out }; listMix.appendChild(row);
  }
  const syncMix = () => { for (const k in mixIn) { mixIn[k].inp.value = audio.mixLv[k]; mixIn[k].out.textContent = pct(audio.mixLv[k]); } };
  el.querySelector('#mixReset').addEventListener('click', (e) => { audio.resetMix(); syncMix(); e.target.blur(); });
  const noteEl = el.querySelector('#tunerNote'), paneE = el.querySelector('#paneEngine'), paneM = el.querySelector('#paneMix');
  const tabE = el.querySelector('#tabEngine'), tabM = el.querySelector('#tabMix');
  let tab = 'engine';
  const showTab = (t) => {
    tab = t; const eng = t === 'engine';
    paneE.style.display = eng ? 'contents' : 'none'; paneM.classList.toggle('hidden', eng); paneM.style.display = eng ? 'none' : 'contents';
    tabE.classList.toggle('on', eng); tabM.classList.toggle('on', !eng);
    noteEl.textContent = eng ? 'Changes are live on every car. Drive, or use the free-rev sweep to tune standing still. N closes.'
      : 'Level of each sound, 0–200%. Double-click a slider to reset it. Saved in this browser. N closes.';
    if (!eng) { audio.setDemo(false); sweep.classList.remove('on'); }
  };
  tabE.addEventListener('click', () => { showTab('engine'); tabE.blur(); });
  tabM.addEventListener('click', () => { showTab('mix'); tabM.blur(); });
  showTab('engine');
  const rpmEl = el.querySelector('#tunerRpm');
  return {
    el,
    open(t) { sync(); syncMix(); if (t) showTab(t); el.classList.remove('hidden'); },
    close,
    toggle() { el.classList.contains('hidden') ? this.open() : close(); },
    get visible() { return !el.classList.contains('hidden'); },
    update() { if (!el.classList.contains('hidden')) rpmEl.textContent = tab !== 'engine' ? '' : audio.demo ? 'Free-rev sweep running' : `${Math.round(getRpm())} rpm`; },
  };
}
