// How good the other drivers are. Three fixed levels, and "adaptive", which times you round the lap and sets the field
// around your pace. Either way a bot has exactly the car it always had: only its commitment changes (the share of the
// tyres' grip it plans to use), never its power, grip or weight. No catching up by magic.
export const BOT_LEVELS = [
  { id: 'easy', name: 'Easy', who: 'Weekend racers', text: 'Early on the brakes and gentle through the corners. For learning a car or a circuit.', grip: 0.8, skill: [0.93, 1], aggression: -0.15 },
  { id: 'medium', name: 'Medium', who: 'A 1967 grid', text: 'Laps close to the real race, from back markers to front runners.', grip: 1, aggression: 0 },
  { id: 'hard', name: 'Hard', who: 'Champions, all of them', text: 'Pole-position pace all race, and quick to take a gap.', grip: 1.08, skill: [0.95, 1], aggression: 0.2 },
  { id: 'adaptive', name: 'Adaptive', who: 'Matched to you', text: 'Times you through every part of the lap and sets the field around your pace: some a little quicker, some a little slower.', grip: 1, aggression: 0 },
];
export const levelOf = (id) => BOT_LEVELS.find((l) => l.id === id) || BOT_LEVELS[1];

/** settings for the i-th bot at a level, on top of the event's own */
export function botSettings(event, level, i) {
  const l = levelOf(level), a = event.ai || {}, [s0, s1] = l.skill || event.skill || [0.95, 0.995], h = ((i * 7919) % 10) / 10;
  return { skill: s0 + (s1 - s0) * h, trim: event.aiTrim, lineBias: ((i * 37) % 9 - 4) * 0.07, ...a, gripUse: Math.min(event.gripMax || 0.97, (a.gripUse || 0.87) * l.grip), aggression: Math.max(0.25, Math.min(1, 0.4 + ((i * 13) % 5) * 0.1 + l.aggression)) };
}

const PARTS = 24, LO = 0.4, HI = 0.96, STEPS = 15;   // parts of the lap timed; commitment range; points in the lookup
const EVERY = 4;                                      // seconds between changes to any one bot

// The field adapts through one number: your pace as a ratio to a yardstick (the bots' own plan, driving your kind of
// car). 1.10 means you take 10% longer. Each part of the lap you complete nudges it; parts spent stuck behind someone,
// off the road or being recovered don't count against you. Every bot is timed the same way, so what a plan promises
// and what a bot delivers are matched up as the race goes on.
export class AdaptiveField {
  /** start: seconds of a typical lap of yours if known; saved: { ratio, n } from earlier sessions */
  constructor(world, player, { start = null, saved = null, gripMax = HI } = {}) {
    this.max = Math.min(HI, gripMax); this.world = world; this.player = player; this.bots = []; this.t = 0;
    const T = world.track, tables = new Map();
    for (const d of world.drivers) {
      const id = d.car.def.id; let tab = tables.get(id);
      if (!tab) {   // lap time against commitment, once per kind of car
        const sk = d.p.skill; d.p.skill = 1; tab = [];
        for (let k = 0; k < STEPS; k++) { const g = LO + (HI - LO) * k / (STEPS - 1), p = d.planTimes(d.profile(g), PARTS); tab.push({ g, lap: p.reduce((a, b) => a + b, 0), parts: p }); }
        d.p.skill = sk; tables.set(id, tab);
      }
      const h = this.bots.length;
      this.bots.push({ d, tab, off: 0, k: 1.01, part: null, next: 1 + h * 0.37 % EVERY, base: d.p.gripUse });
    }
    if (!this.bots.length) return;
    // where each driver sits relative to you: from 1.8% quicker to 3% slower a lap
    const n = this.bots.length, rank = this.bots.map((b, i) => i).sort((a, b) => this.bots[b].d.p.skill - this.bots[a].d.p.skill);
    rank.forEach((i, r) => { this.bots[i].off = n < 2 ? 0 : -0.018 + 0.048 * r / (n - 1); });
    const tab = tables.get(player.def.id) || this.bots[0].tab; this.ref = tab[Math.round((STEPS - 1) * 0.85)];
    this.n = saved ? Math.min(saved.n || 0, 40) : 0;
    this.ratio = saved ? saved.ratio : start ? start * 1.015 / this.ref.lap : 1.09;
    this.L = T.length; this.part = null;
    for (const b of this.bots) this.set(b);
  }
  get lap() { return this.ratio * this.ref.lap; }   // your lap as the field sees it, seconds

  // commitment that should bring a bot round in a given time
  grip(b, lap) {
    const want = lap / b.k, t = b.tab; if (want >= t[0].lap) return LO; if (want <= t[STEPS - 1].lap) return HI;
    let i = 1; while (t[i].lap > want) i++;
    const u = (t[i - 1].lap - want) / (t[i - 1].lap - t[i].lap); return t[i - 1].g + (t[i].g - t[i - 1].g) * u;
  }
  set(b) {
    const d = b.d; if (d.p.gripUse !== b.base) return;    // moved by hand in the diagnostics panel: leave it alone
    const g = Math.min(this.max, this.grip(b, this.lap * (1 + b.off)) / d.p.skill); if (Math.abs(g - b.base) < 0.004) return;
    b.g = g; b.base = d.p.gripUse = d.base.gripUse = g; d.buildProfile();
  }
  // times a car over the parts of the lap; calls done(part, seconds, clean) as it finishes each
  time(o, car, now, dirty, done) {
    const p = Math.min(PARTS - 1, Math.floor(this.world.track.wrapS(car.s) / this.L * PARTS));
    if (o.part == null) { o.part = p; o.t0 = null; o.dirty = true; return; }
    if (dirty) o.dirty = true;
    if (p === o.part) return;
    if (p === (o.part + 1) % PARTS) { if (o.t0 != null) done(o.part, now - o.t0, !o.dirty); o.part = p; o.t0 = now; o.dirty = dirty; }
    else { o.part = p; o.t0 = null; o.dirty = true; }     // recovered or going backwards
  }
  /** call every frame */
  update(dt) {
    const w = this.world, me = this.player, now = w.time; if (!this.bots.length || w.raceState !== 'running') return;
    this.t += dt; if (this.t < 0.05) return; const step = this.t; this.t = 0;
    if (w.mode === 'race' && now - (w.raceStart || 0) < 12) return;               // the standing start says nothing about pace
    const L = this.L, gap = (a) => { let d = a.s - me.s; if (d < -L / 2) d += L; if (d > L / 2) d -= L; return d; };
    let held = false; for (const c of w.cars) if (c !== me) { const d = gap(c); if (d > 0 && d < 14 + me.speed * 0.35) held = true; }
    this.held = held; if (held) this.wasHeld = true;
    if (!me.timing.finished) this.time(this, me, now, Math.abs(me.t) > w.track.half + 3 || me.speed < 4, (p, t, clean) => {
      let r = t / this.ref.parts[p]; const slower = r > this.ratio;
      if (!(slower && (this.wasHeld || !clean))) {
        r = Math.min(r, this.ratio * 1.15);                                        // one mistake is not your pace
        this.n++; this.ratio += (r - this.ratio) * Math.max(0.05, 1.4 / (this.n + 5));
        this.ratio = Math.max(0.95, Math.min(1.9, this.ratio));
      }
      this.wasHeld = this.held;
    });
    for (const b of this.bots) {
      const c = b.d.car; if (c.mech.failed || c.timing.finished) continue;
      // is the bot delivering what its plan promises? (only when it has a clear road)
      this.time(b, c, now, b.d.followSpeed !== null || c.speed < 8, (p, t, clean) => { if (clean && b.g) { const u = (b.base * b.d.p.skill - LO) / (HI - LO) * (STEPS - 1), i = Math.max(0, Math.min(STEPS - 2, Math.floor(u))), f = Math.max(0, Math.min(1, u - i)); const plan = b.tab[i].parts[p] * (1 - f) + b.tab[i + 1].parts[p] * f; b.k += (Math.max(0.94, Math.min(1.1, t / plan)) - b.k) * 0.05; } });
      if ((b.next -= step) <= 0) { b.next = EVERY; this.set(b); }
    }
  }
  save() { return this.n >= 6 ? { ratio: +this.ratio.toFixed(4), n: Math.min(40, this.n) } : null; }
}
