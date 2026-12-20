// Engine synthesis core, shared verbatim by the AudioWorklet and the ScriptProcessor fallback.
// Physically-inspired: each cylinder firing launches an exhaust pressure pulse into its bank's
// primary pipe (modelled as a damped waveguide), banks merge, induction & mechanical layers added.
// Every voicing parameter is live-tunable (see TUNE_PARAMS and the in-game engine sound panel).

// name, label, min, max, step, default, unit/help. Defaults voice a deep, hard-edged Kentblock DFV.
export const TUNE_PARAMS = [
  ['volume', 'Engine volume', 0, 2, 0.01, 1.0, ''],
  ['sample', 'Real recording mix', 0, 1, 0.01, 1.0, 'blend of the real DFV recording over the synth'],
  ['sampleLevel', 'Recording level', 0, 2, 0.01, 1.0, 'loudness of the recording vs the synth'],
  ['sampleLo', 'Recording fades in from', 1500, 8000, 10, 2200, 'rpm — synth only below this'],
  ['sampleRpm', 'Recording pitch reference', 2500, 9000, 10, 6250, 'rpm the recording was made at — lower = higher pitch (a V12 fires 1.5× as often as a V8: ≈ 4,170)'],
  ['sampleSmooth', 'Recording: smoothing layer', 0, 1, 0.01, 0, 'second, time-offset copy blended in — evens out the V8 burble toward a V12 howl'],
  ['sampleHarm', 'Recording: layer 2 pitch', 0.5, 2, 0.01, 1.0, '× pitch of the smoothing layer (1.5 adds a fifth above, 2 an octave)'],
  ['sampleWail', 'Recording: wail boost', 0, 15, 0.1, 0, 'dB — upper-mid lift that rises with revs (the V12 scream)'],
  ['sampleWailHz', 'Recording: wail pitch', 800, 6000, 10, 2400, 'Hz at 10,000 rpm'],
  ['sampleLowCut', 'Recording: low cut', 20, 600, 1, 20, 'Hz — trims the V8 thump'],
  ['pipeLen', 'Exhaust primary length', 0.4, 1.8, 0.01, 1.08, 'm — longer = deeper resonance'],
  ['collector', 'Collector position', 0.2, 0.8, 0.01, 0.5, '× primary length'],
  ['reflect', 'Pipe reflection', 0.1, 0.85, 0.01, 0.62, 'how strongly the pipes ring'],
  ['tone', 'Pipe brightness', 0.05, 0.8, 0.01, 0.26, 'damping of the pipe waves'],
  ['pulseWidth', 'Pulse width', 0.5, 3, 0.01, 1.0, '× — wider = rounder, less fizz'],
  ['ring', 'Pulse ring pitch', 120, 1800, 1, 330, 'Hz'],
  ['ringMix', 'Pulse ring amount', 0, 1, 0.01, 0.22, ''],
  ['pulseNoise', 'Combustion noise', 0, 0.6, 0.01, 0.1, ''],
  ['rasp', 'Rasp / distortion', 0, 2, 0.01, 0.5, 'rises with throttle'],
  ['bass', 'Bass weight', 0, 2.5, 0.01, 1.15, 'boost below ~170 Hz'],
  ['bright', 'Treble cut', 1200, 16000, 10, 5200, 'Hz — lower = darker'],
  ['rumble', 'Cylinder imbalance', 0, 0.6, 0.01, 0.28, 'adds the uneven, bassy beat'],
  ['intake', 'Intake roar', 0, 1.5, 0.01, 0.38, 'throttle-trumpet noise under load'],
  ['mech', 'Mechanical body', 0, 2, 0.01, 0.75, 'deep crank/block rumble and valvetrain clatter'],
  ['whine', 'Gear whine', 0, 2, 0.01, 0.5, 'straight-cut gearbox'],
  ['muffle', 'Cockpit muffling', 0, 0.9, 0.01, 0.4, 'engine behind you vs outside'],
  ['even', 'Level evening', 0, 1, 0.01, 0.7, 'smooths volume dips across the rev range'],
  ['crackle', 'Overrun crackle', 0, 1, 0.01, 0, 'pops when lifting off (0 = none)'],
];
export const TUNE_DEFAULTS = Object.fromEntries(TUNE_PARAMS.map(p => [p[0], p[5]]));

export const SYNTH_SRC = String.raw`
class EngineSynth {
  constructor(sr, cfg) {
    this.sr = sr; cfg = cfg || {};
    this.cyl = cfg.cylinders || 8;
    // DFV flat-plane firing order 1-8-3-6-4-5-2-7 → banks alternate L,R
    this.bankOf = []; for (let i=0;i<this.cyl;i++) this.bankOf.push(i & 1);   // V8 flat-plane and 60° V12 both alternate banks
    this.cylR = []; for (let i=0;i<this.cyl;i++) this.cylR.push(Math.random()*2-1);
    this.cylVar = new Array(this.cyl).fill(1);
    this.phase = 0; this.lastSlot = -1;
    this.pulses = [[],[]];
    this.dl = [new Float32Array(8192), new Float32Array(8192)]; this.dw = [0,0];
    this.D = [1,1]; this.D2 = [1,1];
    this.lp = [0,0]; this.lp2=[0,0];
    this.n1=0; this.n2=0; this.hp=0; this.hpx=0; this.whP=0; this.whP2=0; this.camP=0; this.intLP=0; this.crP2=0; this.vLP=0; this.vLP2=0; this.mLP=0;
    this.bLP=0; this.oLP=0; this.ms=0.01; this.comp=1; this.starterP=0; this.smRpm = 0; this.smLoad = 0;
    this.crackle = 0; this.cr=0; this.crLP=0; this.crLP2=0; this.crF=110; this.crP=0;
    this.T = {};
    this.setTune(Object.assign({}, cfg.tuneDefaults || {}, cfg.tune || {}));
  }
  setTune(t) {
    Object.assign(this.T, t); const T = this.T, sr = this.sr;
    const L = T.pipeLen ?? 1.08;
    this.D = [Math.round(sr * 2 * L / 610), Math.round(sr * 2 * L * 1.04 / 610)];   // banks differ slightly
    this.D2 = this.D.map(d => Math.max(2, Math.round(d * (T.collector ?? 0.5))));
    for (let i=0;i<this.cyl;i++) this.cylVar[i] = 1 + this.cylR[i] * (T.rumble ?? 0.22) * 0.5;
    this.kBass = 1 - Math.exp(-6.283 * 170 / sr);
    this.kBright = 1 - Math.exp(-6.283 * Math.min(T.bright ?? 5200, sr * 0.45) / sr);
    // pipe feedback: total loop gain must stay below 1 or the waveguide runs away. Unchanged up to
    // the knee, then eased toward a hard ceiling of 0.97 so the top of the slider still rings harder.
    const g = Math.max(0, T.reflect ?? 0.62) * 1.38, knee = 0.86;
    const gEff = g <= knee ? g : knee + 0.11 * Math.tanh((g - knee) / 0.11);
    this.kRef = gEff / 1.38;
  }
  reset() {
    this.dl[0].fill(0); this.dl[1].fill(0); this.pulses = [[],[]];
    this.lp = [0,0]; this.lp2 = [0,0]; this.bLP = 0; this.oLP = 0; this.intLP = 0; this.hp = 0; this.hpx = 0;
    this.ms = 0.01; this.comp = 1; this.cr = 0; this.crLP = 0; this.crLP2 = 0; this.n1 = 0; this.n2 = 0;
  }
  noise(){ return Math.random()*2-1; }
  render(out, n, P) {
    const sr=this.sr, T=this.T;
    const tRpm = Math.max(0, P.rpm), tLoad = Math.max(0, Math.min(1, P.load));
    const inter = P.interior, gain = P.gain * (T.volume ?? 1), mis = P.misfire, running = P.running > 0.5;
    const ringMix = T.ringMix, pNoise = T.pulseNoise, pw = T.pulseWidth, crk0 = T.crackle || 0;
    for (let i=0;i<n;i++){
      this.smRpm += (tRpm - this.smRpm) * 0.004; this.smLoad += (tLoad - this.smLoad) * 0.003;
      const rpm = this.smRpm, load = this.smLoad;
      const cyc = rpm / 120;              // 4-stroke cycles per second
      this.phase += cyc / sr; if (this.phase >= 1) this.phase -= 1;
      const slot = Math.floor(this.phase * this.cyl);
      if (slot !== this.lastSlot) {
        this.lastSlot = slot;
        if (running && rpm > 300) {
          let amp = (0.18 + 0.82 * load) * this.cylVar[slot] * (0.93 + Math.random()*0.14 * (1.2 - load));
          if (Math.random() < mis) amp *= 0.05;
          if (crk0 > 0 && load < 0.08 && rpm > 4200 && Math.random() < 0.05 * crk0) { amp += 0.8 * crk0; this.crackle = crk0; }
          const tau = (0.00055 + 0.0009 * Math.sqrt(6000 / Math.max(rpm, 1500))) * pw;
          this.pulses[this.bankOf[slot]].push({ t: 0, amp, tau, ring: T.ring * (0.9 + Math.random()*0.2) });
        } else if (!running && rpm > 80) {
          this.pulses[slot & 1].push({ t: 0, amp: 0.12, tau: 0.004, ring: 220 });
        }
      }
      // optional overrun crackle (off by default): low bursts fed into the pipes
      let crk = 0;
      if (crk0 > 0) {
        if (this.crackle > 0) { this.crackle *= 0.9993; if (Math.random() < 0.004*this.crackle) { this.cr = this.crackle; this.crF = 70 + Math.random()*90; this.crP = 0; } }
        this.cr *= 0.9985;
        const nz = this.noise(); this.crLP += (nz - this.crLP) * 0.09; this.crLP2 += (this.crLP - this.crLP2) * 0.09;
        this.crP += this.crF / sr; if (this.crP > 1) this.crP -= 1;
        if (this.cr > 0.002) crk = this.cr * (0.55*Math.sin(6.283*this.crP) + 2.4*this.crLP2);
      }
      // exhaust banks
      let exh = 0;
      for (let b=0;b<2;b++){
        let x = 0; const list = this.pulses[b];
        for (let k=list.length-1;k>=0;k--){
          const p = list[k]; const t = p.t;
          const env = (1 - Math.exp(-t/0.00012)) * Math.exp(-t/p.tau);
          x += p.amp * env * (0.75 + ringMix*Math.sin(6.283*p.ring*t) + pNoise * this.noise());
          p.t += 1/sr;
          if (t > p.tau*8) list.splice(k,1);
        }
        x += crk * 0.28;
        // primary pipe waveguide (open end: inverting, lossy) + collector branch
        const dl = this.dl[b], w = this.dw[b];
        const rd = dl[(w - this.D[b] + 8192) & 8191], rd2 = dl[(w - this.D2[b] + 8192) & 8191];
        this.lp[b] += (rd - this.lp[b]) * T.tone; this.lp2[b] += (rd2 - this.lp2[b]) * Math.min(0.9, T.tone * 1.4);
        const y = x - this.kRef * this.lp[b] - 0.38 * this.kRef * this.lp2[b];
        dl[w] = y; this.dw[b] = (w + 1) & 8191;
        exh += y * (b ? 1.0 : 0.96);
      }
      // rasp: asymmetric soft saturation rising with load
      const drive = 1.2 + T.rasp * (1.0 + 2.6*load);
      exh = Math.tanh(exh * drive + 0.12*load) - Math.tanh(0.12*load);
      // bass weight: add back the low end of the exhaust
      this.bLP += (exh - this.bLP) * this.kBass; exh += T.bass * 1.5 * this.bLP;
      // induction: throttle-bodies roar (band-limited noise gated by firing) + inlet resonance
      const fire = 0.5 + 0.5*Math.cos(6.283 * this.phase * this.cyl);
      this.n1 += (this.noise() - this.n1) * 0.35; this.n2 += (this.n1 - this.n2) * 0.35;
      const intk = (this.n1 - this.n2) * (0.25 + 0.75*fire) * load * T.intake * (0.5 + rpm/12000);
      // mechanical: straight-cut gear whine + valvetrain chatter at cam speed
      this.whP += P.whine / sr; if (this.whP > 1) this.whP -= 1;
      this.whP2 += P.whine * 2.01 / sr; if (this.whP2 > 1) this.whP2 -= 1;
      const whine = (Math.sin(6.283*this.whP) + 0.4*Math.sin(6.283*this.whP2)) * (0.15 + 0.6*load) * Math.min(1, P.whine/400) * T.whine;
      this.camP += rpm/120/sr*16; if (this.camP>1) this.camP-=1;
      // valvetrain clatter, band-limited so it reads as metal-on-metal rather than hiss
      const vRaw = this.noise() * Math.pow(Math.max(0, Math.sin(6.283*this.camP)), 18) * (0.3 + rpm/9000);
      this.vLP += (vRaw - this.vLP) * 0.22; this.vLP2 += (this.vLP - this.vLP2) * 0.22;
      const valve = this.vLP2 * 2.2;
      // crank/block body: crank-order and 2nd-order tones, roughened by the firing pulses (gruff, low)
      this.crP2 += rpm/60/sr; if (this.crP2 > 1) this.crP2 -= 1;
      const cr = 6.283*this.crP2;
      const body0 = Math.sin(cr) + 0.7*Math.sin(2*cr + 0.6) + 0.35*Math.sin(4*cr + 1.3);
      const body1 = body0 * (0.65 + 0.35*fire) * (0.4 + 0.6*load) * Math.min(1, rpm/2500);
      this.mLP += (body1 - this.mLP) * 0.05;
      const mechBody = this.mLP + 0.25*body1;
      // starter motor
      let st = 0;
      if (P.starter > 0.5) { this.starterP += 260/sr; if (this.starterP>1) this.starterP-=1; st = 0.12*Math.sin(6.283*this.starterP) + 0.05*this.noise(); }
      // interior vs exterior voicing
      const extMix = exh * (1 - T.muffle*inter);
      this.intLP += (extMix - this.intLP) * (0.08 + 0.55*(1-inter));
      let s = this.intLP + intk * (0.5 + inter) + (whine*0.12 + valve*0.1*T.mech) * (0.4 + 1.6*inter) + mechBody*0.25*T.mech*(0.55 + rpm/9000)*(0.6 + 0.8*inter) + st;
      // treble cut
      this.oLP += (s - this.oLP) * this.kBright; s = this.oLP;
      // DC block
      const yv = s - this.hpx + 0.995 * this.hp; this.hpx = s; this.hp = yv;
      // level evening: slow loudness follower nudges toward a throttle-dependent target (pipe resonances still colour the tone)
      this.ms += (yv*yv - this.ms) * 0.00012;
      const tgt = 0.3 * (0.3 + 0.7*load), ev = T.even ?? 0.7;
      const want = Math.min(4, Math.max(0.35, Math.pow(tgt / Math.sqrt(this.ms + 1e-6), ev)));
      this.comp += (want - this.comp) * 0.0002;
      const o = yv * this.comp * gain * 0.5;
      if (!(o > -8 && o < 8)) { this.reset(); out[i] = 0; continue; }   // NaN/runaway guard: recover instead of going silent
      out[i] = o;
    }
  }
}
`;

export const WORKLET_SRC = SYNTH_SRC + String.raw`
class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['rpm','load','gain','interior','misfire','whine','running','starter'].map(n => ({ name: n, defaultValue: n==='running'?1:0, automationRate: 'k-rate' })); }
  constructor(opts) {
    super(); this.s = new EngineSynth(sampleRate, (opts.processorOptions||{}).cfg);
    this.port.onmessage = (e) => { if (e.data && e.data.tune) this.s.setTune(e.data.tune); };
  }
  process(inputs, outputs, params) {
    const o = outputs[0][0]; if (!o) return true;
    const P = this.P || (this.P = {}); for (const k in params) P[k] = params[k][0];   // reused: no garbage on the audio thread
    if (P.gain < 1e-3) { o.fill(0); for (let c = 1; c < outputs[0].length; c++) outputs[0][c].fill(0); return true; }   // parked: a far rival, not rendered
    this.s.render(o, o.length, P);
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(o);
    return true;
  }
}
registerProcessor('engine-synth', EngineProcessor);
`;
