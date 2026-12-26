// Your lap times, kept in this browser (localStorage) for each car on each circuit: every completed lap with its
// sectors, the session it was set in and when. A screen (menu and pause) shows personal best, the best possible lap
// from your best sectors, your top ten and your recent laps.
//   flags: 'start' = a race's standing-start lap, 'rec' = marshals recovered the car (R) on that lap (no PB)
const LS = 'gridline.laps.v1';
const MAX_PER = 1000;   // laps kept per car and circuit (oldest dropped)

const load = () => { try { const o = JSON.parse(localStorage.getItem(LS)); if (o && typeof o === 'object') return o; } catch {} return {}; };
const key = (trackId, carId) => `${trackId}|${carId}`;
const fmt = (t) => { if (t == null || !isFinite(t)) return '–:––.–––'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`; };
const fmtS = (t) => (t == null || !isFinite(t) ? '–' : t.toFixed(2));
const date = (d) => { const D = new Date(d); return D.toLocaleDateString(undefined, D.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + D.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
const delta = (d) => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(3);
const counts = (e) => !(e.f || []).includes('rec');

const CSS = `
#lapsBox{position:fixed;inset:0;z-index:45;display:grid;place-items:center;background:rgba(5,10,7,.55)}
#lapsBox.hidden{display:none}
#lapsBox .box{background:var(--cream);color:var(--ink);padding:22px 26px;width:min(820px,94vw);max-height:90vh;display:flex;flex-direction:column;box-shadow:0 6px 30px #0006;border-top:6px solid var(--red)}
#lapsBox h3{margin:0;font:700 28px Oswald,sans-serif;text-transform:uppercase}
#lapsBox .sub{font-size:14px;opacity:.7;margin:2px 0 10px}
#lapsBox .tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
#lapsBox .tabs button{font:600 14px "Josefin Sans",sans-serif;padding:6px 12px;border:1px solid var(--green);background:transparent;color:var(--green);border-radius:2px;cursor:pointer}
#lapsBox .tabs button.on{background:var(--green);color:var(--cream)}
#lapsBox .sum{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:10px}
#lapsBox .sum div{background:#0000000d;padding:8px 10px}
#lapsBox .sum small{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.05em;opacity:.65}
#lapsBox .sum b{font:700 24px Oswald,sans-serif;font-variant-numeric:tabular-nums}
#lapsBox .sum span{display:block;font-size:12px;opacity:.65}
#lapsBox .cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;overflow:auto;min-height:0}
#lapsBox h4{margin:4px 0;font:700 15px Oswald,sans-serif;text-transform:uppercase;letter-spacing:.04em}
#lapsBox table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
#lapsBox th{text-align:left;font-weight:600;opacity:.6;font-size:11px;text-transform:uppercase;padding:2px 4px}
#lapsBox td{padding:3px 4px;border-bottom:1px solid #0001;white-space:nowrap}
#lapsBox td:last-child{white-space:normal}
#lapsBox .tag{white-space:nowrap}
#lapsBox td.t{font-weight:700}
#lapsBox tr.pb td{color:#7a1020}
#lapsBox td.best{color:#6a2ca0;font-weight:700}
#lapsBox .tag{font-size:10px;padding:0 4px;border-radius:2px;background:#0001;margin-left:4px}
#lapsBox .empty{opacity:.6;font-size:14px;padding:12px 0}
#lapsBox .row{display:flex;gap:10px;margin-top:12px;justify-content:flex-end}
#lapsBox .row button{font:700 15px Oswald,sans-serif;text-transform:uppercase;padding:8px 16px;border:0;border-radius:2px;cursor:pointer}
#lapsBox .row .close{background:var(--red);color:#fff}
#lapsBox .row .clear{background:transparent;color:var(--ink);border:1px solid #0004}
@media (max-width:640px){#lapsBox .cols{grid-template-columns:1fr}}
`;

export function buildLapTimes({ track: first, cars }) {
  let track = first;
  let store = load();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch {} };
  const list = (carId) => store[key(track.id, carId)] || [];
  const best = (carId) => { let b = null; for (const e of list(carId)) if (counts(e) && (!b || e.t < b.t)) b = e; return b; };

  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'lapsBox'; box.className = 'hidden';
  box.innerHTML = `<div class="box"><h3>Lap times</h3><div class="sub">${track.name || 'Circuit'} · kept in this browser</div>
    <div class="tabs"></div><div class="sum"></div><div class="cols"><div><h4>Best laps</h4><div class="top"></div></div><div><h4>Recent laps</h4><div class="recent"></div></div></div>
    <div class="row"><button class="clear">Clear this car's times</button><button class="close">Close</button></div></div>`;
  document.body.appendChild(box);
  const q = (s) => box.querySelector(s);
  let carId = Object.keys(cars)[0], onClose = null;

  const tags = (e) => (e.f || []).map(f => `<span class="tag">${f === 'start' ? 'standing start' : f === 'rec' ? 'recovered' : f}</span>`).join('');
  const sess = (e) => (e.m === 'race' ? 'Race' : 'Practice');
  function render() {
    calm();
    q('.tabs').innerHTML = Object.entries(cars).map(([id, d]) => `<button data-id="${id}" class="${id === carId ? 'on' : ''}">${d.name || id} <span style="opacity:.6">(${list(id).length})</span></button>`).join('');
    q('.tabs').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { carId = b.dataset.id; render(); }));
    const L = list(carId), pb = best(carId), ok = L.filter(counts);
    const bs = [0, 1, 2].map(i => { let m = null; for (const e of ok) if (e.s && e.s[i] != null && (m == null || e.s[i] < m)) m = e.s[i]; return m; });
    const ideal = bs.every(x => x != null) ? bs[0] + bs[1] + bs[2] : null;
    q('.sum').innerHTML = `<div><small>Personal best</small><b>${pb ? fmt(pb.t) : '–'}</b><span>${pb ? `${sess(pb)} · ${date(pb.d)}` : 'no laps yet'}</span></div>
      <div><small>Best possible (best sectors)</small><b>${ideal ? fmt(ideal) : '–'}</b><span>${bs.map(fmtS).join(' · ')}</span></div>
      <div><small>Laps recorded</small><b>${L.length}</b><span>${L.length ? 'since ' + new Date(L[0].d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</span></div>`;
    const head = '<tr><th>#</th><th>Lap</th><th>S1</th><th>S2</th><th>S3</th><th>When</th></tr>';
    const sc = (e, i) => `<td class="${e.s && bs[i] != null && e.s[i] === bs[i] ? 'best' : ''}">${fmtS(e.s && e.s[i])}</td>`;
    const top = ok.slice().sort((a, b) => a.t - b.t).slice(0, 10);
    q('.top').innerHTML = top.length ? `<table>${head}${top.map((e, i) => `<tr class="${e === pb ? 'pb' : ''}"><td>${i + 1}</td><td class="t">${fmt(e.t)}</td>${sc(e, 0)}${sc(e, 1)}${sc(e, 2)}<td>${sess(e)} · ${date(e.d)}${tags(e)}</td></tr>`).join('')}</table>` : '<div class="empty">No laps yet with this car. Complete a lap in practice or a race and it is saved here.</div>';
    const rec = L.slice(-20).reverse();
    q('.recent').innerHTML = rec.length ? `<table><tr><th>Lap</th><th>to PB</th><th>S1</th><th>S2</th><th>S3</th><th>When</th></tr>${rec.map(e => `<tr class="${e === pb ? 'pb' : ''}"><td class="t">${fmt(e.t)}</td><td>${e === pb ? 'PB' : pb ? delta(e.t - pb.t) : ''}</td>${sc(e, 0)}${sc(e, 1)}${sc(e, 2)}<td>${date(e.d)}${tags(e)}</td></tr>`).join('')}</table>` : '<div class="empty">–</div>';
    q('.clear').disabled = !L.length;
  }
  q('.close').addEventListener('click', () => api.close());
  box.addEventListener('click', (e) => { if (e.target === box) api.close(); });
  let sure = 0;
  const calm = () => { clearTimeout(sure); sure = 0; const b = q('.clear'); b.textContent = "Clear this car's times"; b.style.background = b.style.color = ''; };
  q('.clear').addEventListener('click', () => {
    const b = q('.clear');   // asked on the button itself: a browser's own dialog can't be answered with a controller
    if (!sure) { sure = setTimeout(calm, 4000); b.textContent = `Delete all ${list(carId).length}? Press again`; b.style.background = 'var(--red)'; b.style.color = '#fff'; return; }
    delete store[key(track.id, carId)]; save(); render();
  });
  window.addEventListener('keydown', (e) => { if (!box.classList.contains('hidden') && e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); api.close(); } }, true);

  const api = {
    /** the circuit whose times are shown and recorded */
    setTrack(t) { track = t; q('.sub').textContent = `${t.name || 'Circuit'} · kept in this browser`; },
    get open() { return !box.classList.contains('hidden'); },
    show(id, closed) { if (id && cars[id]) carId = id; onClose = closed || null; store = load(); render(); box.classList.remove('hidden'); },
    close() { box.classList.add('hidden'); const f = onClose; onClose = null; if (f) f(); },
    /** a completed lap; returns { pb, prev } (prev = the old personal best, if any) */
    record(cId, lap) {
      const prev = best(cId), k = key(track.id, cId), L = store[k] || (store[k] = []);
      const e = { t: +lap.t.toFixed(3), s: (lap.s || []).map(x => (x == null ? null : +x.toFixed(3))), d: Date.now(), m: lap.mode, f: lap.flags && lap.flags.length ? lap.flags : undefined };
      L.push(e); if (L.length > MAX_PER) L.splice(0, L.length - MAX_PER); save();
      return { pb: counts(e) && (!prev || e.t < prev.t), prev };
    },
    best(cId) { const b = best(cId); return b ? b.t : null; },
  };
  return api;
}
