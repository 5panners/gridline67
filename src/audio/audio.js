// Audio director: engines with distance/doppler/panning, tyres, wind, crowd, tannoy.
import { SYNTH_SRC, WORKLET_SRC, TUNE_DEFAULTS } from './enginesynth.js';
const TUNE_KEY = 'gridline.engineTune.v3';
import { slideOf } from '../render/skidmarks.js';
import DFV_REC from '../assets/dfv-recording.mp3';
const REC_LOOP = [0.5, 5.5]; // seconds: seamless loop inside cyclic padding

const C_SOUND = 343;
const MIX_KEY = 'gridline.mix.v1';
// every separately adjustable sound: key, label, help. Levels are 0..2 (shown as 0–200%).
export const MIX_CHANNELS = [
  ['master', 'Master', 'everything'],
  ['engine', 'Your engine', ''],
  ['rivals', 'Rival engines', ''],
  ['squeal', 'Tyre squeal', 'cornering at the limit'],
  ['skid', 'Lock-up & wheelspin', ''],
  ['rivTyre', 'Rival tyres', ''],
  ['wind', 'Wind', ''],
  ['road', 'Road rumble', ''],
  ['grass', 'Grass & verges', ''],
  ['scrape', 'Body scraping', ''],
  ['shift', 'Gear change clunk', ''],
  ['impact', 'Impacts', ''],
  ['crowd', 'Crowd murmur', ''],
  ['cheer', 'Crowd cheering', 'as cars pass the stands'],
  ['reverb', 'Outdoor echo', 'reverb on crowd'],
];
export const MIX_DEFAULTS = Object.fromEntries(MIX_CHANNELS.map(c => [c[0], 1]));

export class AudioSystem {
  constructor() {
    this.ready = false; this.voices = new Map(); this.muted = false; this.demo = null;
    this.tunes = {}; this.tuneCar = null;
    let sm = {}; try { sm = JSON.parse(localStorage.getItem(MIX_KEY) || '{}'); } catch {}
    this.mixLv = Object.assign({}, MIX_DEFAULTS, sm);
  }
  // per-sound levels (audio tab)
  setMix(m) {
    Object.assign(this.mixLv, m);
    try { localStorage.setItem(MIX_KEY, JSON.stringify(this.mixLv)); } catch {}
    if (!this.mix) return;
    const now = this.ctx.currentTime;
    for (const k in this.mix) this.mix[k].gain.setTargetAtTime(this.mixLv[k] ?? 1, now, 0.03);
  }
  resetMix() { this.mixLv = Object.assign({}, MIX_DEFAULTS); this.setMix({}); }
  // live engine voicing: applies to every engine immediately and is remembered between visits
  // Engine voicing is per car model: each has its own defaults (def.engine.sound.tune) and saved tweaks.
  // The tuner edits the player's car (tuneCar).
  tuneDefaultsFor(def) { return Object.assign({}, TUNE_DEFAULTS, (def && def.engine.sound.tune) || {}); }
  tuneKey(def) { return !def || def.id === 'lotus49' ? TUNE_KEY : 'gridline.engineTune.' + def.id + '.v2'; }
  tuneFor(def) {
    const id = def ? def.id : '_';
    if (!this.tunes[id]) { let saved = {}; try { saved = JSON.parse(localStorage.getItem(this.tuneKey(def)) || '{}'); } catch {} this.tunes[id] = Object.assign(this.tuneDefaultsFor(def), saved); }
    return this.tunes[id];
  }
  setTuneCar(def) { this.tuneCar = def; }
  get tune() { return this.tuneFor(this.tuneCar); }
  get tuneHasRecording() { return !!(this.tuneCar && this.tuneCar.engine.sound.recording); }
  setTune(t) {
    const def = this.tuneCar, T = this.tuneFor(def); Object.assign(T, t);
    try { localStorage.setItem(this.tuneKey(def), JSON.stringify(T)); } catch {}
    for (const v of this.voices.values()) { if (def && v.car.def.id !== def.id) continue; if (v.synth) v.synth.setTune(T); else v.node.port.postMessage({ tune: T }); }
  }
  resetTune() { this.tunes[this.tuneCar ? this.tuneCar.id : '_'] = this.tuneDefaultsFor(this.tuneCar); this.setTune({}); }
  // free-rev sweep on the player's engine (for tuning while stopped): idle → 10,500 on full throttle, then lift
  setDemo(on) { this.demo = on ? { t: 0 } : null; }

  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    // 'balanced' rather than 'interactive': a slightly bigger output buffer (a few ms more latency) so a busy frame or
    // a hiccup on the audio thread doesn't run it dry, which is heard as the sound cutting out
    const ctx = this.ctx = new AC({ latencyHint: 'balanced' });
    // a controller button isn't a "click" to every browser: resume() may then wait for ever, so the game doesn't wait for it
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    // if the browser stops the audio while we want it running (device change, another app or tab taking the output,
    // the OS interrupting it), start it again; when that needs a user gesture, the next click or key does it
    this.wantRun = true;
    const kick = () => { if (this.wantRun && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); };
    ctx.addEventListener('statechange', () => { if (this.wantRun && ctx.state !== 'running') setTimeout(kick, 250); });
    for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, kick, true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.engBus = ctx.createGain(); this.engBus.connect(this.master);
    this.fxBus = ctx.createGain(); this.fxBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.8; this.ambBus.connect(this.master);
    // outdoor slap-back reverb for crowd / tannoy
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(2.2, 2.8); const vg = ctx.createGain(); vg.gain.value = 0.5; this.verb.connect(vg);
    // mixer: one gain per sound, between the source and its bus
    const busOf = { master: null, engine: this.engBus, rivals: this.engBus, crowd: this.ambBus, cheer: this.ambBus, reverb: this.master };
    this.mix = {};
    for (const [k] of MIX_CHANNELS) { const g = ctx.createGain(); g.gain.value = this.mixLv[k] ?? 1; this.mix[k] = g; if (k !== 'master') g.connect(busOf[k] || this.fxBus); }
    vg.connect(this.mix.reverb);
    this.master.disconnect(); this.master.connect(this.mix.master); this.mix.master.connect(comp);
    this.noiseBuf = this.makeNoise(4);
    try {
      // some pages that embed the game refuse one kind of address but take the other
      try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }))); }
      catch (e) { await ctx.audioWorklet.addModule('data:application/javascript;charset=utf-8,' + encodeURIComponent(WORKLET_SRC)); }
      this.worklet = true;
    } catch (e) { this.worklet = false; this.SynthClass = new Function(SYNTH_SRC + '; return EngineSynth;')(); }
    try { this.recBuf = await ctx.decodeAudioData(DFV_REC.buffer.slice(DFV_REC.byteOffset, DFV_REC.byteOffset + DFV_REC.byteLength)); }
    catch (e) { console.warn('engine recording failed to decode', e); this.recBuf = null; }
    this.buildPlayerFx(); this.buildAmbience();
    this.ready = true;
  }

  makeNoise(sec) { const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  impulse(sec, decay) { const r = this.ctx.sampleRate, b = this.ctx.createBuffer(2, r * sec, r); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) { const t = i / r; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t / sec, decay) * (t < 0.12 ? 0.3 : 1) + (Math.abs(t - 0.18) < 0.002 ? 0.6 : 0); } } return b; }
  noiseSrc() { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random() * 3); return s; }

  // ---------------------------------------------------------------- engines
  addEngine(car, isPlayer) {
    if (!this.ready) return;
    const ctx = this.ctx, cfg = Object.assign({}, car.def.engine.sound, { tuneDefaults: this.tuneDefaultsFor(car.def), tune: this.tuneFor(car.def) });
    let node, P, synth = null;
    if (this.worklet) {
      node = new AudioWorkletNode(ctx, 'engine-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { cfg } });
      P = (k) => node.parameters.get(k);
    } else {
      node = ctx.createScriptProcessor(2048, 0, 1);
      synth = new this.SynthClass(ctx.sampleRate, cfg); const params = { rpm: 0, load: 0, gain: 0, interior: 0, misfire: 0, whine: 0, running: 1, starter: 0 };
      node.onaudioprocess = (e) => { const o = e.outputBuffer.getChannelData(0); if (params.gain < 1e-3) o.fill(0); else synth.render(o, o.length, params); };   // silent engines cost nothing
      const fake = {}; for (const k in params) fake[k] = { set value(v) { params[k] = v; }, get value() { return params[k]; }, setTargetAtTime(v) { params[k] = v; } };
      P = (k) => fake[k];
    }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 16000; lp.Q.value = 0.5;
    const pan = ctx.createStereoPanner();
    const g = ctx.createGain(); g.gain.value = 0;
    // synth and real recording are blended before the shared distance filter / pan / level
    const synG = ctx.createGain(); node.connect(synG).connect(lp);
    let rec = null, recG = null;
    if (this.recBuf && cfg.recording) {
      rec = ctx.createBufferSource(); rec.buffer = this.recBuf; rec.loop = true; rec.loopStart = REC_LOOP[0]; rec.loopEnd = REC_LOOP[1];
      // overrun tone: the clip is on-throttle, so close a low-pass on it when lifting
      const recLP = ctx.createBiquadFilter(); recLP.type = 'lowpass'; recLP.frequency.value = 9000; recLP.Q.value = 0.6;
      // shaping for other engines: low cut and a rev-tracking peak (the V12 wail), plus a second,
      // time-offset copy of the clip (optionally re-pitched) that smooths the V8's uneven beat
      const recHP = ctx.createBiquadFilter(); recHP.type = 'highpass'; recHP.frequency.value = 20; recHP.Q.value = 0.7;
      const recPk = ctx.createBiquadFilter(); recPk.type = 'peaking'; recPk.frequency.value = 2400; recPk.Q.value = 1.1; recPk.gain.value = 0;
      const r1G = ctx.createGain(), r2G = ctx.createGain(); r2G.gain.value = 0;
      recG = ctx.createGain(); recG.gain.value = 0;
      rec.connect(r1G).connect(recLP); recLP.connect(recHP).connect(recPk).connect(recG).connect(lp);
      const rec2 = ctx.createBufferSource(); rec2.buffer = this.recBuf; rec2.loop = true; rec2.loopStart = REC_LOOP[0]; rec2.loopEnd = REC_LOOP[1];
      rec2.connect(r2G).connect(recLP);
      Object.assign(rec, { lpf: recLP, hp: recHP, pk: recPk, g1: r1G, g2: r2G, b: rec2 });
      const off = Math.random() * (REC_LOOP[1] - REC_LOOP[0]);
      rec.start(0, REC_LOOP[0] + off); rec2.start(0, REC_LOOP[0] + (off + 2.37) % (REC_LOOP[1] - REC_LOOP[0]));
    }
    lp.connect(pan).connect(g).connect(isPlayer ? this.mix.engine : this.mix.rivals);
    const v = { car, node, P, lp, pan, g, isPlayer, synth, synG, rec, recG, doppler: 1, lastD: null };
    this.voices.set(car, v);
  }

  update(dt, cam, camVel, player, view, world, crowdZones, pa) {
    if (!this.ready) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const fwd = cam.getWorldDirection(this._f || (this._f = new cam.position.constructor()));
    const rx = -fwd.z, rz = fwd.x; // listener right (xz)
    let rivSum = 0, rivPan = 0, rivBest = 0, rivPitch = 700;
    // with a big field only the nearest rivals' engines are synthesised; the rest are parked (silent, no CPU)
    const MAX_RIVALS = this.worklet ? 8 : 6, near = this._near || (this._near = new Set()); near.clear();
    if (this.voices.size > MAX_RIVALS + 1) {
      const r = [...this.voices.values()].filter(v => !v.isPlayer).map(v => [v, (v.car.pos.x - cam.position.x) ** 2 + (v.car.pos.z - cam.position.z) ** 2]);
      r.sort((a, b) => a[1] - b[1]); for (let i = 0; i < MAX_RIVALS && i < r.length; i++) near.add(r[i][0]);
    }
    for (const v of this.voices.values()) {
      const parked = !v.isPlayer && near.size > 0 && !near.has(v);
      const c = v.car;
      if (parked) {   // out of earshot: fade out once, unplug, and leave alone until it comes near again
        if (!v.parked) { v.parked = now; v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, 0.04); }
        else if (v.parked > 0 && now - v.parked > 0.3) { v.parked = -1; v.g.disconnect(); v.P('gain').cancelScheduledValues(now); v.P('gain').setValueAtTime(0, now); }
        continue;
      }
      if (v.parked) { if (v.parked < 0) v.g.connect(this.mix.rivals); v.parked = 0; }
      const inCockpit = v.isPlayer && view === 'cockpit';
      let dist = 0, pan = 0, dop = 1, lpf = 15000, gain = 1;
      if (!inCockpit) {
        const dx = c.pos.x - cam.position.x, dy = c.pos.y - cam.position.y, dz = c.pos.z - cam.position.z;
        dist = Math.max(1.5, Math.hypot(dx, dy, dz));
        const ux = dx / dist, uz = dz / dist;
        const vr = (c.vel.x - camVel.x) * ux + (c.vel.z - camVel.z) * uz; // + = receding
        dop = C_SOUND / (C_SOUND + Math.max(-150, Math.min(150, vr)));
        pan = Math.max(-1, Math.min(1, (ux * rx + uz * rz) * Math.min(1, dist / 6)));
        gain = Math.pow(Math.min(1, 7 / dist), 1.05);
        lpf = Math.max(700, 16000 * Math.exp(-dist / 380));
        // rear of car is louder (exhaust): directivity
        const fx = 1 - 2 * (c.q.y * c.q.y + c.q.z * c.q.z), fz = 2 * (c.q.x * c.q.z - c.q.w * c.q.y);
        const behind = -(fx * -ux + fz * -uz); gain *= 0.8 + 0.35 * Math.max(0, behind);
      }
      v.doppler += (dop - v.doppler) * Math.min(1, dt * 8);
      if (!Number.isFinite(v.doppler)) v.doppler = 1;   // never let a bad frame poison the smoothing (setTargetAtTime throws on NaN)
      const P = v.P; let rpm = c.rpm * v.doppler, load = c.engine.running ? Math.max(0, Math.min(1, c.engine.load)) : 0;
      if (v.isPlayer && this.demo) {
        const d = this.demo; d.t = (d.t + dt) % 7.5; const idle = c.def.engine.idle || 3000;
        const top = (c.def.engine.redline || 9500) + 1000;
        if (d.t < 4.2) { rpm = idle + (top - idle) * Math.pow(d.t / 4.2, 1.25); load = 1; }
        else { rpm = top - (top - idle) * Math.min(1, (d.t - 4.2) / 2.6); load = 0; }
      }
      const sh = 0.03;
      P('rpm').setTargetAtTime(rpm, now, sh);
      P('load').setTargetAtTime(load, now, 0.02);
      P('interior').setTargetAtTime(inCockpit ? 1 : 0, now, 0.05);
      P('misfire').setTargetAtTime(c.engine.misfire, now, 0.05);
      P('running').setTargetAtTime(c.engine.running || (v.isPlayer && this.demo) ? 1 : 0, now, 0.01);
      P('starter').setTargetAtTime(c.ctrl.starter && !c.engine.running ? 1 : 0, now, 0.01);
      const gbIn = Math.abs((c.wheels[2].omega + c.wheels[3].omega) / 2 * c.gearRatio(c.gear || 1)) / (2 * Math.PI) * 23 * v.doppler;
      P('whine').setTargetAtTime(c.gear > 1 ? gbIn : 0, now, 0.03);
      // a rival's recording drowns its synthesised layer once the revs are up: don't compute what can't be heard
      const quiet = !v.isPlayer && v.quiet; if (quiet !== v.wasQuiet) { P('gain').cancelScheduledValues(now); if (quiet) P('gain').setValueAtTime(0, now + 0.25); v.wasQuiet = quiet; }
      if (!quiet) P('gain').setTargetAtTime(1, now, 0.1);
      if (v.rec) {
        // real-recording layer: pitch follows rpm; fades in over 1,500 rpm above sampleLo; quieter on overrun
        const T = this.tuneFor(c.def), on = c.engine.running || (v.isPlayer && this.demo);
        const ramp = Math.max(0, Math.min(1, (rpm / Math.max(0.5, v.doppler) - T.sampleLo) / 900)), m = (T.sample ?? 0) * ramp * ramp * (3 - 2 * ramp);
        // the recording carries the sound on and off throttle; the synth only fills idle and the starter
        const recAmt = on ? m * (0.55 + 0.45 * load) : 0;
        v.recG.gain.setTargetAtTime(recAmt * 0.95 * (T.sampleLevel ?? 1) * (inCockpit ? 0.85 : 1), now, 0.05);
        v.quiet = on && m > (v.quiet ? 0.93 : 0.98);
        v.synG.gain.setTargetAtTime(v.quiet && !v.isPlayer ? 0 : 1 - m * (0.88 + 0.12 * load), now, 0.05);
        v.rec.lpf.frequency.setTargetAtTime(1400 + 9000 * load * load, now, 0.06);
        const rate = Math.max(0.25, rpm / (T.sampleRpm || 6250)), sm = T.sampleSmooth ?? 0;
        v.rec.playbackRate.setTargetAtTime(rate, now, sh);
        v.rec.b.playbackRate.setTargetAtTime(Math.min(8, rate * (T.sampleHarm ?? 1)), now, sh);
        v.rec.g1.gain.setTargetAtTime(1 / (1 + 0.6 * sm), now, 0.05);
        v.rec.g2.gain.setTargetAtTime(sm / (1 + 0.6 * sm), now, 0.05);
        v.rec.hp.frequency.setTargetAtTime(T.sampleLowCut ?? 20, now, 0.05);
        v.rec.pk.gain.setTargetAtTime((T.sampleWail ?? 0) * (0.4 + 0.6 * load), now, 0.05);
        v.rec.pk.frequency.setTargetAtTime(Math.min(12000, (T.sampleWailHz ?? 2400) * Math.max(0.3, rpm / 10000)), now, 0.05);
      }
      v.g.gain.setTargetAtTime(this.muted || parked ? 0 : gain * (v.isPlayer ? 1 : 0.95), now, 0.04);
      v.lp.frequency.setTargetAtTime(inCockpit ? 6500 : lpf, now, 0.05);
      v.pan.pan.setTargetAtTime(pan, now, 0.04);
      if (!v.isPlayer) {
        let sl = 0; for (const w of c.wheels) if ((w.surf ?? 0) === 0 || w.surf === 2) sl += slideOf(w, c.speed);
        const lvl = Math.min(1.5, sl) * gain;
        rivSum += lvl; if (lvl > rivBest) { rivBest = lvl; rivPan = pan; rivPitch = 640 + Math.min(600, c.speed * 9); }
      }
    }
    const Tr = (p, val, tc) => p.setTargetAtTime(this.muted ? 0 : val, now, tc);
    Tr(this.rivTyre.g.gain, Math.min(0.8, rivSum * 0.55), 0.06);
    this.rivTyre.pan.pan.setTargetAtTime(rivPan, now, 0.05);
    this.rivTyre.f.frequency.setTargetAtTime(rivPitch, now, 0.1);
    this.rivTyre.depth.gain.setTargetAtTime(Math.min(0.8, rivSum * 0.55) * 0.45, now, 0.06);
    this.updatePlayerFx(dt, player, view, now);
    this.updateAmbience(dt, cam, world, crowdZones, pa, now);
  }

  // ---------------------------------------------------------------- tyres / wind / road
  buildPlayerFx() {
    const ctx = this.ctx;
    const mk = (type, f, q, ch) => { const s = this.noiseSrc(), f1 = ctx.createBiquadFilter(); f1.type = type; f1.frequency.value = f; f1.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(f1).connect(g).connect(this.mix[ch]); return { f: f1, g }; };
    // cross-ply slide howl: two resonances on noise, with 25-40 Hz stick-slip chatter
    const howl = (f, q) => {
      const s = this.noiseSrc(), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = f; bp2.Q.value = q * 0.6;
      const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 27 + Math.random() * 9; const depth = ctx.createGain(); depth.gain.value = 0;
      lfo.connect(depth).connect(g.gain); lfo.start();
      return { s, f: bp, f2: bp2, g, depth, lfo };
    };
    this.squeal = howl(760, 8); this.squeal.s.connect(this.squeal.f).connect(this.squeal.f2).connect(this.squeal.g).connect(this.mix.squeal);
    this.squeal2 = howl(1250, 11); this.squeal2.s.connect(this.squeal2.f).connect(this.squeal2.g).connect(this.mix.squeal);
    // lock-up / wheelspin scrub: a lower, rougher groan that rises with road speed
    this.skid = howl(420, 3.5); this.skid.s.connect(this.skid.f).connect(this.skid.f2).connect(this.skid.g).connect(this.mix.skid);
    this.skid.lfo.frequency.value = 19;
    // rivals' tyres, placed in the stereo field
    this.rivTyre = howl(760, 7); this.rivTyre.pan = ctx.createStereoPanner();
    this.rivTyre.s.connect(this.rivTyre.f).connect(this.rivTyre.f2).connect(this.rivTyre.g).connect(this.rivTyre.pan).connect(this.mix.rivTyre);
    this.wind = mk('lowpass', 300, 0.7, 'wind');
    this.road = mk('lowpass', 110, 1.2, 'road');
    this.grass = mk('bandpass', 260, 0.8, 'grass');
    this.scrape = mk('highpass', 2500, 0.7, 'scrape');
  }
  updatePlayerFx(dt, c, view, now) {
    if (!c) return;
    const v = c.speed, cock = view === 'cockpit', ext = cock ? 1 : 0.55;
    let lat = 0, lock = 0, grassAmt = 0, slideV = 0;
    for (const w of c.wheels) {
      if (w.Fz <= 0) continue;
      const ld = Math.min(1.5, w.Fz / 2000), hard = (w.surf ?? 0) === 0 || w.surf === 2;   // tarmac or the concrete pit lane: grass and banks don't squeal
      const k = Math.abs(w.st.kappa);
      // cornering: tyre approaching and passing its peak starts to sing, then howls as it slides
      const l = Math.max(0, w.rho - 0.85) * (k < 0.2 ? 1 : 0.4) * ld * (hard ? 1 : 0);
      lat += l; slideV = Math.max(slideV, Math.abs(w.st.tanA || 0) * v);
      if (k > 0.2) lock += Math.min(1.5, (k - 0.2) / 0.3) * ld * (hard ? 1 : 0);
      if (w.surf === 1 || w.surf === 3) grassAmt += ld;
    }
    const sv = Math.min(1, v / 15);
    const T = (p, val, tc = 0.05) => p.setTargetAtTime(this.muted ? 0 : val, now, tc);
    const hl = Math.min(1.9, lat * 1.5) * sv * ext, hl2 = Math.min(0.85, lat * 0.6) * sv * ext;   // ~6 dB up on the first pass
    T(this.squeal.g.gain, hl); T(this.squeal.depth.gain, hl * 0.5);
    T(this.squeal2.g.gain, hl2); T(this.squeal2.depth.gain, hl2 * 0.6);
    const fh = 640 + Math.min(650, slideV * 32);
    this.squeal.f.frequency.setTargetAtTime(fh, now, 0.08); this.squeal.f2.frequency.setTargetAtTime(fh, now, 0.08);
    this.squeal2.f.frequency.setTargetAtTime(fh * 1.62, now, 0.08);
    const sk = Math.min(1.0, lock * 0.55) * Math.min(1, v / 6) * ext;
    T(this.skid.g.gain, sk); T(this.skid.depth.gain, sk * 0.55);
    const fs = 300 + Math.min(420, v * 7); this.skid.f.frequency.setTargetAtTime(fs, now, 0.1); this.skid.f2.frequency.setTargetAtTime(fs * 1.05, now, 0.1);
    T(this.wind.g.gain, Math.min(0.6, (v / 80) ** 2 * 0.5) * (cock ? 1 : 0.35));
    this.wind.f.frequency.setTargetAtTime(200 + v * 22, now, 0.2);
    T(this.road.g.gain, Math.min(0.5, v / 70 * 0.45) * (cock ? 1 : 0.3));
    T(this.grass.g.gain, Math.min(0.6, grassAmt * 0.2 * sv));
    T(this.scrape.g.gain, Math.min(0.4, (c.scrape || 0) * 0.5), 0.02);
    // shift clunks, contact thumps
    if (c.shiftEvent !== this.lastShift) { if (this.lastShift !== undefined) this.thump(cock ? 0.35 : 0.12, 140, 'shift'); this.lastShift = c.shiftEvent; }
    if (c.collisionImpulse - (this.lastImp || 0) > 300) this.thump(0.8, 80, 'impact');
    this.lastImp = c.collisionImpulse;
    // barriers: one dull bump as contact begins (straw is soft and deep, fence posts & brick a little sharper)
    if (c.bumpEvt !== this.lastBump) {
      if (this.lastBump !== undefined) {
        const k = Math.min(1, 0.12 + c.bumpV / 14), bale = c.bumpKind === 'bale';
        this.thump(k * (bale ? 0.75 : 0.9) * (cock ? 1 : 0.7), bale ? 48 : c.bumpKind === 'fence' ? 75 : 62, 'impact');
      }
      this.lastBump = c.bumpEvt;
    }
  }
  // an engine failing: a heavy bang with a metallic clatter and rumble (k 0..1), quieter with distance d (m)
  engineBang(k, d) {
    if (this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, vol = Math.min(1.4, 1.4 * k / (1 + d / 35)), out = this.mix.impact;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2600, t); lp.frequency.exponentialRampToValueAtTime(300, t + 0.7);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    s.connect(lp).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + 1);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.6);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(og).connect(out); o.start(t); o.stop(t + 0.75);
    for (let i = 0; i < 6; i++) this.thumpAt(t + 0.04 + i * (0.05 + Math.random() * 0.06), vol * 0.35 * (1 - i / 7), 300 + Math.random() * 500);   // clatter
  }
  thumpAt(t0, vol, f) {
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 4; bp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.06);
    s.connect(bp).connect(g).connect(this.mix.impact); s.start(t0, Math.random()); s.stop(t0 + 0.08);
  }
  thump(vol, f, ch = 'impact') {
    if (this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = f * 4; const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.1); const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.8, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    const out = this.mix[ch]; s.connect(bp).connect(g).connect(out); o.connect(og).connect(out);
    s.start(t, Math.random()); s.stop(t + 0.15); o.start(t); o.stop(t + 0.15);
  }

  // ---------------------------------------------------------------- crowd, tannoy
  buildAmbience() {
    const ctx = this.ctx;
    this.murmur = []; const bands = [[320, 1.2], [700, 1.5], [1300, 1.8], [2400, 2.2]];
    this.crowdG = ctx.createGain(); this.crowdG.gain.value = 0; this.crowdG.connect(this.mix.crowd); this.crowdG.connect(this.verb);
    for (const [f, q] of bands) {
      const s = this.noiseSrc(), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0.25;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.15 + Math.random() * 0.4; const lg = ctx.createGain(); lg.gain.value = 0.12; lfo.connect(lg).connect(g.gain); lfo.start();
      s.connect(bp).connect(g).connect(this.crowdG);
    }
    this.cheerG = ctx.createGain(); this.cheerG.gain.value = 0; this.cheerG.connect(this.mix.cheer); this.cheerG.connect(this.verb);
    for (const f of [900, 1600, 2600]) { const s = this.noiseSrc(), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 2.5; s.connect(bp).connect(this.cheerG); }
    // tannoy chain: band-limited horn, overdriven, with delayed repeats from distant speakers
    this.paIn = ctx.createGain(); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const ws = ctx.createWaveShaper(); const cur = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; cur[i] = Math.tanh(x * 3); } ws.curve = cur;
    this.paOut = ctx.createGain(); this.paOut.gain.value = 0;
    const d1 = ctx.createDelay(1), d2 = ctx.createDelay(1), dg = ctx.createGain(); d1.delayTime.value = 0.17; d2.delayTime.value = 0.43; dg.gain.value = 0.35;
    this.paIn.connect(hp).connect(lp).connect(ws).connect(this.paOut);
    ws.connect(d1).connect(dg).connect(this.paOut); ws.connect(d2).connect(dg);
    this.paOut.connect(this.ambBus); this.paOut.connect(this.verb);
    this.paNext = ctx.currentTime + 4;
  }
  say(duration) {
    // formant-synthesised announcer: unintelligible but unmistakably a 1960s circuit commentator
    const ctx = this.ctx; let t = ctx.currentTime + 0.05; const end = t + duration;
    const src = ctx.createOscillator(); src.type = 'sawtooth'; const vg = ctx.createGain(); vg.gain.value = 0;
    const F = [ctx.createBiquadFilter(), ctx.createBiquadFilter(), ctx.createBiquadFilter()]; F.forEach(f => { f.type = 'bandpass'; f.Q.value = 9; });
    const mix = ctx.createGain(); mix.gain.value = 1.6;
    src.connect(vg); F.forEach(f => { vg.connect(f); f.connect(mix); }); mix.connect(this.paIn);
    const ns = this.noiseSrc(), nf = ctx.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 2500; const ng = ctx.createGain(); ng.gain.value = 0; ns.connect(nf).connect(ng).connect(this.paIn);
    const V = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [440, 1020, 2240], [300, 870, 2240], [660, 1720, 2410]];
    let pitch = 135; src.frequency.setValueAtTime(pitch, t);
    while (t < end) {
      const syl = 0.09 + Math.random() * 0.13, v = V[Math.floor(Math.random() * V.length)];
      F.forEach((f, i) => f.frequency.setTargetAtTime(v[i], t, 0.015));
      if (Math.random() < 0.45) { ng.gain.setValueAtTime(0.35, t); ng.gain.setTargetAtTime(0, t + 0.03, 0.01); }
      vg.gain.setTargetAtTime(0.5, t + 0.02, 0.01); vg.gain.setTargetAtTime(0.04, t + syl * 0.8, 0.015);
      pitch = Math.max(95, pitch + (Math.random() - 0.55) * 14); src.frequency.setTargetAtTime(pitch * (Math.random() < 0.1 ? 1.25 : 1), t, 0.03);
      t += syl; if (Math.random() < 0.1) t += 0.25 + Math.random() * 0.3;
    }
    vg.gain.setTargetAtTime(0, end, 0.02); src.start(); src.stop(end + 0.3); ns.stop(end + 0.3);
  }
  updateAmbience(dt, cam, world, zones, pa, now) {
    if (!zones) return;
    let level = 0, excite = 0;
    for (const z of zones) {
      const d = Math.hypot(z.x - cam.position.x, z.z - cam.position.z);
      const w = z.n / (1 + (d / 60) ** 2);
      level += w;
      let near = 1e9; for (const c of world.cars) near = Math.min(near, Math.hypot(c.pos.x - z.x, c.pos.z - z.z));
      excite += w * Math.max(0, 1 - near / 160);
    }
    const ml = Math.min(0.5, 0.04 + level / 9000), ex = Math.min(0.55, excite / 6000);
    this.crowdG.gain.setTargetAtTime(this.muted ? 0 : ml, now, 0.4);
    this.cheerG.gain.setTargetAtTime(this.muted ? 0 : ex * 0.6, now, 0.25);
    // PA: level from nearest loudspeaker
    let pd = 1e9; for (const p of pa || []) pd = Math.min(pd, cam.position.distanceTo(p));
    this.paOut.gain.setTargetAtTime(0, now, 0.3); // commentator removed (pd kept for future PA effects)
  }
  announce() { /* commentator removed */ }
  setMuted(m) { this.muted = m; }
  suspend() { this.wantRun = false; this.ctx && this.ctx.suspend(); } resume() { this.wantRun = true; this.ctx && this.ctx.resume(); }
}
