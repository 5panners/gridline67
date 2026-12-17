// Debris thrown up by the cars: grass and soil clods and dust off the verges, rubber flecks from sliding tyres,
// "marbles" (loose rubber that collects off the racing line and stays there), and sparks where a floor grinds on
// the road. Four particle pools, each a single Points draw call, updated on the CPU (a few thousand particles).
// Only cars within ~200 m of the camera throw anything: further away it would be sub-pixel anyway.
import * as THREE from 'three';
import { TyreSmoke } from './smoke.js';

const G = 9.81, RANGE2 = 200 * 200;
const R = Math.random;

class Pool {
  // mode: 'solid' (opaque bits that fall, bounce and settle), 'soft' (dust that drifts and grows), 'glow' (sparks)
  constructor(scene, n, mode) {
    this.n = n; this.mode = mode; this.head = 0;
    const f = (k) => new Float32Array(n * k);
    this.pos = f(3); this.vel = f(3); this.col = f(3); this.size = f(1); this.alpha = f(1);
    this.age = f(1).fill(1); this.life = f(1); this.y0 = f(1); this.a0 = f(1); this.s0 = f(1); this.grow = f(1);
    this.bounce = f(1); this.drag = f(1); this.grav = f(1); this.stay = f(1);
    const g = this.geo = new THREE.BufferGeometry();
    const dyn = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    this.aPos = dyn(this.pos, 3); this.aCol = dyn(this.col, 3); this.aSize = dyn(this.size, 1); this.aAlpha = dyn(this.alpha, 1);
    g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha);
    const frag = {
      // a small irregular lump: solid disc, darker toward its edge
      solid: `float r = length(p); if (r > 0.5) discard; vec3 col = vC * (1.0 - 0.55 * r * r * 4.0); float a = 1.0;`,
      // a soft round puff
      soft: `float r = length(p) * 2.0; float a = vA * pow(max(0.0, 1.0 - r), 1.6); if (a < 0.004) discard; vec3 col = vC;`,
      // a hot core with a glow
      glow: `float r = length(p) * 2.0; float a = vA * (pow(max(0.0, 1.0 - r), 2.0) + 0.6 * pow(max(0.0, 1.0 - r * 2.2), 1.0)); if (a < 0.01) discard; vec3 col = vC * (1.0 + 2.0 * max(0.0, 1.0 - r * 2.5));`,
    }[mode];
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } },
      vertexShader: `
        attribute vec3 aCol; attribute float aSize; attribute float aAlpha;
        uniform float uScale; varying vec3 vC; varying float vA; varying float vFog;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = aSize * uScale / max(0.3, -mv.z);
          // never smaller than ~1.5 px (thinner bits fade instead of flickering)
          // solid bits are capped on screen (a clod passing the lens must not become a blob)
          gl_PointSize = aAlpha > 0.001 ? clamp(px, ${mode === 'soft' ? '0.0' : '1.5'}, ${mode === 'soft' ? '4096.0' : 'uScale * 0.025'}) : 0.0;
          vC = aCol; vA = aAlpha * ${mode === 'soft' ? '1.0' : 'min(1.0, px / 1.5)'}; vFog = -mv.z;
        }`,
      fragmentShader: `
        uniform vec3 fogColor; uniform float fogDensity;
        varying vec3 vC; varying float vA; varying float vFog;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          ${frag}
          ${mode === 'solid' ? 'a *= vA; if (a < 0.5) discard;' : ''}
          float fg = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
          gl_FragColor = vec4(mix(col, fogColor, fg${mode === 'glow' ? ' * 0.3' : ''}), ${mode === 'solid' ? '1.0' : 'a'});
          #include <colorspace_fragment>
        }`,
      transparent: mode !== 'solid', depthWrite: mode === 'solid',
      blending: mode === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = mode === 'solid' ? 0 : 3;
    if (scene.fog) { this.mat.uniforms.fogColor.value.copy(scene.fog.color); this.mat.uniforms.fogDensity.value = scene.fog.density || 0; }
    scene.add(this.points);
  }
  clear() { this.age.fill(1); this.alpha.fill(0); this.aAlpha.needsUpdate = true; }
  // o: { x,y,z, vx,vy,vz, ground, r,g,b, size, life, alpha, bounce, drag, grav, grow, stay }
  emit(o) {
    const i = this.head; this.head = (i + 1) % this.n; const p = i * 3;
    this.pos[p] = o.x; this.pos[p + 1] = o.y; this.pos[p + 2] = o.z;
    this.vel[p] = o.vx; this.vel[p + 1] = o.vy; this.vel[p + 2] = o.vz;
    this.col[p] = o.r; this.col[p + 1] = o.g; this.col[p + 2] = o.b;
    this.y0[i] = o.ground; this.s0[i] = this.size[i] = o.size; this.life[i] = o.life; this.age[i] = 0;
    this.a0[i] = o.alpha ?? 1; this.bounce[i] = o.bounce ?? 0.3; this.drag[i] = o.drag ?? 0.3; this.grav[i] = o.grav ?? 1;
    this.grow[i] = o.grow ?? 0; this.stay[i] = o.stay ?? 0; this.newCol = true;
  }
  update(dt) {
    const P = this.pos, V = this.vel, soft = this.mode === 'soft';
    let live = false;
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= 1) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      const a = (this.age[i] += dt / this.life[i]); live = true;
      if (a >= 1) { this.alpha[i] = 0; continue; }
      const p = i * 3, k = Math.exp(-this.drag[i] * dt);
      V[p] *= k; V[p + 2] *= k; V[p + 1] = V[p + 1] * k - G * this.grav[i] * dt;
      P[p] += V[p] * dt; P[p + 1] += V[p + 1] * dt; P[p + 2] += V[p + 2] * dt;
      if (soft) this.size[i] = this.s0[i] * (1 + this.grow[i] * Math.sqrt(a));
      const floor = this.y0[i] + this.size[i] * (soft ? 0.35 : 0.5);
      if (P[p + 1] < floor) {
        P[p + 1] = floor;
        if (V[p + 1] < 0) {
          V[p + 1] = -V[p + 1] * this.bounce[i]; V[p] *= 0.55; V[p + 2] *= 0.55;
          if (V[p + 1] < 0.4) { V[p + 1] = 0; V[p] *= 0.6; V[p + 2] *= 0.6; }   // settling: it slides to a stop
          if (this.stay[i] > 0 && Math.hypot(V[p], V[p + 2]) < 0.3) { V[p] = V[p + 1] = V[p + 2] = 0; this.grav[i] = 0; this.drag[i] = 50; }
        }
      }
      // alpha: solids hold then fade (marbles hold almost to the end), dust swells in and out, sparks cool
      this.alpha[i] = this.a0[i] * (soft ? Math.min(1, a * 10) * Math.pow(1 - a, 1.4) : this.mode === 'glow' ? Math.pow(1 - a, 1.5) : Math.min(1, (1 - a) * (this.stay[i] > 0 ? 25 : 5)));
    }
    if (live || this._wasLive) { this.aPos.needsUpdate = this.aAlpha.needsUpdate = this.aSize.needsUpdate = true; }
    if (this.newCol) { this.aCol.needsUpdate = true; this.newCol = false; }
    this._wasLive = live;
  }
}

// earth and grass colours (linear): dry summer soil, turf, dried grass
const SOIL = [[0.16, 0.09, 0.04], [0.22, 0.13, 0.06], [0.11, 0.07, 0.03]], TURF = [[0.07, 0.15, 0.03], [0.11, 0.2, 0.04], [0.23, 0.22, 0.08]];
const pick = (a) => a[Math.floor(R() * a.length)];

export class Debris {
  constructor(scene) {
    this.solid = new Pool(scene, 2600, 'solid');    // clods, grass, rubber flecks
    this.marbles = new Pool(scene, 2500, 'solid');  // loose rubber that stays on the road
    this.dust = new Pool(scene, 900, 'soft');
    this.sparks = new Pool(scene, 700, 'glow');
    this.pools = [this.solid, this.marbles, this.dust, this.sparks];
    this.carry = new Map();
  }
  clear() { for (const p of this.pools) p.clear(); this.carry.clear(); }

  // an engine letting go: a flash of burning oil and a spray of hot metal out of the back of the car
  blowUp(x, y, z, vel) {
    for (let i = 0; i < 90; i++) {
      const hot = 0.7 + R() * 0.3, fire = i < 40;
      this.sparks.emit({ x: x + (R() - 0.5) * 0.4, y: y + R() * 0.3, z: z + (R() - 0.5) * 0.4, ground: y - 0.6,
        vx: vel.x * 0.8 + (R() - 0.5) * (fire ? 3 : 9), vy: (fire ? 0.5 : 1.5) + R() * (fire ? 2 : 5), vz: vel.z * 0.8 + (R() - 0.5) * (fire ? 3 : 9),
        r: hot, g: (fire ? 0.45 : 0.75) * hot, b: (fire ? 0.12 : 0.35) * hot, size: fire ? 0.25 + R() * 0.3 : 0.05 + R() * 0.05,
        life: fire ? 0.35 + R() * 0.5 : 0.5 + R() * 0.8, bounce: 0.4, drag: fire ? 2.5 : 0.6, grav: fire ? -0.1 : 1, alpha: 1 });
    }
    for (let i = 0; i < 30; i++)   // metal and oily bits on the road
      this.solid.emit({ x, y, z, ground: y - 0.6, vx: vel.x * 0.85 + (R() - 0.5) * 5, vy: 1 + R() * 3, vz: vel.z * 0.85 + (R() - 0.5) * 5,
        r: 0.06, g: 0.055, b: 0.05, size: 0.015 + R() * 0.02, life: 20 + R() * 20, bounce: 0.3, drag: 0.4 });
  }

  // a car hitting a brick building: broken brick and mortar thrown back off the face, and a cloud of brick dust
  bricks(ev) {
    const k = Math.min(1, ev.v / 20), n = Math.round(8 + 60 * k);
    for (let i = 0; i < n; i++) {
      const c = 0.8 + R() * 0.3, mortar = R() < 0.2, sp = 1 + R() * (1.5 + 6 * k);
      this.solid.emit({ x: ev.x + (R() - 0.5) * 0.5, y: ev.y + R() * 0.6, z: ev.z + (R() - 0.5) * 0.5, ground: ev.y - 0.35,
        vx: ev.vx * 0.15 + (ev.nx * 0.8 + (R() - 0.5) * 1.4) * sp, vy: 0.8 + R() * (1.5 + 3 * k), vz: ev.vz * 0.15 + (ev.nz * 0.8 + (R() - 0.5) * 1.4) * sp,
        r: (mortar ? 0.55 : 0.42) * c, g: (mortar ? 0.52 : 0.15) * c, b: (mortar ? 0.47 : 0.1) * c, size: mortar ? 0.02 + R() * 0.02 : 0.04 + R() * 0.07,
        life: 30 + R() * 30, bounce: 0.25, drag: 0.3 });
    }
    for (let i = 0; i < Math.round(3 + 8 * k); i++)
      this.dust.emit({ x: ev.x + (R() - 0.5) * 0.8, y: ev.y + 0.3, z: ev.z + (R() - 0.5) * 0.8, ground: ev.y - 0.35,
        vx: ev.nx * (0.5 + R()), vy: 0.3 + R() * 0.7, vz: ev.nz * (0.5 + R()),
        r: 0.5, g: 0.36, b: 0.3, size: 0.6 + R() * 0.5, grow: 2.2 + R() * 1.5, life: 2 + R() * 2, alpha: 0.15 + 0.25 * k, drag: 1.5, grav: -0.01, bounce: 0 });
  }

  // a car hitting a straw-bale wall: loose straw and chaff burst out (ev from car.baleEvt, k 0..1 hit strength)
  straw(ev, k) {
    const n = Math.round(10 + 70 * k);
    for (let i = 0; i < n; i++) {
      const c = 0.75 + R() * 0.35, sp = 1 + R() * (2 + 6 * k);
      this.solid.emit({ x: ev.x + (R() - 0.5) * 0.6, y: ev.y + R() * 0.5, z: ev.z + (R() - 0.5) * 0.6, ground: ev.y - 0.3,
        vx: ev.vx * 0.3 + (ev.nx + (R() - 0.5) * 1.6) * sp, vy: 1 + R() * (2 + 3 * k), vz: ev.vz * 0.3 + (ev.nz + (R() - 0.5) * 1.6) * sp,
        r: 0.62 * c, g: 0.48 * c, b: 0.2 * c, size: 0.02 + R() * 0.03, life: 2.5 + R() * 3, bounce: 0.1, drag: 2.2, grav: 0.45 });
    }
    for (let i = 0; i < Math.round(2 + 6 * k); i++) {
      this.dust.emit({ x: ev.x + (R() - 0.5) * 0.8, y: ev.y + 0.2, z: ev.z + (R() - 0.5) * 0.8, ground: ev.y - 0.3,
        vx: ev.nx * (0.5 + R()), vy: 0.3 + R() * 0.6, vz: ev.nz * (0.5 + R()),
        r: 0.5, g: 0.43, b: 0.27, size: 0.6 + R() * 0.4, grow: 2 + R() * 1.5, life: 1.8 + R() * 1.6, alpha: 0.12 + 0.2 * k, drag: 1.5, grav: -0.01, bounce: 0 });
    }
  }

  update(dt, cars, camera, renderer, track) {
    dt = Math.min(dt, 0.05);
    const cp = camera.position;
    for (const c of cars) {
      if (c.wallEvt) { if ((c.pos.x - cp.x) ** 2 + (c.pos.z - cp.z) ** 2 < RANGE2) this.bricks(c.wallEvt); c.wallEvt = null; }
      if ((c.pos.x - cp.x) ** 2 + (c.pos.z - cp.z) ** 2 > RANGE2) { c.sparkFn = 0; continue; }
      let cr = this.carry.get(c); if (!cr) { cr = new Float32Array(16); this.carry.set(c, cr); }
      const q = c.q, fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), sp = c.speed;
      c.wheels.forEach((w, i) => {
        if (!(w.Fz > 50) || !w.st) { cr[i] = cr[4 + i] = cr[8 + i] = cr[12 + i] = 0; return; }
        const surf = w.surf ?? 0, soft = surf === 1 || surf === 3;
        const cs = Math.cos(w.steer || 0), sn = Math.sin(w.steer || 0);
        const wx = fx * cs - fz * sn, wz = fz * cs + fx * sn;                 // wheel heading (flat)
        const vsx = Math.abs(w.st.vsx ?? 0), slideLat = Math.abs(w.st.tanA ?? 0) * sp;
        const C = w.contact, tread = (w.omega || 0) * w.R;                      // tread speed relative to the car
        if (soft) {
          // clods and turf: flung back off the tread, more when the tyre spins or slides
          const rate = Math.min(200, vsx * 18 + slideLat * 8 + sp * 0.8) * (sp > 1.5 || vsx > 1 ? 1 : 0);
          cr[i] += rate * dt;
          while (cr[i] >= 1) {
            cr[i] -= 1; const turf = R() < 0.45, col = pick(turf ? TURF : SOIL), up = 1.2 + R() * (2 + Math.min(4, vsx * 0.4));
            const back = tread * (0.7 + R() * 0.3);   // leaves the tread at its speed, rearward relative to the car
            this.solid.emit({ x: C.x - wx * w.R * 0.4, y: C.y + 0.06, z: C.z - wz * w.R * 0.4, ground: C.y,
              vx: c.vel.x - wx * back + (R() - 0.5) * 2.2, vy: up, vz: c.vel.z - wz * back + (R() - 0.5) * 2.2,
              r: col[0], g: col[1], b: col[2], size: turf ? 0.015 + R() * 0.02 : 0.015 + R() * 0.03, life: 1.6 + R() * 2.2,
              bounce: 0.25, drag: turf ? 1.4 : 0.35 });
          }
          // dust off the dry verge
          const drate = Math.min(28, sp * 0.45 + vsx * 2.5 + slideLat * 1.5) * (sp > 4 ? 1 : 0);
          cr[4 + i] += drate * dt;
          while (cr[4 + i] >= 1) {
            cr[4 + i] -= 1; const k = 0.85 + R() * 0.3;
            this.dust.emit({ x: C.x + (R() - 0.5) * 0.4, y: C.y + 0.25, z: C.z + (R() - 0.5) * 0.4, ground: C.y,
              vx: c.vel.x * 0.35 + (R() - 0.5) * 1.5, vy: 0.4 + R() * 0.8, vz: c.vel.z * 0.35 + (R() - 0.5) * 1.5,
              r: 0.36 * k, g: 0.29 * k, b: 0.19 * k, size: 0.7 + R() * 0.5, grow: 2.6 + R() * 1.4, life: 2.2 + R() * 2.4,
              alpha: Math.min(0.32, 0.08 + sp * 0.006 + vsx * 0.02), drag: 1.3, grav: -0.012, bounce: 0 });
          }
        } else {
          // rubber flecks from a smoking (locked, spinning or hard-sliding) tyre; a share of them stay as marbles
          const r = TyreSmoke.rate(w, sp);
          cr[i] += r * 45 * dt;
          while (cr[i] >= 1) {
            cr[i] -= 1; const d = 0.025 + R() * 0.03, stay = R() < 0.35;
            (stay ? this.marbles : this.solid).emit({ x: C.x, y: C.y + 0.04, z: C.z, ground: C.y,
              vx: c.vel.x * 0.75 + (R() - 0.5) * 3, vy: 0.5 + R() * 1.6, vz: c.vel.z * 0.75 + (R() - 0.5) * 3,
              r: d, g: d, b: d * 1.05, size: 0.012 + R() * 0.02, life: stay ? 90 + R() * 60 : 0.8 + R() * 0.8, bounce: 0.35, drag: 0.6, stay: stay ? 1 : 0 });
          }
          // marbles: hard cornering scrubs off little balls of rubber, flung to the outside of the line, where they collect
          if (slideLat > 1.2 && sp > 18) {
            cr[12 + i] += Math.min(3, (slideLat - 1.2) * 0.9) * dt;
            while (cr[12 + i] >= 1) {
              cr[12 + i] -= 1; const lx = -wz, lz = wx, side = Math.sign((c.vel.x - wx * sp) * lx + (c.vel.z - wz * sp) * lz) || 1, d = 0.03 + R() * 0.025;
              this.marbles.emit({ x: C.x, y: C.y + 0.03, z: C.z, ground: C.y,
                vx: c.vel.x * 0.25 + lx * side * (3 + R() * 4), vy: 0.6 + R() * 0.8, vz: c.vel.z * 0.25 + lz * side * (3 + R() * 4),
                r: d, g: d, b: d, size: 0.02 + R() * 0.018, life: 120 + R() * 60, bounce: 0.3, drag: 0.4, stay: 1 });
            }
          }
        }
      });
      // sparks where the floor grinds on the road (the physics records the hardest contact of the frame)
      if (c.sparkFn > 1500 && c.sparkAt) {
        const n = Math.min(70, Math.round(c.sparkFn / 350 * (0.5 + R())));
        for (let k = 0; k < n; k++) {
          const s = c.sparkAt, hot = 0.75 + R() * 0.25;
          this.sparks.emit({ x: s.x, y: s.y + 0.02, z: s.z, ground: s.y,
            vx: c.vel.x * (0.6 + R() * 0.3) + (R() - 0.5) * 4, vy: 0.5 + R() * 2.5, vz: c.vel.z * (0.6 + R() * 0.3) + (R() - 0.5) * 4,
            r: 1.0 * hot, g: 0.8 * hot, b: 0.45 * hot, size: 0.06 + R() * 0.06, life: 0.25 + R() * 0.45, bounce: 0.45, drag: 0.8, alpha: 1 });
        }
      }
      c.sparkFn = 0;
    }
    for (const p of this.pools) p.update(dt);
    const h = renderer.domElement.height, s = h / (2 * Math.tan(camera.fov * Math.PI / 360));
    for (const p of this.pools) p.mat.uniforms.uScale.value = s;
  }
}
