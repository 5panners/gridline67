// Input: keyboard (filtered, speed-sensitive), gamepad, and learnable wheel/pedal mapping.
const LS = 'gridline.controls.v1';
const DEFAULTS = { steerAxis: 0, steerInvert: false, steerRange: 1, thrAxis: -1, brkAxis: -1, clAxis: -1, pedalInvert: true, up: 5, down: 4, deadzone: 0.04, gamma: 1.4 };

export class Input {
  constructor() {
    this.keys = new Set(); this.events = [];
    this.steerK = 0; this.thrK = 0; this.brkK = 0; this.clK = 0;
    this.map = { ...DEFAULTS, ...this.load() };
    this.prevBtn = []; this.blocked = new Set(); this.screen = 'drive'; this.padAt = -1; this.device = 'keyboard'; this.learning = null;
    addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab'].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code); this.device = 'keyboard';
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  /** a new session: nothing held, no queued presses, filtered controls back to rest */
  reset() { this.blockHeld(); this.keys.clear(); this.events.length = 0; this.steerK = 0; this.thrK = 0; this.brkK = 0; this.clK = 0; }
  load() { try { return JSON.parse(localStorage.getItem(LS)); } catch { return null; } }
  save() { try { localStorage.setItem(LS, JSON.stringify(this.map)); } catch {} }
  onKey(code) {
    const m = { KeyE: 'up', ShiftRight: 'up', KeyX: 'up', KeyQ: 'down', ControlRight: 'down', KeyZ: 'down', KeyC: 'camera', KeyR: 'reset', Escape: 'pause', KeyP: 'pause', KeyH: 'hud', KeyM: 'mute', KeyI: 'starter', KeyV: 'watch', KeyB: 'mirrors', Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', Digit4: 'cam4', Digit5: 'cam5', KeyU: 'units', KeyN: 'tuner', KeyG: 'setup', KeyJ: 'botdiag', BracketLeft: 'botprev', BracketRight: 'botnext' }[code];
    if (m) this.events.push(m);
  }
  // the controller in use: the first one connected, until a button is pressed on another
  pad() {
    let ps = []; try { ps = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch {}   // a page can be refused controllers altogether
    ps = ps.filter((p) => p && p.connected); const busy = (p) => p.buttons.some((b) => b.pressed);
    let p = ps.find((q) => q.index === this.padAt);
    if (!p || !busy(p)) p = ps.find(busy) || p || ps[0] || null;
    if (p && p.index !== this.padAt) { this.padAt = p.index; this.blocked.clear(); }
    return p;
  }
  /** which buttons are down, numbered as on an Xbox pad (0 A, 1 B, 2 X, 3 Y, 4/5 LB/RB, 6/7 LT/RT, 8 View, 9 Menu, 10/11 sticks, 12–15 D-pad) */
  buttons(p) {
    const b = Array.from({ length: Math.max(17, p.buttons.length) }, (_, i) => !!(p.buttons[i] && p.buttons[i].pressed));
    if (p.mapping !== 'standard' && p.axes.length > 9) {   // a D-pad reported as one axis: eight directions from −1 (up) clockwise, off the scale at rest
      const k = Math.round((p.axes[9] + 1) * 3.5), on = Math.abs((p.axes[9] + 1) * 3.5 - k) < 0.05 && k >= 0 && k < 8;
      if (on) { b[12] = k === 7 || k < 2; b[15] = k > 0 && k < 4; b[13] = k > 2 && k < 6; b[14] = k > 4; }
    }
    return b;
  }
  /** buttons held now do nothing until they have been let go (the A that chose Resume must not also change gear) */
  blockHeld() { const p = this.pad(); if (p) this.buttons(p).forEach((v, i) => { if (v) this.blocked.add(i); }); }

  // read controls for this frame
  poll(dt, speed, assists) {
    const k = this.keys, out = { steer: 0, throttle: 0, brake: 0, clutch: 0, starter: k.has('KeyI'), lookBack: k.has('KeyB'), lookL: k.has('Comma'), lookR: k.has('Period') };
    // keyboard, rate limited like a driver's hands & feet
    const left = k.has('ArrowLeft') || k.has('KeyA'), right = k.has('ArrowRight') || k.has('KeyD');
    const up = k.has('ArrowUp') || k.has('KeyW'), dn = k.has('ArrowDown') || k.has('KeyS');
    // high-speed calming: less lock and slower hands as speed rises (strength 0 = direct … 1 = very calm)
    const lim = this.calm(speed, assists.steerCalm);
    const tgt = (right ? 1 : 0) - (left ? 1 : 0);
    const rate = (tgt === 0 ? 3.2 : (Math.sign(tgt) !== Math.sign(this.steerK) ? 4.5 : 2.0)) * (0.45 + 0.55 * lim);
    this.steerK += Math.max(-rate * dt, Math.min(rate * dt, tgt * lim - this.steerK));
    this.thrK += Math.max(-8 * dt, Math.min((up ? 3.5 : 8) * dt, (up ? 1 : 0) - this.thrK));
    this.brkK += Math.max(-8 * dt, Math.min(6 * dt, (dn ? 0.92 : 0) - this.brkK));
    this.clK += Math.max(-6 * dt, Math.min(10 * dt, (k.has('Space') ? 1 : 0) - this.clK));
    out.steer = this.steerK; out.throttle = this.thrK; out.brake = this.brkK; out.clutch = this.clK;
    // gamepad / wheel
    const p = this.pad();
    if (p) {
      const M = this.map, std = p.mapping === 'standard', dead = std ? Math.max(M.deadzone, 0.08) : M.deadzone, B = this.buttons(p);   // thumb-sticks rarely rest at exactly nought
      if (this.learning) this.learn(p);
      const ax = (i) => (i >= 0 && i < p.axes.length ? p.axes[i] : 0);
      const btnV = (i) => (p.buttons[i] ? p.buttons[i].value : 0);
      let s = ax(M.steerAxis) * (M.steerInvert ? -1 : 1);
      if (Math.abs(s) < dead) s = 0; else s = Math.sign(s) * ((Math.abs(s) - dead) / (1 - dead));
      const isWheel = M.thrAxis >= 0;
      s = isWheel ? s * M.steerRange : Math.sign(s) * Math.pow(Math.abs(s), M.gamma);
      const pedal = (i) => { if (i < 0) return 0; const v = ax(i); return Math.max(0, Math.min(1, M.pedalInvert ? (1 - v) / 2 : (v + 1) / 2)); };
      const thr = isWheel ? pedal(M.thrAxis) : btnV(7), brk = isWheel ? pedal(M.brkAxis) : btnV(6), cl = M.clAxis >= 0 ? pedal(M.clAxis) : 0;
      if (Math.abs(s) > 0.02 || thr > 0.02 || brk > 0.02) this.device = isWheel ? 'wheel' : 'gamepad';
      if (this.device !== 'keyboard') {
        out.steer = Math.max(-1, Math.min(1, s * (isWheel ? 1 : this.calm(speed, assists.steerCalm))));
        out.throttle = thr; out.brake = brk; out.clutch = Math.max(cl, out.clutch);
      }
      for (const i of this.blocked) if (!B[i]) this.blocked.delete(i);
      const down = (i) => B[i] && !this.blocked.has(i), fire = new Set();
      const edge = (i, ev) => { if (down(i) && !this.prevBtn[i]) { this.device = isWheel ? 'wheel' : 'gamepad'; fire.add(ev); } };
      const drive = this.screen === 'drive', mine = (i) => i !== M.up && i !== M.down;   // a button you taught as a gear shift does only that
      edge(M.up, 'up'); edge(M.down, 'down');
      if (drive) {
        if (!isWheel) { if (mine(0)) edge(0, 'up'); if (mine(2)) edge(2, 'down'); }
        if (mine(3)) edge(3, 'camera');
        if (mine(8)) edge(8, 'reset');
        if (std) {
          if (mine(12)) edge(12, 'watch'); if (mine(14)) edge(14, 'padleft'); if (mine(15)) edge(15, 'padright');
          if (down(1) && mine(1)) out.clutch = 1;
          if (down(13) && mine(13)) out.starter = true;
        }
      }
      if (mine(9)) edge(9, 'pause');
      if (std && M.thrAxis !== 2 && M.brkAxis !== 2 && M.thrAxis !== 3 && M.brkAxis !== 3) {   // right stick: look about (also while a panel is open)
        const rx = ax(2), ry = ax(3); if (ry > 0.6 || down(11)) out.lookBack = true; else if (rx < -0.5) out.lookL = true; else if (rx > 0.5) out.lookR = true;
      }
      this.events.push(...fire); this.prevBtn = B;
    }
    return out;
  }
  // steering scale at this speed (m/s): 1 at walking pace, down to 1 − 0.85·k at 60 m/s (134 mph) and beyond
  calm(speed, k = 0) { return 1 - 0.85 * k * Math.min(1, Math.pow(Math.max(0, speed) / 60, 1.2)); }
  take() { const e = this.events; this.events = []; return e; }

  /** back to the controls as delivered */
  defaults() { this.map = { ...DEFAULTS }; this.save(); }
  // learn an axis/button: kind ∈ steer|throttle|brake|clutch|up|down
  startLearn(kind, cb) { const p = this.pad(); this.learning = { kind, cb, base: p ? p.axes.slice() : [], btn: p ? p.buttons.map(b => b.pressed) : [], t0: performance.now() }; }
  learn(p) {
    const L = this.learning;
    if (performance.now() - L.t0 > 8000) { this.learning = null; L.cb(false); return; }
    if (L.kind === 'up' || L.kind === 'down') {
      p.buttons.forEach((b, i) => { if (b.pressed && !L.btn[i] && this.learning) { this.map[L.kind] = i; this.learning = null; this.save(); L.cb(true, 'button ' + i); } });
      return;
    }
    if (p.mapping === 'standard' && ((L.kind === 'throttle' && p.buttons[7].value > 0.5) || (L.kind === 'brake' && p.buttons[6].value > 0.5))) {   // a pad's triggers are its pedals already
      this.map.thrAxis = -1; this.map.brkAxis = -1; this.learning = null; this.save(); L.cb(true, 'trigger'); return;
    }
    let best = -1, bd = 0.45;
    p.axes.forEach((v, i) => { const d = Math.abs(v - (L.base[i] ?? 0)); if (d > bd) { bd = d; best = i; } });
    if (best >= 0) {
      const key = { steer: 'steerAxis', throttle: 'thrAxis', brake: 'brkAxis', clutch: 'clAxis' }[L.kind];
      this.map[key] = best;
      if (L.kind !== 'steer') this.map.pedalInvert = (L.base[best] ?? 0) > 0;
      this.learning = null; this.save(); L.cb(true, 'axis ' + best);
    }
  }
}
