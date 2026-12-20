// Input: keyboard (filtered, speed-sensitive), gamepad, and learnable wheel/pedal mapping.
const LS = 'gridline.controls.v1';

export class Input {
  constructor() {
    this.keys = new Set(); this.events = [];
    this.steerK = 0; this.thrK = 0; this.brkK = 0; this.clK = 0;
    this.map = this.load() || { steerAxis: 0, steerInvert: false, steerRange: 1, thrAxis: -1, brkAxis: -1, clAxis: -1, pedalInvert: true, up: 5, down: 4, deadzone: 0.04, gamma: 1.4 };
    this.prevBtn = []; this.device = 'keyboard'; this.learning = null;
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
  reset() { this.keys.clear(); this.events.length = 0; this.steerK = 0; this.thrK = 0; this.brkK = 0; this.clK = 0; }
  load() { try { return JSON.parse(localStorage.getItem(LS)); } catch { return null; } }
  save() { try { localStorage.setItem(LS, JSON.stringify(this.map)); } catch {} }
  onKey(code) {
    const m = { KeyE: 'up', ShiftRight: 'up', KeyX: 'up', KeyQ: 'down', ControlRight: 'down', KeyZ: 'down', KeyC: 'camera', KeyR: 'reset', Escape: 'pause', KeyP: 'pause', KeyH: 'hud', KeyM: 'mute', KeyI: 'starter', KeyV: 'watch', KeyB: 'mirrors', Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', Digit4: 'cam4', Digit5: 'cam5', KeyU: 'units', KeyN: 'tuner', KeyG: 'setup', KeyJ: 'botdiag', BracketLeft: 'botprev', BracketRight: 'botnext' }[code];
    if (m) this.events.push(m);
  }
  pad() { const ps = navigator.getGamepads ? navigator.getGamepads() : []; for (const p of ps) if (p && p.connected) return p; return null; }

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
      const M = this.map;
      if (this.learning) this.learn(p);
      const ax = (i) => (i >= 0 && i < p.axes.length ? p.axes[i] : 0);
      const btnV = (i) => (p.buttons[i] ? p.buttons[i].value : 0);
      let s = ax(M.steerAxis) * (M.steerInvert ? -1 : 1);
      if (Math.abs(s) < M.deadzone) s = 0; else s = Math.sign(s) * ((Math.abs(s) - M.deadzone) / (1 - M.deadzone));
      const isWheel = M.thrAxis >= 0;
      s = isWheel ? s * M.steerRange : Math.sign(s) * Math.pow(Math.abs(s), M.gamma);
      const pedal = (i) => { if (i < 0) return 0; const v = ax(i); return Math.max(0, Math.min(1, M.pedalInvert ? (1 - v) / 2 : (v + 1) / 2)); };
      const thr = isWheel ? pedal(M.thrAxis) : btnV(7), brk = isWheel ? pedal(M.brkAxis) : btnV(6), cl = M.clAxis >= 0 ? pedal(M.clAxis) : 0;
      if (Math.abs(s) > 0.02 || thr > 0.02 || brk > 0.02) this.device = isWheel ? 'wheel' : 'gamepad';
      if (this.device !== 'keyboard') {
        out.steer = Math.max(-1, Math.min(1, s * (isWheel ? 1 : this.calm(speed, assists.steerCalm))));
        out.throttle = thr; out.brake = brk; out.clutch = Math.max(cl, out.clutch);
      }
      const edge = (i, ev) => { const v = !!(p.buttons[i] && p.buttons[i].pressed); if (v && !this.prevBtn[i]) this.events.push(ev); this.prevBtn[i] = v; };
      edge(M.up, 'up'); edge(M.down, 'down'); if (!isWheel) { edge(0, 'up'); edge(2, 'down'); }
      edge(3, 'camera'); edge(9, 'pause'); edge(8, 'reset');
    }
    return out;
  }
  // steering scale at this speed (m/s): 1 at walking pace, down to 1 − 0.85·k at 60 m/s (134 mph) and beyond
  calm(speed, k = 0) { return 1 - 0.85 * k * Math.min(1, Math.pow(Math.max(0, speed) / 60, 1.2)); }
  take() { const e = this.events; this.events = []; return e; }

  // learn an axis/button: kind ∈ steer|throttle|brake|clutch|up|down
  startLearn(kind, cb) { const p = this.pad(); this.learning = { kind, cb, base: p ? p.axes.slice() : [], btn: p ? p.buttons.map(b => b.pressed) : [], t0: performance.now() }; }
  learn(p) {
    const L = this.learning;
    if (performance.now() - L.t0 > 8000) { this.learning = null; L.cb(false); return; }
    if (L.kind === 'up' || L.kind === 'down') {
      p.buttons.forEach((b, i) => { if (b.pressed && !L.btn[i] && this.learning) { this.map[L.kind] = i; this.learning = null; this.save(); L.cb(true, 'button ' + i); } });
      return;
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
