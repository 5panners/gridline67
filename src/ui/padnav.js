// Everything on screen, worked with a game controller: the menus, pause, results, lap times, and the sound, car setup
// and bot diagnostics panels. Driving itself is in ui/input.js.
//   menus:  D-pad or left stick moves · A selects · B back · LB/RB tabs · right stick scrolls
//   panels: open while you drive, so the D-pad moves and the sticks, triggers and LB/RB stay with the car
const CSS = `
.padcur{outline:4px solid #ffd257!important;outline-offset:3px!important;box-shadow:0 0 0 3px #000a,0 0 22px 4px #ffd25788!important}
input[type=range].padcur{outline-offset:5px!important}
.padedit{outline-color:#fff!important}
#panel .padcur{scroll-margin:24px 0 120px}
#tuner .padcur,#setup .padcur,#bdPanel .padcur{scroll-margin:46px 0;outline-width:3px!important}
#padHint{display:flex;flex-wrap:wrap;gap:4px 14px;flex-basis:100%;grid-column:1/-1;margin-top:8px;color:inherit;font:600 13px/1.4 "Josefin Sans",sans-serif;pointer-events:none}
#padHint.hidden{display:none}
.startbar .padcur{scroll-margin:0!important}
#padHint b{display:inline-block;min-width:20px;padding:0 6px;margin-right:5px;border-radius:10px;background:#f1e9d2;color:#14130f;border:1px solid #14130f55;text-align:center;font:700 12px/20px Oswald,sans-serif}
body.pad #note{display:none}
#padList{position:fixed;z-index:60;overflow:auto;background:#0b2a1a;color:#f1e9d2;border:2px solid #e3b23c;border-radius:3px;box-shadow:0 8px 30px #000a;font:16px/1.3 "Josefin Sans",sans-serif}
#padList div{padding:10px 14px;cursor:pointer}
#padList div.on{background:#e3b23c;color:#0b2a1a;font-weight:700}
`;
const UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
const DIR = { [UP]: [0, -1], [DOWN]: [0, 1], [LEFT]: [-1, 0], [RIGHT]: [1, 0] };
const PICK = 'button, select, summary, h3, input[type=checkbox], input[type=range], input[type=number]';

/** @param screens () => the screens in order, topmost first: { el, first, live, back, start, tabs, open } */
export function buildPadNav(input, screens) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const hint = document.createElement('div'); hint.id = 'padHint'; hint.className = 'hidden';   // lives in the footer of whichever screen is open, so it never covers anything
  let active = false, scr = null, cur = null, at = null, prev = [], held = -1, heldT = 0, reps = 0, last = 0, edit = null, drop = null, hintKey = '', learnt = false, mx = NaN, my = NaN;   // mx, my: where the mouse last was, so a knock of the desk isn't a hand on it

  const shown = (e) => !e.disabled && e.getClientRects().length > 0 && (!e.checkVisibility || e.checkVisibility());
  const items = () => [...scr.el.querySelectorAll(PICK)].filter((e) => shown(e)
    && !(e.tagName === 'H3' && !e.closest('#setup .list')) && !(e.type === 'number' && e.closest('#setup')));
  // where a control is; what scrolls lies between a panel's fixed header and footer, however far it is scrolled
  const place = (e) => {
    const r = e.getBoundingClientRect(), foot = e.closest('.btns, .startbar'), body = e.closest('.list'), z = foot ? 2e5 : body ? 1e5 : e.closest('header') ? 0 : 1e5;
    return { x0: r.left, x1: r.right, y0: r.top + z, y1: r.bottom + z };
  };
  function focus(e) {
    if (cur && cur !== e) cur.classList.remove('padcur');
    cur = e || null; if (!cur) return;
    at = place(cur);
    if (active) { cur.classList.add('padcur'); cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); at = place(cur); }
  }
  // the control in that direction: nearest first, strongly preferring one in line
  function move(d) {
    const [dx, dy] = DIR[d], list = items(); if (!list.length) return;
    let a = cur && place(cur), best = null, bs = 1e12;
    if (!a) { focus(list[0]); return; }
    const gap = (p0, p1, q0, q1) => Math.max(0, q0 - p1, p0 - q1);
    for (const e of list) {
      if (e === cur) continue; const b = place(e);
      const main = dx ? (dx > 0 ? b.x0 - a.x1 : a.x0 - b.x1) : (dy > 0 ? b.y0 - a.y1 : a.y0 - b.y1);
      if (main < -6) continue;
      const side = dx ? gap(a.y0, a.y1, b.y0, b.y1) : gap(a.x0, a.x1, b.x0, b.x1);
      if (dx && side > 0) continue;   // left and right stay in the row
      const off = dx ? Math.abs(b.y0 + b.y1 - a.y0 - a.y1) / 2 : Math.abs(b.x0 - a.x0);
      const s = main + side * 2 + off * 0.12; if (s < bs) { bs = s; best = e; }
    }
    if (!best && dy) best = dy > 0 ? list.reduce((m, e) => (place(e).y0 < place(m).y0 - 1 ? e : m)) : list.reduce((m, e) => (place(e).y0 > place(m).y0 + 1 ? e : m));   // off the end: round to the other
    if (best) focus(best);
  }
  // a slider or a number: single steps, then faster while held. A number typed by hand may pass the slider's ends.
  function nudge(e, dir) {
    const rng = e.type === 'range' ? e : e.closest('.p') && e.closest('.p').querySelector('input[type=range]');
    const step = rng ? parseFloat(rng.step) || 1 : 1, span = rng ? rng.max - rng.min : 172;
    const inc = reps < 5 ? step : Math.max(step, Math.round(span / (reps < 25 ? 80 : 30) / step) * step);
    let v = (parseFloat(e.value) || 0) + dir * inc;
    if (e.type === 'number') { if (e.min !== '') v = Math.max(+e.min, v); if (e.max !== '') v = Math.min(+e.max, v); }
    e.value = +v.toFixed(6);
    e.dispatchEvent(new Event(e.type === 'range' ? 'input' : 'change', { bubbles: true }));
  }
  const endEdit = () => { if (edit) edit.classList.remove('padcur', 'padedit'); edit = null; };
  function openList(sel) {
    const el = document.createElement('div'), r = sel.getBoundingClientRect(); el.id = 'padList';
    [...sel.options].forEach((o) => { const d = document.createElement('div'); d.textContent = o.textContent; el.appendChild(d); });
    document.body.appendChild(el); drop = { sel, el, i: Math.max(0, sel.selectedIndex) };
    const h = Math.min(el.scrollHeight + 4, innerHeight - 20); el.style.maxHeight = h + 'px'; el.style.minWidth = r.width + 'px';
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px'; el.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - h - 10)) + 'px';
    [...el.children].forEach((d, i) => d.addEventListener('click', () => { drop.i = i; closeList(true); }));
    markList();
  }
  const markList = () => [...drop.el.children].forEach((d, i) => { d.classList.toggle('on', i === drop.i); if (i === drop.i) d.scrollIntoView({ block: 'nearest' }); });
  function closeList(take) {
    const { sel, el, i } = drop; drop = null; el.remove();
    if (take && sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  function press(e) {
    if (!e) return;
    if (e.tagName === 'SELECT') openList(e);
    else if (e.type === 'number' || (e.type === 'range' && e.closest('#setup'))) {
      edit = e.type === 'number' ? e : e.closest('.p').querySelector('input[type=number]'); edit.classList.add('padcur', 'padedit');
    } else if (e.type !== 'range') e.click();
  }
  function dirPress(d) {
    const h = d === LEFT ? -1 : d === RIGHT ? 1 : 0;
    if (drop) { const n = drop.el.children.length; if (!h) { drop.i = (drop.i + (d === UP ? -1 : 1) + n) % n; markList(); } return; }
    if (edit) { nudge(edit, h || (d === UP ? 1 : -1)); return; }
    if (h && cur && cur.type === 'range') { nudge(cur, h); return; }
    if (h && cur && cur.tagName === 'H3') { const s = items().filter((e) => e.tagName === 'H3'), n = s[s.indexOf(cur) + h]; if (n) focus(n); return; }   // car setup: section to section
    move(d);
  }

  const HINTS = {
    list: [['A', 'Choose'], ['B', 'Cancel']], edit: [['D-pad', 'Change'], ['A', 'Done']],
    range: [['◀\uFE0E ▶\uFE0E', 'Adjust'], ['Y', 'Reset'], ['B', 'Close']], setup: [['◀\uFE0E ▶\uFE0E', 'Adjust'], ['A', 'Beyond the slider'], ['Y', 'Reset'], ['B', 'Close']],
    head: [['◀\uFE0E ▶\uFE0E', 'Section'], ['A', 'Fold'], ['B', 'Close']],
  };
  function showHint() {
    let k = '', h = null;
    if (active && scr) {
      k = drop ? 'list' : edit ? 'edit' : cur && cur.type === 'range' ? (cur.closest('#setup') ? 'setup' : 'range') : cur && cur.tagName === 'H3' ? 'head' : 's' + scr.id;
      h = HINTS[k] || [[scr.live ? 'D-pad' : '✚', 'Move'], ['A', 'Select'], ...(scr.back ? [['B', scr.backName || 'Back']] : []), ...(scr.tabs ? [['LB RB', scr.tabName || 'Tabs']] : []), ...(scr.startName ? [['Menu', scr.startName]] : [])];
    }
    if (h) { const foot = [...scr.el.querySelectorAll('.startbar, .btns, .box')].find(shown) || scr.el; if (hint.parentNode !== foot) foot.appendChild(hint); }
    if (k === hintKey) return; hintKey = k;
    hint.classList.toggle('hidden', !h);
    if (h) hint.innerHTML = h.map(([b, t]) => `<span><b>${b}</b>${t}</span>`).join('');
  }
  function setActive(on) {
    if (on === active) return; active = on; document.body.classList.toggle('pad', on);
    if (!on) { if (cur) cur.classList.remove('padcur'); if (drop) closeList(false); endEdit(); } else if (cur) focus(cur);
  }
  for (const ev of ['pointerdown', 'keydown', 'pointermove']) addEventListener(ev, (e) => { if (!e.isTrusted || (drop && drop.el.contains(e.target)) ) return; if (ev === 'pointermove') { const d = Math.abs(e.clientX - mx) + Math.abs(e.clientY - my); if (!(d > 6)) { if (d !== d) { mx = e.clientX; my = e.clientY; } return; } mx = e.clientX; my = e.clientY; } setActive(false); }, true);

  function step(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    // which screen is in front
    const next = screens().find((s) => s.el && !s.el.classList.contains('hidden')) || null;
    if ((next && next.id) !== (scr && scr.id)) {
      if (drop) closeList(false); endEdit(); if (cur) cur.classList.remove('padcur');
      scr = next; cur = null; held = -1; input.blockHeld();   // a button still down from the last screen does nothing in this one
      if (scr) { const f = scr.first && scr.first(); focus(f && shown(f) ? f : items()[0]); }
    }
    input.screen = !scr ? 'drive' : scr.live ? 'panel' : 'menu';
    const p = input.pad(); if (!p) { prev = []; showHint(); return; }
    const b = input.buttons(p), ax = (i) => p.axes[i] || 0, std = p.mapping === 'standard';
    // the left stick is a D-pad in the menus; in a panel it steers the car
    if (scr && !scr.live && std) { const x = ax(0), y = ax(1); if (Math.max(Math.abs(x), Math.abs(y)) > 0.55) { if (Math.abs(x) > Math.abs(y)) b[x > 0 ? RIGHT : LEFT] = true; else b[y > 0 ? DOWN : UP] = true; } }
    const was = prev; prev = b; const hit = (i) => b[i] && !was[i], any = b.some((v, i) => v && !was[i]);
    if (input.learning) { learnt = true; return; }
    if (learnt) { if (b.some(Boolean)) return; learnt = false; }   // the button just taught isn't also a menu press
    const woke = any && !active; if (any) setActive(true);
    if (!scr) { showHint(); return; }
    // the list may have been redrawn, or the control hidden: take the one now nearest the same place
    if (cur && (!cur.isConnected || !shown(cur) || !scr.el.contains(cur))) {
      endEdit(); const l = items(); let m = null, md = 1e12; if (at) for (const e of l) { const q = place(e), d = Math.abs(q.x0 - at.x0) + Math.abs(q.y0 - at.y0); if (d < md) { md = d; m = e; } } focus(m || l[0]);
    } else if (!cur) focus(items()[0]);
    if (woke && !scr.live && !hit(9)) { held = -1; showHint(); return; }   // the first press only shows where you are
    // directions, repeating while held
    let d = -1; for (const i of [UP, DOWN, LEFT, RIGHT]) if (b[i]) { d = i; break; }
    if (d < 0) held = -1;
    else if (!was[d] || (held >= 0 && held !== d)) { held = d; heldT = 0.36; reps = 0; dirPress(d); }
    else if (held === d && (heldT -= dt) <= 0) { heldT = 0.07; reps++; dirPress(d); }
    if (hit(0)) { if (drop) closeList(true); else if (edit) endEdit(); else press(cur); }
    else if (hit(1)) { if (drop) closeList(false); else if (edit) endEdit(); else if (scr.back) scr.back(); }
    else if (hit(3) && cur && cur.type === 'range') cur.dispatchEvent(new Event('dblclick'));
    else if (!scr.live && !drop && !edit) {
      if (scr.tabs && (hit(4) || hit(5))) { scr.tabs(hit(5) ? 1 : -1); }
      else if (hit(9) && scr.start) scr.start();
    }
    if (std && !scr.live && Math.abs(ax(3)) > 0.2) {   // right stick scrolls whatever has more to show
      let e = null; for (const q of [scr.el, ...scr.el.querySelectorAll('.box, .list, .cols')]) if (q.scrollHeight > q.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(q).overflowY)) e = q;
      if (e) e.scrollTop += ax(3) * 900 * dt;
    }
    showHint();
  }
  const run = (now) => { requestAnimationFrame(run); try { step(now); } catch (e) { if (!run.seen) { run.seen = true; console.error('[controller]', e); } } };
  requestAnimationFrame(run);
  return { get active() { return active; }, get current() { return cur; } };
}
