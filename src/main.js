// Redline 67 — game shell: menus, world construction, sessions, game loop, HUD.
import * as THREE from 'three';
import { Track } from './sim/track.js';
import { World } from './sim/world.js';
import { BOT_LEVELS, levelOf, botSettings, AdaptiveField } from './sim/levels.js';
import { ERAS, RIVALS, CARS } from './data/eras.js';
import { setLite } from './render/look.js';
import { Tufts } from './render/tufts.js';
import { buildSky, loadSky, buildGround, buildHorizon } from './render/environment.js';
import { buildTrack } from './render/trackmesh.js';
import { buildStructures } from './render/structures.js';
import { buildProps } from './render/props.js';
import { Crowd } from './render/crowd.js';
import { buildCar, buildCockpit, syncCar, loadCarModel } from './render/carmodel.js';
import { SkidMarks } from './render/skidmarks.js';
import { TyreSmoke } from './render/smoke.js';
import { Debris } from './render/debris.js';
import { Starter } from './render/starter.js';
import { CameraRig, VIEWS } from './render/cameras.js';
import { AudioSystem } from './audio/audio.js';
import { Input } from './ui/input.js';
import { buildTuner } from './ui/tuner.js';
import { buildBotDiag } from './ui/botdiag.js';
import { buildLapTimes } from './ui/laptimes.js';
import { buildSetup, setupDef } from './ui/setup.js';
import { buildArdennes } from './render/ardennes.js';
import { gridPan } from './render/gridpan.js';
import { buildPadNav } from './ui/padnav.js';

const $ = (id) => document.getElementById(id);
const QUALITY = {
  low: { pr: 1, shadow: 1024, groundSeg: 170, crowd: 0.45, trees: 450, carLots: 60, mirrors: false, antialias: false },
  med: { pr: 1.25, shadow: 2048, groundSeg: 210, crowd: 0.7, trees: 900, carLots: 100, mirrors: true, antialias: true, tufts: 26 },
  high: { pr: 1.5, shadow: 3072, groundSeg: 260, crowd: 1, trees: 1500, carLots: 150, mirrors: true, antialias: true, tufts: 60 },
};
const PREFS = 'gridline.prefs.v1';
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch {} };

const fmt = (t) => { if (t == null || !isFinite(t)) return '–:––.–'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`; };
const fmtD = (d) => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(2);

// ------------------------------------------------------------------ menu
const input = new Input();
const audio = new AudioSystem();
const tuner = buildTuner(audio, () => (player ? player.rpm : 0));
const botDiag = buildBotDiag({ setWatch: (c) => { watch = c; if (rig) rig.chasePos = null; }, message: (t, d) => message(t, d) });
const setup = buildSetup(() => player, (id) => CARS[id]);
let era = ERAS[0], event = era.events[0];
const lapTimes = buildLapTimes({ track: event.track, cars: CARS });
let lapRecovered = false;   // R used on the current lap: the lap is saved but can't be a personal best
let intro = null;   // the camera's flight down the grid before a race (render/gridpan.js)
const prefs = Object.assign({ event: 'gb1967', level: 'medium', car: 'lotus49', mode: 'practice', ai: '7', laps: '3', quality: 'high', units: 'mph', fuel: 60, aClutch: true, aBlip: true, aSteer: true, steerCalm: '1', failRate: '0.1', aDamage: true, aTC: true, aGears: true, aRes: true, wheelRange: '1' }, loadPrefs());
// guess a sensible default for low-power or small screens the first time
if (loadPrefs().aSteer === false && loadPrefs().steerCalm == null) prefs.steerCalm = '0';   // the old on/off assist was switched off
if (!prefs.unitsV2) { prefs.units = 'mph'; prefs.unitsV2 = true; }   // a km/h saved by a stray U press: back to mph once
if (!prefs.calmV2) { if (prefs.steerCalm === '0.9') prefs.steerCalm = '1'; prefs.calmV2 = true; }   // the default moved from Strong to Very strong
if (!prefs.lapsV2) { if (prefs.laps === '5') prefs.laps = '3'; prefs.lapsV2 = true; }
if (prefs.laps === '80') prefs.laps = 'full';   // the default moved from 5 laps to 3
if (!loadPrefs().quality && (navigator.hardwareConcurrency || 8) <= 4) prefs.quality = 'med';

function buildMenu() {
  for (const k of ['car', 'mode', 'ai', 'laps', 'quality', 'units', 'fuel', 'wheelRange', 'steerCalm', 'failRate']) $(k).value = prefs[k];
  // car picker: cards act as a radio group; choosing one updates the specs, description and poster
  const CAR_TEXT = {
    lotus49: { no: '5', spec: 'Kentblock DFV 2,993 cc V8 · 408 bhp · 501 kg · ZF 5-speed', lede: 'A Kentblock V8 behind your shoulders and cross-ply tyres that warn you before they let go.' },
    bt24: { no: '2', spec: 'Ripley RB740 2,996 cc V8 · ~335 bhp · 517 kg · Hewland 5-speed', lede: 'A compact V8 that pulls from low down, in a small, light car on cross-ply tyres that warn you before they let go.' },
    ferrari312: { no: '8', spec: 'Tran 242 2,989 cc 60° V12 · ~390 bhp · 540 kg · Esferair 5-speed', lede: 'A 60° V12 screaming to 10,800 rpm behind you and cross-ply tyres that warn you before they let go.' },
  };
  const hero = $('hero'), heroSrc = { lotus49: hero.src, ferrari312: hero.dataset.ferrari312, bt24: hero.dataset.bt24 },
    heroFor = (id) => (event.id === 'be1967' && hero.getAttribute('data-be-' + id)) || heroSrc[id]   // each circuit has its own poster of each car
  , evs = era.events;
  const picks = [...document.querySelectorAll('.carpick')];
  const pickCar = (id, focus) => {
    if (!CARS[id]) id = 'lotus49';
    $('car').value = id; prefs.car = id;
    for (const b of picks) { const on = b.dataset.car === id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
    const t = CAR_TEXT[id];
    $('lede').textContent = event.lede + t.lede; $('posterNo').textContent = t.no;
    if (prefs.level && $('levels').children.length) showLevel();
    const h = heroFor(id); if (h && hero.src !== h) hero.src = h;
  };
  picks.forEach((b, i) => {
    b.addEventListener('click', () => { pickCar(b.dataset.car); savePrefs(prefs); });
    b.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      e.preventDefault(); pickCar(picks[(i + d + picks.length) % picks.length].dataset.car, true); savePrefs(prefs);
    });
  });
  // circuit picker: a map of each lap, drawn from the same data the game drives on
  const maps = evs.map((e) => new Track(e.track)), trackBtns = evs.map((e, i) => {
    const T = maps[i], b = document.createElement('button'), P = []; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let s = 0; s < T.length; s += T.length / 220) { const p = T.pointAt(s, 0, {}); P.push([p.x, p.z]); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const k = 92 / Math.max(x1 - x0, z1 - z0), d = P.map(([x, z]) => `${(50 + (x - (x0 + x1) / 2) * k).toFixed(1)} ${(50 + (z - (z0 + z1) / 2) * k).toFixed(1)}`).join('L');
    b.className = 'trackpick'; b.type = 'button'; b.dataset.event = e.id; b.setAttribute('role', 'radio');
    b.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M${d}Z"/></svg><span><b>${e.place}</b><span>${e.name}<br>${e.facts}</span></span>`;
    $('circuits').appendChild(b); return b;
  });
  const pickEvent = (id, focus) => {
    event = evs.find((e) => e.id === id) || evs[0]; prefs.event = event.id;
    for (const b of trackBtns) { const on = b.dataset.event === event.id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
    $('evTitle').textContent = `${event.name} · ${event.place} 1967`; $('posterEvent').textContent = event.name; $('posterWhere').textContent = `${event.place} · ${event.date} · ${event.laps} laps`;
    $('loadTitle').textContent = `Building ${event.place}…`; $('laps').querySelector('[value=full]').textContent = `${event.laps} (full distance)`;
    lapTimes.setTrack(event.track); pickCar(prefs.car);
  };
  trackBtns.forEach((b, i) => {
    b.addEventListener('click', () => { pickEvent(b.dataset.event); savePrefs(prefs); });
    b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); pickEvent(evs[(i + d + evs.length) % evs.length].id, true); savePrefs(prefs); });
  });
  pickEvent(prefs.event);
  for (const k of ['aClutch', 'aBlip', 'aDamage', 'aTC', 'aGears', 'aRes']) $(k).checked = prefs[k];
  const sync = () => { $('laps').disabled = $('mode').value !== 'race'; $('start').textContent = $('mode').value === 'race' ? 'Take the grid' : 'Start engine'; };
  $('mode').addEventListener('change', sync); sync();
  for (const b of document.querySelectorAll('[data-learn]')) b.addEventListener('click', () => {
    $('learnMsg').textContent = `Move or press the ${b.dataset.learn} control now…`;
    input.startLearn(b.dataset.learn, (ok, info) => { $('learnMsg').textContent = ok ? `Mapped ${b.dataset.learn}${info ? ' → ' + info : ''}.` : 'No controller movement detected — connect a wheel or pad and try again.'; });
    const tick = () => { if (input.learning) { input.poll(0.016, 0, {}); requestAnimationFrame(tick); } }; tick();
  });
  // tabs
  const tabs = [['tRace', 'tabRace'], ['tOptions', 'tabOptions']], openTab = (k, focus) => { tabs.forEach(([t, p], i) => { $(t).setAttribute('aria-selected', i === k); $(t).tabIndex = i === k ? 0 : -1; $(p).classList.toggle('hidden', i !== k); }); $('menu').scrollTop = 0; if (focus) $(tabs[k][0]).focus(); };
  tabs.forEach(([t], i) => { $(t).addEventListener('click', () => openTab(i)); $(t).addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); openTab(1 - i, true); } }); });
  $('toOptions').addEventListener('click', () => openTab(1, true));
  // bot drivers
  BOT_LEVELS.forEach((l, i) => {
    const b = document.createElement('button'); b.className = 'level'; b.type = 'button'; b.dataset.level = l.id; b.setAttribute('role', 'radio');
    b.innerHTML = `<b>${l.name}</b><em>${l.who}</em><span>${l.text}</span>`; $('levels').appendChild(b);
    b.addEventListener('click', () => applyLevel(l.id));
    b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); applyLevel(BOT_LEVELS[(i + d + BOT_LEVELS.length) % BOT_LEVELS.length].id); $('levels').querySelector('[aria-checked=true]').focus(); });
    $('pauseLevel').add(new Option(`${l.name} (${l.who.toLowerCase()})`, l.id));
  });
  $('pauseLevel').addEventListener('change', (e) => applyLevel(e.target.value));
  $('adaptReset').addEventListener('click', () => { if (prefs.adapt) delete prefs.adapt[adaptKey()]; savePrefs(prefs); showLevel(); });
  prefs.level = levelOf(prefs.level).id; showLevel();
  $('wheelRange').addEventListener('change', () => { input.map.steerRange = parseFloat($('wheelRange').value); input.save(); });
  $('padDefaults').addEventListener('click', () => { input.defaults(); $('wheelRange').value = '1'; $('learnMsg').textContent = 'Controls are back to the defaults.'; });
  $('start').addEventListener('click', startClicked);
  $('resume').addEventListener('click', () => setPaused(false));
  $('pauseTuner').addEventListener('click', () => { setPaused(false); tuner.open('engine'); });
  $('pauseMix').addEventListener('click', () => { setPaused(false); tuner.open('mix'); });
  $('pauseSetup').addEventListener('click', () => { setPaused(false); setup.open(); });
  $('pauseDiag').addEventListener('click', () => { setPaused(false); botDiag.on ? botDiag.close() : botDiag.toggle(); });
  $('pauseMute').addEventListener('click', () => { audio.setMuted(!audio.muted); pauseLabels(); });
  $('pauseUnits').addEventListener('click', () => { flipUnits(); pauseLabels(); });
  $('restart').addEventListener('click', () => { setPaused(false); startSession(); });
  $('lapsBtn').addEventListener('click', () => lapTimes.show(prefs.car));
  $('pauseLaps').addEventListener('click', () => lapTimes.show(player && player.def.id));
  $('quit').addEventListener('click', quitToMenu);
  $('resAgain').addEventListener('click', () => { $('results').classList.add('hidden'); startSession(); });
  $('resMenu').addEventListener('click', () => { $('results').classList.add('hidden'); quitToMenu(); });
}
// the chosen bot level, wherever it is shown
function showLevel() {
  const l = levelOf(prefs.level), a = (prefs.adapt || {})[event.id + '|' + prefs.car], t = a && a.lap ? `${Math.floor(a.lap / 60)}:${(a.lap % 60).toFixed(1).padStart(4, '0')}` : null;
  for (const b of $('levels').children) { const on = b.dataset.level === l.id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
  $('botNow').textContent = l.name; $('botNowT').textContent = l.id === 'adaptive' && t ? ` · set for your ${t} laps` : ` · ${l.who.toLowerCase()}`; $('pauseLevel').value = l.id;
  $('adaptBox').classList.toggle('hidden', l.id !== 'adaptive'); $('adaptReset').classList.toggle('hidden', !a);
  $('adaptTxt').textContent = t ? `In this car at ${event.place}, the field is set for laps of about ${t}.` : `No pace learned yet in this car at ${event.place}. The field starts from your best saved lap, or a cautious guess, and settles within a lap or two.`;
}
function readMenu() {
  for (const k of ['car', 'mode', 'ai', 'laps', 'quality', 'units', 'wheelRange', 'steerCalm', 'failRate']) prefs[k] = $(k).value; unitsNow = null;
  prefs.fuel = Math.max(10, Math.min(182, parseFloat($('fuel').value) || 60));
  for (const k of ['aClutch', 'aBlip', 'aDamage', 'aTC', 'aGears', 'aRes']) prefs[k] = $(k).checked;
  savePrefs(prefs);
}

// ------------------------------------------------------------------ renderer & scene
let renderer, scene, camera, rig, track, world, built = null, builtQuality = null;
let debrisMs = 0, unitsNow = null, starter = null, startedAt = null, flagUntil = 0;   // unitsNow: units switched with U (not saved)
let skids = null, tufts = null, smoke = null, oilSmoke = null, debris = null, player = null, playerVis = null, cockpit = null, visuals = [], mirrorRT = null, mirrorCam = null;
let paused = false, running = false, hudOn = true, lastT = 0, simTime = 0;
let msgUntil = 0, finishShown = false, parkedT = 0, frameMs = 16, propsFx = null, skyFx = null, structures = null, crowd = null;

const progress = async (p, txt) => { $('loadBar').style.width = (p * 100).toFixed(0) + '%'; if (txt) $('loadTxt').textContent = txt; await new Promise(r => setTimeout(r, 0)); };

async function buildWorld(Q) {
  if (built && builtQuality === prefs.quality && track && track.def === event.track) return;
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: Q.antialias, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 6000);
    addEventListener('resize', resize);
  }
  prMax = Math.min(devicePixelRatio || 1, Q.pr); prNow = prMax; renderer.setPixelRatio(prNow); resize();
  // a new circuit or quality: hand the old world's graphics memory back (anything still shared uploads again when next drawn)
  if (scene) scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }
  });
  scene = new THREE.Scene(); setLite(!Q.antialias);
  await progress(0.05, event.track.survey ? 'Surveying fourteen kilometres of road' : 'Surveying the airfield');
  if (!track || track.def !== event.track) track = new Track(event.track);
  await progress(0.12, 'Painting the sky'); await loadSky();
  skyFx = buildSky(scene, event.track);
  skyFx.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  if (event.track.scenery === 'ardennes') {
    await progress(0.25, 'Raising the hills, woods and villages of the Ardennes');
    crowd = new Crowd(); const w = buildArdennes(scene, track, crowd, Q); structures = w.structures; propsFx = w.props;
  } else {
  buildGround(scene, track, Q); buildHorizon(scene);
  await progress(0.3, 'Laying the tarmac, kerbs and hoardings');
  const tm = buildTrack(scene, track, Q);
  await progress(0.5, 'Raising grandstands, pits and the scoreboard');
  crowd = new Crowd();
  structures = buildStructures(scene, track, tm, crowd, Q);
  tm.finishBoards();
  await progress(0.68, 'Parking the spectators\' cars and planting trees');
  propsFx = buildProps(scene, track, structures, Q);
  }
  starter = new Starter(scene, track);
  await progress(0.82, `Seating ${event.crowd || 'the '}spectators`);
  crowd.build(scene);
  await progress(0.9, 'Warming the Kentblock');
  await loadCarModel(renderer);
  skids = new SkidMarks(scene); smoke = new TyreSmoke(scene); oilSmoke = new TyreSmoke(scene, { color: [0.045, 0.04, 0.036], alpha: 1.9, life: 1.7 }); debris = new Debris(scene);
  tufts = Q.tufts ? new Tufts(scene, track, { perM: Q.tufts }) : null;
  rig = new CameraRig(camera, track);
  if (Q.mirrors) {
    mirrorRT = new THREE.WebGLRenderTarget(256, 128);
    // drawn with exactly the screen's shaders (three.js would otherwise build and swap to a second set for every material)
    mirrorRT.isXRRenderTarget = true; mirrorRT.texture.colorSpace = THREE.SRGBColorSpace;
    mirrorRT.texture.repeat.set(-1, 1); mirrorRT.texture.offset.set(1, 0); // a mirror shows the world reversed
    mirrorCam = new THREE.PerspectiveCamera(30, 2, 0.5, 350);   // a 7 cm mirror shows nothing useful past ~350 m
  } else { mirrorRT = null; mirrorCam = null; }
  built = true; builtQuality = prefs.quality;
  // scenery never moves: its matrices are worked out once
  scene.updateMatrixWorld(true); scene.traverse((o) => { if (!o.isLight && !o.isCamera && !starter.root.getObjectById(o.id) && !(o.parent && o.parent.isLight) && o !== skyFx.sky && o.renderOrder !== -5 && o !== scene && o !== skyFx.sun.target) o.matrixAutoUpdate = false; });
  // compile shaders up front to avoid hitches on first view
  renderer.compile(scene, camera);
}
// the mirror's picture already has the screen's colours: show it as it is
function finishedPicture(m) {
  m.toneMapped = false; m.fog = false; m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 mp = texture2D(map, vMapUv); diffuseColor.rgb *= pow(mp.rgb, vec3(2.2)) * 0.92;'); };
  m.customProgramCacheKey = () => 'mirror'; m.needsUpdate = true;
}
function resize() { if (!renderer) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }

// ------------------------------------------------------------------ sessions
async function startClicked() {
  readMenu();
  // audio must start inside the click gesture
  if (!audio.ready) { try { await audio.start(); } catch (e) { console.warn('audio failed', e); } } else audio.resume();
  $('menu').classList.add('hidden'); $('loading').classList.remove('hidden');
  try { await buildWorld(QUALITY[prefs.quality]); }
  catch (e) { console.error(e); $('loadTxt').textContent = 'Something went wrong building the circuit: ' + e.message; return; }
  await progress(1, 'Ready');
  $('loading').classList.add('hidden');
  startSession();
}

function clearCars() {
  for (const v of visuals) scene.remove(v.root); // geometry is shared between cars and sessions
  visuals = [];
  if (audio.ready) { for (const v of audio.voices.values()) { try { v.node.disconnect(); v.g.disconnect(); if (v.rec) { v.rec.stop(); v.rec.disconnect(); } } catch {} } audio.voices.clear(); }
}

// adaptive bots: what the field has learned about your pace is kept for each car on each circuit
let adaptive = null;
const adaptKey = () => event.id + '|' + prefs.car;
function startAdaptive() {
  adaptive = null; if (prefs.level !== 'adaptive' || !world.drivers.length) return;
  const b = lapTimes.best(prefs.car);
  adaptive = new AdaptiveField(world, player, { saved: (prefs.adapt || {})[adaptKey()], start: b, gripMax: event.gripMax });
}
function saveAdaptive() { const a = adaptive && adaptive.save(); if (a) { prefs.adapt = { ...prefs.adapt, [adaptKey()]: { ...a, lap: +adaptive.lap.toFixed(1) } }; savePrefs(prefs); } }
// a level picked while paused takes effect at once, on the track
function applyLevel(id) {
  saveAdaptive(); prefs.level = levelOf(id).id; savePrefs(prefs); showLevel(); if (!world) return;
  world.drivers.forEach((d, i) => { const o = botSettings(event, prefs.level, i), v = { skill: o.skill, gripUse: o.gripUse, aggression: o.aggression }; Object.assign(d.base, v); d.setParams(v); });
  startAdaptive();
}

function startSession() {
  saveAdaptive(); setup.close(); watch = null; lapRecovered = false;
  // nothing carries over from the last session: driver aids, timers, held controls, the HUD's cached text
  tcK = 1; autoShiftT = 0; lastAutoDir = 0; flipT = 0; hudAcc = 0; msgUntil = 0;
  input.reset(); for (const k in hudCache) delete hudCache[k];
  clearCars(); if (skids) skids.clear(); if (smoke) smoke.clear(); if (oilSmoke) oilSmoke.clear(); if (debris) debris.clear(); startedAt = null; flagUntil = 0; if (starter) starter.set('idle'); if (propsFx && propsFx.bales) propsFx.bales.reset();
  const race = prefs.mode === 'race', nAI = parseInt(prefs.ai, 10);
  world = new World(track, { mode: prefs.mode, laps: prefs.laps === 'full' ? event.laps : parseInt(prefs.laps, 10) });
  world.failRate = parseFloat(prefs.failRate) || 0; fails.length = 0;
  const geared = (d) => (event.track.gearing && event.track.gearing[d.id] ? { ...d, gearbox: { ...d.gearbox, ...event.track.gearing[d.id] } } : d);
  const def = setupDef(geared(CARS[prefs.car] || event.car)), L = track.length, rivalDef = (r) => geared(CARS[r.car] || event.car);
  audio.setTuneCar(def);
  const assists = { autoClutch: prefs.aClutch, autoBlip: prefs.aBlip };
  const mkAI = (i) => botSettings(event, prefs.level, i);
  if (race) {
    // grid: rows of three, spaced out to keep the start clean. Player starts mid-grid.
    const total = nAI + 1, slots = [];
    for (let i = 0; i < total; i++) slots.push(track.gridSlot(i));
    const pslot = Math.min(slots.length - 1, Math.floor(total * 0.55));
    let ai = 0;
    for (let i = 0; i < total; i++) {
      if (i === pslot) { player = world.addCar(def, { name: 'You', fuel: prefs.fuel, assists, damage: prefs.aDamage }); player.place(slots[i].s, slots[i].t, 0); player.livery = def.livery; }
      else { const r = RIVALS[ai % RIVALS.length], rd = rivalDef(r); const c = world.addCar(rd, { name: r.name, fuel: 60, ai: mkAI(ai), damage: false }); c.place(slots[i].s, slots[i].t, 0); c.livery = Object.assign({}, rd.livery, r.livery); ai++; }
    }
    world.raceState = 'countdown'; world.raceClock = 9;
    for (const c of world.cars) { c.gear = 2; c.targetGear = 2; }
  } else {
    player = world.addCar(def, { name: 'You', fuel: prefs.fuel, assists, damage: prefs.aDamage });
    // leave the pits area at the end of the start straight
    player.place(L - 160, track.edge ? -2 : -3, 0); player.livery = def.livery; player.gear = 2; player.targetGear = 2;
    for (let i = 0; i < nAI; i++) {
      const r = RIVALS[i % RIVALS.length];
      const rd = rivalDef(r), c = world.addCar(rd, { name: r.name, fuel: 40, ai: mkAI(i), damage: false });
      c.place((L * (i + 1) / (nAI + 1) + 300) % L, 0, 45); c.livery = Object.assign({}, rd.livery, r.livery);
    }
  }
  player.assists.autoClutch = prefs.aClutch; player.assists.autoBlip = prefs.aBlip;
  startAdaptive();
  // visuals
  for (const c of world.cars) {
    const vis = buildCar(c, c.livery, { lod: c === player ? 0 : 1 });
    vis.car = c; scene.add(vis.root); visuals.push(vis);
    if (c === player) playerVis = vis;
    if (audio.ready) audio.addEngine(c, c === player);
  }
  cockpit = buildCockpit(player, playerVis);
  if (mirrorRT) for (const m of playerVis.mirrors) { m.material.map = mirrorRT.texture; m.material.color.set(0xffffff); finishedPicture(m.material); }
  rig.setView(VIEWS.includes(prefs.view) ? prefs.view : 'cockpit');   // the last camera you used
  $('standings').classList.toggle('hidden', world.cars.length < 2);
  $('hud').classList.toggle('hidden', !hudOn);
  finishShown = false; parkedT = 0; $('notes').textContent = ''; simTime = 0;
  intro = race ? gridPan(track, world.cars) : null;
  $('introCap').classList.toggle('hidden', !intro);
  if (intro) $('hud').classList.add('hidden'); else message(event.name + ' · Practice', 3);
  if (audio.ready) audio.announce();
  if (audio.ready && audio.ctx.state !== 'running') setTimeout(() => { if (running && !paused && audio.ctx.state !== 'running') message('For sound, click the page or press any key once', 12); }, 800);
  botDiag.attach(scene, world);
  running = true; paused = false;
  lastT = performance.now();
  if (!loopOn) { loopOn = true; requestAnimationFrame(loop); }
}

// the flight down the grid is over (or skipped): bring the HUD back and let the countdown run
function endIntro() {
  if (!intro) return;
  intro = null; rig.chasePos = null;
  $('introCap').classList.add('hidden'); $('hud').classList.toggle('hidden', !hudOn);
  message('Formation complete — engines running', 3);
}
addEventListener('keydown', (e) => { if (intro && !paused && !e.repeat && (e.code === 'Enter' || e.code === 'NumpadEnter')) { e.preventDefault(); endIntro(); } });
$('gl').addEventListener('pointerdown', () => { if (intro && !paused) endIntro(); });

function quitToMenu() {
  intro = null; $('introCap').classList.add('hidden');
  saveAdaptive(); adaptive = null; showLevel(); tuner.close(); setup.close(); botDiag.detach(); running = false; clearCars(); world = null; $('hud').classList.add('hidden'); $('pause').classList.add('hidden');
  $('menu').classList.remove('hidden'); if (audio.ready) audio.suspend();
}
const flipUnits = () => { unitsNow = (unitsNow || prefs.units) === 'mph' ? 'kmh' : 'mph'; };
function pauseLabels() {
  $('pauseMute').textContent = audio.muted ? 'Sound on' : 'Sound off'; $('pauseUnits').textContent = (unitsNow || prefs.units) === 'mph' ? 'Show km/h' : 'Show mph';
  $('pauseDiag').textContent = botDiag.on ? 'Close diagnostics' : 'Bot diagnostics'; $('pauseDiag').disabled = !world || !world.drivers.length;
}
function setPaused(p) {
  if (p) pauseLabels();
  paused = p; $('pause').classList.toggle('hidden', !p);
  if (audio.ready) p ? audio.suspend() : audio.resume();
  lastT = performance.now();
}
function message(txt, dur) { setText('msg', txt); msgUntil = simTime + dur; }
// race notes under the standings: each one blinks for ~5 s when it happens, then stays for the rest of the session
function note(txt, cls = '') { const d = document.createElement('div'); d.className = 'blink ' + cls; d.textContent = txt; $('notes').appendChild(d); }

// ------------------------------------------------------------------ controls
function handleEvents() {
  for (const e of input.take()) {
    if (e === 'pause') { if (running) setPaused(!paused); continue; }
    if (paused || !running) continue;
    // during the grid flight the camera button skips it, and nothing else moves the camera or the car
    if (intro && (e === 'camera' || e.startsWith('cam') || e === 'watch' || e === 'reset')) { if (e !== 'watch' && e !== 'reset') endIntro(); continue; }
    if (intro && (e === 'up' || e === 'down')) { if (e === 'up' && padNav.active) endIntro(); continue; }
    if (e === 'up') player.shiftUp();
    else if (e === 'down') player.shiftDown();
    else if (e === 'camera' || e.startsWith('cam')) {
      if (e === 'camera') rig.next(); else rig.setView(VIEWS[parseInt(e.slice(3), 10) - 1]);
      if (VIEWS.includes(rig.view) && prefs.view !== rig.view) { prefs.view = rig.view; savePrefs(prefs); }
    }
    else if (e === 'reset') recoverPlayer();
    else if (e === 'hud' || (e === 'padright' && !botDiag.on)) { hudOn = !hudOn; $('hud').classList.toggle('hidden', !hudOn || !!intro); }
    else if (e === 'tuner') tuner.toggle();
    else if (e === 'setup') setup.toggle();
    else if (e === 'botdiag') botDiag.toggle();
    else if (e === 'botprev' || e === 'botnext' || (botDiag.on && (e === 'padleft' || e === 'padright'))) botDiag.next(e === 'botnext' || e === 'padright' ? 1 : -1);
    else if (e === 'mute') { audio.setMuted(!audio.muted); message(audio.muted ? 'Sound off' : 'Sound on', 1.2); }
    else if (e === 'units') flipUnits();   // U: until the page is closed (the menu choice is the saved one)
    else if (e === 'watch') {
      // V: hand the camera to the next car in race order (back to yours after the last)
      const st = world.standings(), cur = watch || player, nxt = st[(st.indexOf(cur) + 1) % st.length];
      watch = nxt === player ? null : nxt; rig.chasePos = null;
      message(watch ? `Watching ${watch.name} · P${st.indexOf(watch) + 1}  (${padNav.active ? 'D-pad up' : 'V'} next)` : 'Back in your car', 2);
    }
    else if (e === 'mirrors' || e === 'padleft') { if (mirrorRT) { mirrorRT._off = !mirrorRT._off; } }
  }
}
function recoverPlayer() {
  // marshals push the car back to the edge of the road, pointing the right way, engine running
  const loc = track.locate(player.pos.x, player.pos.z, -1, {}); // global search, whatever state the car is in
  const s = loc.s, t = Math.max(-track.half + 2.5, Math.min(track.half - 2.5, loc.t));
  player.place(s, t, 0); player.engine.running = true; player.gear = 2; player.targetGear = 2;
  player.ctrl.throttle = 0; player.ctrl.brake = 0; tcK = 0.4; autoShiftT = 0; lastAutoDir = 0;
  message('Marshals recover the car', 2); lapRecovered = true;
}

// ------------------------------------------------------------------ HUD
const boardEl = $('board'), standEl = $('standRows');
let hudAcc = 0, tcK = 1, autoShiftT = 0, lastAutoDir = 0, flipT = 0;
// HUD writes only when the text changes: each DOM write costs a style and layout pass
const hudCache = {}, phone = matchMedia('(max-width:700px),(max-height:480px)');   // a phone's HUD shows less, smaller (index.html)
function setText(id, v) { v = String(v); if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHUD(dt) {
  hudAcc += dt;
  const c = player, T = c.timing;
  const kmh = (unitsNow || prefs.units) === 'kmh';
  const f = watch || c;   // speed, gear and revs follow the car being watched
  setText('spd', Math.round(f.speed * (kmh ? 3.6 : 2.23694)));
  setText('unitL', kmh ? 'KM/H' : 'MPH');
  setText('gear', f.shiftT > 0 ? '–' : f.gearLabel());
  const rpm = f.rpm, rw = Math.min(100, rpm / 105).toFixed(1) + '%';
  if (hudCache.rpmI !== rw) { hudCache.rpmI = rw; $('rpmI').style.width = rw; }
  setText('rpmT', (Math.round(rpm / 100) * 100) + ' rpm');
  if (simTime > msgUntil) {
    if (world.raceState === 'countdown') {
      const r = world.raceClock;
      setText('msg', r > 4 ? 'Hold it at 8,000 rpm…' : r > 1.2 ? 'Union flag raised' : 'Flag poised…');
    } else if (!c.engine.running) setText('msg', padNav.active ? 'Stalled — hold D-pad down for the starter' : 'Stalled — hold I for the starter');
    else setText('msg', '');
  }
  if (hudAcc < 0.1) return; hudAcc = 0;
  setText('help', padNav.active ? 'Y camera · right stick look · D-pad ▲\uFE0E watch other cars · ◀\uFE0E mirrors · ▶\uFE0E HUD · View recover · Menu pause, sound, car setup' : 'C camera · V watch other cars · B mirrors · R recover · N sound · G car setup · J bot diagnostics · Esc pause');
  const wh = c.wheels; const tyreEls = $('tyres').children;
  const order = [0, 1, 2, 3];
  for (let i = 0; i < 4; i++) {
    const tt = wh[order[i]].st.tTread, x = Math.max(0, Math.min(1, (tt - 30) / 90));
    tyreEls[i].style.background = `hsl(${(220 - 220 * x).toFixed(0)} 65% ${(38 + 12 * Math.sin(x * 3.14)).toFixed(0)}%)`;
    tyreEls[i].title = tt.toFixed(0) + '°C';
  }
  const now = world.time, race = world.mode === 'race';
  const cur = T.lapStart != null && world.raceState === 'running' ? now - T.lapStart : null;
  const lines = [];
  if (race) {
    const st = world.standings(), pos = st.indexOf(c) + 1;
    lines.push(`<div class="big">P${pos} <span style="font-size:20px;opacity:.7">/ ${st.length}</span></div>`);
    lines.push(`<div class="ln"><span>LAP</span><span>${Math.max(1, Math.min(T.lap, world.raceLaps))} / ${world.raceLaps}</span></div>`);
    const ahead = st[pos - 2];
    if (ahead) { const gap = (ahead.timing.totalDist - T.totalDist) / Math.max(20, c.speed); lines.push(`<div class="ln"><span>GAP</span><span>${gap.toFixed(1)}s</span></div>`); }
  } else lines.push(`<div class="big">${cur != null && T.lap > 0 ? fmt(cur) : 'OUT LAP'}</div>`);
  lines.push(`<div class="ln"><span>LAST</span><span>${fmt(T.last)}</span></div>`);
  lines.push(`<div class="ln"><span>BEST</span><span>${fmt(T.best)}</span></div>`);
  if (T.best && cur != null && T.lap > 0 && T.bestTrace) {
    const ref = T.bestTrace[Math.floor(c.s / 20)];
    if (ref != null) { const d = cur - ref; lines.push(`<div class="ln"><span>Δ BEST</span><span class="delta ${d < 0 ? 'neg' : 'pos'}">${fmtD(d)}</span></div>`); }
  }
  if (watch && !phone.matches) lines.push(`<div class="ln"><span>WATCHING</span><span style="color:var(--gold)">${watch.name}</span></div>`);
  if (!phone.matches) lines.push(`<div class="ln"><span>FUEL</span><span>${(c.fuelL / 4.546).toFixed(1)} gal</span></div>`);
  lines.push(`<div class="ln"><span>FPS</span><span style="color:${fps >= 55 ? '#8fd18b' : fps >= 30 ? '#e3b23c' : '#e2574c'}">${Math.round(fps)}${prNow < prMax && !phone.matches ? `<span style="opacity:.6;font-size:.8em"> · res ${Math.round(prNow / prMax * 100)}%</span>` : ''}</span></div>`);
  { const bd = c.mech.body ?? 1; if (bd < 0.98) lines.push(`<div class="ln"><span>BODY</span><span style="color:${bd > 0.7 ? '#e3b23c' : '#ff8a7a'}">${(bd * 100).toFixed(0)}%</span></div>`); }
  { let wr = 0; for (const w of c.wheels) wr += w.st.wear / 4; if (wr > 0.05) lines.push(`<div class="ln"><span>TREAD</span><span>${((1 - wr) * 100).toFixed(0)}%</span></div>`); }
  if (c.mech.engineHealth < 0.98) lines.push(`<div class="ln"><span>ENGINE</span><span style="color:#ff8a7a">${(c.mech.engineHealth * 100).toFixed(0)}%</span></div>`);
  const bh = lines.join(''); if (hudCache.board !== bh) { hudCache.board = bh; boardEl.innerHTML = bh; }
  if (world.cars.length > 1) {
    const st = world.standings();
    // every car; one that has just dropped out blinks for a few seconds, then shows OUT for the rest of the race
    const row = (x, i) => `<div class="${x === c ? 'me' : ''}${x.mech.failed ? ' out' : ''}${x.mech.failed && simTime - (x.outAt ?? -99) < 5 ? ' blink' : ''}"><span>${i + 1}. ${x.name}${x.timing.best && !race ? ' · ' + fmt(x.timing.best) : ''}</span>${x.mech.failed ? '<i class="oc">OUT</i>' : healthBar(x)}</div>`;
    // a phone has room for the cars either side of the one being followed
    const k = st.indexOf(watch || c), a = phone.matches ? Math.max(0, Math.min(k - 1, st.length - 3)) : 0, sh = st.map(row).slice(a, phone.matches ? a + 3 : undefined).join('');
    if (hudCache.stand !== sh) { hudCache.stand = sh; standEl.innerHTML = sh; }
  }
}

// State of health of a car, 0..1: the worst of its bodywork (crash damage), engine (over-revving; 35% power is the
// floor, shown as empty) and tyres (average tread wear). Drawn as a small bar, in 5% steps so the HUD isn't rebuilt
// every frame for nothing.
function carHealth(x) {
  const m = x.mech, eng = (m.engineHealth - 0.35) / 0.65;
  let wear = 0; for (const w of x.wheels) wear += w.st.wear / x.wheels.length;
  return Math.max(0, Math.min(m.body ?? 1, eng, 1 - wear));
}
function healthBar(x) {
  const h = Math.round(carHealth(x) * 20) * 5, col = h > 70 ? '#4fbf5a' : h > 40 ? '#e9b23a' : '#e04a3a';
  return `<i class="hb" title="Car health ${h}%"><b style="width:${h}%;background:${col}"></b></i>`;
}

// lap trace for the live delta: time at every 20 m
function traceLap() {
  const c = player, T = c.timing;
  if (T.lapStart == null) return;
  const i = Math.floor(c.s / 20);
  if (!T.curTrace || T.curLap !== T.lap) {
    if (T.curTrace && T.last != null && T.last === T.best && T.curLap === T.lap - 1) T.bestTrace = T.curTrace;
    T.curTrace = []; T.curLap = T.lap;
  }
  if (T.curTrace[i] == null) T.curTrace[i] = world.time - T.lapStart;
}

function showResults() {
  const st = world.standings();
  const winner = st[0];
  $('resTable').innerHTML = '<tr><td><b>Pos</b></td><td><b>Driver</b></td><td><b>Laps</b></td><td><b>Time / gap</b></td><td><b>Best</b></td></tr>' + st.map((c, i) => {
    const T = c.timing, total = T.laps.reduce((a, b) => a + b, 0);
    const wt = winner.timing.laps.reduce((a, b) => a + b, 0);
    const gap = c.mech.failed && !T.finished ? `Retired (engine ${c.mech.failed === 'seize' ? 'seized' : 'failure'})` : i === 0 ? fmt(total) : T.finished && T.laps.length === winner.timing.laps.length ? '+' + (total - wt).toFixed(1) + 's' : `${T.laps.length} laps`;
    return `<tr${c === player ? ' style="background:#e3b23c55"' : ''}><td>${i + 1}</td><td>${c.name}</td><td>${T.laps.length}</td><td>${gap}</td><td>${fmt(T.best)}</td></tr>`;
  }).join('');
  $('results').classList.remove('hidden');
}

// ------------------------------------------------------------------ the starter (flag start, chequered flag)
const starterEl = $('starterCam'), starterCap = $('starterCap'), _ss = new THREE.Vector2();
function starterPanel(dt) {
  if (!starter) return;
  const race = world.mode === 'race';
  let st = 'idle', cap = '';
  if (race && world.raceState === 'countdown') { st = world.raceClock > 4 ? 'idle' : 'raised'; cap = world.raceClock > 4 ? 'The starter takes his place' : 'Union flag raised'; }
  else if (race && startedAt != null && simTime - startedAt < 3) { st = 'drop'; cap = 'Flag drops — they\'re away!'; }
  else if (race && world.finishOrder.length && (simTime < flagUntil || world.finishOrder.length < world.cars.length)) { st = 'chequer'; cap = `Chequered flag — ${world.finishOrder[world.finishOrder.length - 1].name}`; }
  const show = hudOn && !tuner.visible && $('bdPanel').classList.contains('hidden') && !intro && !photo.freeze && race && (world.raceState === 'countdown' || st === 'drop' || (st === 'chequer' && simTime < flagUntil));
  starter.set(st); if (!photo.freeze) starter.update(dt, world.cars, camera.position, show);
  starterEl.classList.toggle('hidden', !show);
  if (!show) return;
  setText('starterCap', cap);
  // draw the close-up into the panel's rectangle (CSS pixels; three.js scales by the pixel ratio)
  renderer.getSize(_ss);
  const r = starterEl.getBoundingClientRect(), cv = renderer.domElement.getBoundingClientRect();
  const x = r.left - cv.left + 3, w = r.width - 6, h = r.height - 6, y = _ss.y - (r.top - cv.top + 3) - h;
  starter.cam.aspect = w / h; starter.cam.updateProjectionMatrix();
  const sm = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
  renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
  renderer.render(scene, starter.cam);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, _ss.x, _ss.y);
  renderer.shadowMap.autoUpdate = sm;
}

// ------------------------------------------------------------------ engine failures (bots)
const fails = [];   // { car, kind, t } for the smoke that follows a failure
function engineFailure(car, kind) {
  car.outAt = simTime;
  fails.push({ car, kind, t: 0 });
  const d = car.pos.distanceTo ? car.pos.distanceTo(camera.position) : Math.hypot(car.pos.x - camera.position.x, car.pos.y - camera.position.y, car.pos.z - camera.position.z);
  if (audio.ready) audio.engineBang(kind === 'blow' ? 1 : 0.45, d);
  if (debris && kind === 'blow') { const r = car.q.rotate({ x: -1.2, y: 0.3, z: 0 }, {}); debris.blowUp(car.pos.x + r.x, car.pos.y + r.y, car.pos.z + r.z, car.vel); }
  note(`${car.name} out — ${kind === 'blow' ? 'engine blown' : 'engine seized'} (lap ${Math.max(1, car.timing.lap)})`, 'x');
}
const NO_CARS = [];
function failureSmoke(dt) {
  for (let i = fails.length - 1; i >= 0; i--) {
    const f = fails[i], c = f.car; f.t += dt;
    const dur = f.kind === 'blow' ? 90 : 6, k = Math.max(0, 1 - f.t / dur);
    if (k <= 0) { fails.splice(i, 1); continue; }
    // oil smoke pouring from the back of the engine, thinning out as the car slows and the oil burns off
    f.acc = (f.acc || 0) + (f.kind === 'blow' ? 40 : 12) * k * dt;
    for (; f.acc >= 1; f.acc--) { const r = c.q.rotate({ x: -1.1 - Math.random() * 0.4, y: 0.35, z: (Math.random() - 0.5) * 0.5 }, {}); oilSmoke.emit(c.pos.x + r.x, c.pos.y + r.y - 0.12, c.pos.z + r.z, c.vel.x * 0.6, 0.6, c.vel.z * 0.6, Math.min(1, 0.4 + k)); }
  }
}

// ------------------------------------------------------------------ loop
let loopOn = false, fps = 0, fpsN = 0, fpsT0 = 0;
let watch = null;   // a rival the camera follows (V), or null for your own car
// adaptive resolution: step the pixel ratio down 1/8 at a time while the frame rate is under ~55, and try a step back
// up after a long steady spell at full rate (undone at once if it costs frames, then left alone for a while)
let prMax = 1, prNow = 1, resSlow = 0, resGood = 0, resHold = 0, resTried = false;
function adaptResolution(fpsNow) {
  if (!prefs.aRes) { if (prNow !== prMax) { prNow = prMax; renderer.setPixelRatio(prNow); resize(); } return; }
  const minPr = Math.min(prMax, 0.75);
  resHold = Math.max(0, resHold - 0.5);
  if (fpsNow < 55) { resSlow++; resGood = 0; } else if (fpsNow > 58.5) { resGood++; resSlow = 0; } else { resSlow = 0; resGood = 0; }
  let next = prNow;
  if (resSlow >= (resTried ? 1 : 3) && prNow > minPr) { next = Math.max(minPr, prNow - 0.125); if (resTried) resHold = 30; resTried = false; resSlow = 0; }
  else if (resGood >= 16 && prNow < prMax && resHold === 0) { next = Math.min(prMax, prNow + 0.125); resTried = true; resGood = 0; }
  else if (resGood >= 4) resTried = false;
  if (next !== prNow) { prNow = next; renderer.setPixelRatio(prNow); resize(); }
}
const photo = { freeze: false, cam: null }; // staging hook for stills (menu artwork)
const BACKWARDS = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
function loop(now) {
  requestAnimationFrame(loop);
  if (!running) { lastT = now; return; }
  const dt = Math.max(0, Math.min(0.1, (now - lastT) / 1000)); lastT = now;   // a frame stamped before the session began counts as 0
  // frames per second, counted over half-second windows
  fpsN++; if (now - fpsT0 >= 500) { fps = fpsN * 1000 / (now - fpsT0); fpsN = 0; fpsT0 = now; if (!paused && world && world.time > 2) adaptResolution(fps); }
  frameMs += ((dt * 1000) - frameMs) * 0.05;
  handleEvents();
  if (paused) return;
  simTime += dt;
  // controls
  const ip = input.poll(dt, player.speed, { steerCalm: parseFloat(prefs.steerCalm) || 0 });
  const ctl = player.ctrl;
  ctl.steer = ip.steer; ctl.throttle = ip.throttle; ctl.brake = ip.brake; ctl.clutch = ip.clutch; ctl.starter = ip.starter;
  // automatic gearbox: the driver still lifts & the auto-blip matches revs; picks gears from road speed
  if (prefs.aGears && world.raceState === 'running') {
    autoShiftT += dt;
    const c = player, g = c.targetGear, max = c.def.gearbox.ratios.length - 1, v = Math.max(0, c.vfw || c.speed);
    const rpmIn = (gg) => v / c.wheels[2].R * c.gearRatio(gg) * 60 / (2 * Math.PI);
    if (c.shiftT <= 0 && autoShiftT > 0.35 && c.engine.running) {
      // Hysteresis: upshift needs the road speed itself near the limit (not just wheelspin revs);
      // a downshift must land the lower gear well under the upshift point (≤8,600 rpm), and for
      // a second after an upshift only braking can trigger one. No flicking between gears.
      const sinceUp = autoShiftT + (lastAutoDir > 0 ? 0 : 99), RL = c.def.engine.redline || 9500, k = RL / 9500;
      if (g === 1 && ip.throttle > 0.1 && !ip.brake) { c.shiftUp(); autoShiftT = 0; lastAutoDir = 1; }
      else if (g >= 2 && g < max && c.rpm > RL && rpmIn(g) > 9100 * k) { c.shiftUp(); autoShiftT = 0; lastAutoDir = 1; }
      else if (g > 2 && rpmIn(g - 1) < 8600 * k && rpmIn(g) < (ip.throttle > 0.5 ? 6300 : 7300) * k && (ip.brake > 0.05 || sinceUp > 1.0)) { c.shiftDown(); autoShiftT = 0; lastAutoDir = -1; }
    }
  }
  // traction help: a driver's right foot easing off when the rears light up (keyboard players need it)
  if (prefs.aTC) {
    const W = player.wheels, v = player.speed;
    let slip = 0; for (const w of [W[2], W[3]]) slip = Math.max(slip, v > 8 ? w.st.kappa : w.st.vsx / 8);
    const a = Math.max(Math.abs(W[2].st.tanA), Math.abs(W[3].st.tanA));
    const err = 0.10 - slip - Math.max(0, a - 0.09) * 1.5;
    tcK = Math.max(0.12, Math.min(1, tcK + dt * (err > 0 ? Math.min(2.5, err * 25) : err * 30)));
    ctl.throttle = Math.min(ctl.throttle, tcK);
  }
  // standing start: hold the car on the brake-free clutch until the flag drops
  if (world.raceState === 'countdown') {
    if (player.assists.autoClutch) ctl.clutch = 1;
    ctl.brake = Math.max(ctl.brake, 0.3);
    if (prefs.aTC && player.rpm > 8000) ctl.throttle = Math.min(ctl.throttle, 0.05); // assisted: hold the revs for the drop
  }
  if (intro) setText('introCap', padNav.active ? 'The grid · press A to skip' : 'The grid · click, C or Enter to skip');
  if (intro) world.raceClock = 9;   // the engines run and can be revved, but the countdown waits for the camera
  if (!photo.freeze) { world.advance(dt); if (adaptive) adaptive.update(dt); if (skids) skids.update(world.cars); if (smoke) smoke.update(dt, world.cars, camera, renderer); if (debris) { const t0 = performance.now(); debris.update(dt, world.cars, camera, renderer); debrisMs += (performance.now() - t0 - debrisMs) * 0.05; } if (propsFx && propsFx.bales) propsFx.bales.update(dt, world.cars, debris); if (oilSmoke) { failureSmoke(dt); oilSmoke.update(dt, NO_CARS, camera, renderer); } }
  // events
  for (const ev of world.events) {
    if (ev.type === 'start') { message('GO!', 1.5); if (audio.ready) audio.announce(); startedAt = simTime; }
    else if (ev.type === 'best' && ev.car === player) message('Best lap ' + fmt(ev.time), 3);
    else if (ev.type === 'lap' && ev.car === player) {
      // every lap you complete is kept (ui/laptimes.js); a standing-start lap and a lap with a recovery are marked
      const T = player.timing, flags = [];
      if (world.mode === 'race' && T.laps.length === 1) flags.push('start');
      if (lapRecovered) flags.push('rec');
      const r = lapTimes.record(player.def.id, { t: ev.time, s: T.sectors.slice(0, 3), mode: world.mode, flags });
      lapRecovered = false; saveAdaptive();
      if (r.pb) message(r.prev ? `New personal best ${fmt(ev.time)} (−${(r.prev.t - ev.time).toFixed(2)}s)` : `First saved lap ${fmt(ev.time)}`, 3.5);
      else if (world.mode === 'race' && T.lap === world.raceLaps) message('Last lap', 2);
    }
    else if (ev.type === 'finish' && ev.car === player) { message('Chequered flag!', 4); }
    else if (ev.type === 'finish' && world.finishOrder.length === 1) { note(`${ev.car.name} wins — chequered flag`); message('Chequered flag is out — take it next time past the line', 4); }
    if (ev.type === 'finish') flagUntil = Math.max(flagUntil, simTime + (ev.car === player ? 6 : world.finishOrder.length === 1 ? 8 : 3));
    else if (ev.type === 'failure') engineFailure(ev.car, ev.kind);
  }
  world.events.length = 0;
  traceLap();
  // marshals: a car left upside down, on its side or tumbling is recovered automatically
  {
    const q = player.q, upY = 1 - 2 * (q.x * q.x + q.z * q.z), wm = Math.hypot(player.w.x, player.w.y, player.w.z);
    flipT = (upY < 0.3 || wm > 7) ? flipT + dt : 0;
    if (flipT > 2.5) { flipT = 0; recoverPlayer(); }
  }
  // results: when every car still running has taken the flag, a few seconds after you take it, or (if you never
  // come round) once the field has had time for a slow last lap after the winner
  if (world.mode === 'race' && !finishShown && world.finishOrder.length) {
    const W = world.finishOrder[0].timing, allIn = world.cars.every(c => c.timing.finished || c.mech.failed);
    const late = world.time > W.finishTime + (W.best || 90) * 1.4 + 10;
    if (player.speed < 2 && !player.timing.finished) parkedT += dt; else parkedT = 0;
    if (allIn || late || parkedT > 12 || (player.timing.finished && simTime > msgUntil + 6)) { finishShown = true; showResults(); }
  }
  // visuals
  for (const v of visuals) syncCar(v, v.car, dt, camera.position);
  botDiag.update(dt, unitsNow || prefs.units, camera.position);
  // the car the camera follows: yours, or the one picked with V (its cockpit view uses the roll-hoop camera:
  // rivals have no cockpit interior)
  const focus = watch || player, focusVis = watch ? visuals.find(v => v.car === watch) || playerVis : playerVis;
  const cockpitView = !intro && !watch && (rig.view === 'cockpit' || rig.view === 'hoop');
  cockpit.group.visible = !intro && !watch && rig.view === 'cockpit';
  playerVis.helmet.visible = !!intro || !!watch || rig.view !== 'cockpit';
  cockpit.update(player, dt);
  { const v0 = rig.view; if (watch && v0 === 'cockpit') rig.view = 'hoop'; rig.update(dt, focus, focusVis, ip); rig.view = v0; }
  if (intro && !intro.update(dt, camera)) endIntro();
  if (photo.cam) { photo.cam(camera); camera.updateProjectionMatrix(); }
  // shadows & sky follow the action
  tmpV.set(focus.pos.x, focus.pos.y, focus.pos.z);
  skyFx.update(simTime, tmpV, camera); if (tufts) tufts.update(simTime, camera.position);
  propsFx && propsFx.update(simTime, camera.position);
  // nearest rival for the crowd's head-turning
  let near = null, nd = 1e9; for (const c of world.cars) if (c !== focus) { const d = (c.pos.x - focus.pos.x) ** 2 + (c.pos.z - focus.pos.z) ** 2; if (d < nd) { nd = d; near = c; } }
  crowd.update(simTime, camera.position, tmpV, near ? tmpV2.set(near.pos.x, near.pos.y, near.pos.z) : tmpV);
  // mirrors: one rear-facing render shared by both glasses
  if (mirrorRT && !mirrorRT._off && cockpitView && (Math.floor(simTime * 60) & 1)) {
    const q = playerVis.root.quaternion;
    mirrorCam.position.set(0.3, 0.5, 0).applyQuaternion(q).add(playerVis.root.position);
    mirrorCam.quaternion.copy(q).multiply(BACKWARDS);
    mirrorCam.updateMatrixWorld();
    cockpit.group.visible = false; const hv = playerVis.helmet.visible; playerVis.helmet.visible = false;
    for (const m of playerVis.mirrors) m.visible = false;   // the glass must not draw into its own picture
    const sm = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(mirrorRT); renderer.render(scene, mirrorCam); renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = sm; cockpit.group.visible = rig.view === 'cockpit'; playerVis.helmet.visible = hv;
    for (const m of playerVis.mirrors) m.visible = true;
  }
  renderer.render(scene, camera);
  // each of these runs on its own: an error in one must not silence the sound or freeze the HUD
  guard('starter', () => starterPanel(dt));
  if (audio.ready) guard('audio', () => audio.update(dt, camera, rig.vel, player, watch || intro ? 'tv' : rig.view, world, crowd.zones, structures.pa));   // watching a rival: your engine is heard from outside
  guard('tuner', () => tuner.update());
  if (hudOn) guard('hud', () => updateHUD(dt));
}
// a failing step is reported once (console, and a small note under the build number) and the frame goes on
const guardSeen = new Set();
function guard(what, fn) {
  try { fn(); } catch (e) {
    const k = what + ': ' + (e && e.message || e);
    if (guardSeen.has(k)) return; guardSeen.add(k); console.error('[' + what + ']', e);
    let el = $('errNote'); if (!el) { el = document.createElement('div'); el.id = 'errNote'; document.body.appendChild(el); }
    el.textContent = 'Error in ' + k + ((e && e.stack || '').split('\n')[1] || '').trim().replace(/^at /, ' @ ').replace(/\(?(blob:|https?:)[^)]*\/([^/)]+)\)?$/, ' $2');
  }
}

buildMenu();
// the same screens, with a controller (ui/padnav.js), topmost first
const tab = (d) => { const on = $('tRace').getAttribute('aria-selected') === 'true'; if (on === d > 0) $(on ? 'tOptions' : 'tRace').click(); };
const padScreens = [
  { id: 'laps', el: $('lapsBox'), first: () => $('lapsBox').querySelector('.close'), back: () => lapTimes.close(), backName: 'Close', tabName: 'Car',
    tabs: (d) => { const b = [...$('lapsBox').querySelectorAll('.tabs button')], i = b.findIndex((x) => x.classList.contains('on')); b[(i + d + b.length) % b.length].click(); } },
  { id: 'pause', el: $('pause'), first: () => $('resume'), back: () => setPaused(false), backName: 'Resume', start: () => setPaused(false) },
  { id: 'menu', el: $('menu'), first: () => $('start'), back: () => tab(-1), tabs: tab, start: () => $('start').click(), startName: 'Start' },
  { id: 'results', el: $('results'), first: () => $('resAgain'), live: true },
  { id: 'tuner', el: tuner.el, live: true, back: () => tuner.close(), backName: 'Close', first: () => tuner.el.querySelector('.tabs .on') },
  { id: 'setup', el: setup.el, live: true, back: () => setup.close(), backName: 'Close', first: () => setup.el.querySelector('.list h3') },
  { id: 'diag', el: $('bdPanel'), live: true, back: () => botDiag.close(), backName: 'Close', first: () => $('bdSel') },
];
const padNav = buildPadNav(input, () => ($('loading').classList.contains('hidden') ? padScreens : []));
// expose for debugging / automated checks
window.__gridline = { padNav, input,  get intro() { return intro; }, get world() { return world; }, get player() { return player; }, get rig() { return rig; }, get frameMs() { return frameMs; }, get renderer() { return renderer; }, get camera() { return camera; }, get scene() { return scene; }, get audioWorklet() { return audio.worklet; }, get audio() { return audio; }, photo, get visuals() { return visuals; }, get debris() { return debris; }, get oilSmoke() { return oilSmoke; }, get bales() { return propsFx && propsFx.bales; }, get starter() { return starter; }, get debrisMs() { return debrisMs; } };
