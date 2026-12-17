// Tyre smoke: soft billboard puffs from locked or spinning tyres on hard surfaces.
// One ring buffer of particles for every car, drawn as a single Points object.
import * as THREE from 'three';

const N = 1800;
export class TyreSmoke {
  constructor(scene, opt = {}) {
    this.aMul = opt.alpha ?? 1; this.lifeMul = opt.life ?? 1;   // a darker, denser, longer-lived variant serves as oil smoke
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3);
    this.age = new Float32Array(N).fill(1); this.life = new Float32Array(N).fill(1);
    this.size = new Float32Array(N); this.size0 = new Float32Array(N); this.grow = new Float32Array(N);
    this.alpha = new Float32Array(N); this.y0 = new Float32Array(N); this.a0 = new Float32Array(N); this.rot = new Float32Array(N);
    const g = this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha);
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: puffTexture() }, uScale: { value: 500 }, uColor: { value: new THREE.Color(...(opt.color || [0.6, 0.6, 0.62])) },
        fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } },
      vertexShader: `
        attribute float aSize; attribute float aAlpha; attribute float aRot;
        uniform float uScale; varying float vA; varying float vR; varying float vFog;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAlpha > 0.001 ? aSize * uScale / max(0.5, -mv.z) : 0.0;
          vA = aAlpha; vR = aRot; vFog = -mv.z;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 uColor; uniform vec3 fogColor; uniform float fogDensity;
        varying float vA; varying float vR; varying float vFog;
        void main() {
          vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
          vec4 t = texture2D(map, p);
          float a = t.a * vA; if (a < 0.004) discard;
          vec3 col = uColor * (0.82 + 0.18 * t.r);
          float f = 1.0 - exp(-fogDensity * fogDensity * vFog * vFog);
          gl_FragColor = vec4(mix(col, fogColor, f), a);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 2;
    scene.add(this.points);
    this.head = 0; this.carry = new Map();
    if (scene.fog) { this.mat.uniforms.fogColor.value.copy(scene.fog.color); this.mat.uniforms.fogDensity.value = scene.fog.density || 0; }
  }
  clear() { this.age.fill(1); this.alpha.fill(0); this.aAlpha.needsUpdate = true; this.carry.clear(); }

  emit(x, y, z, vx, vy, vz, strength) {
    const i = this.head; this.head = (i + 1) % N;
    const p = i * 3;
    this.pos[p] = x + (Math.random() - 0.5) * 0.25; this.pos[p + 1] = y + 0.12; this.pos[p + 2] = z + (Math.random() - 0.5) * 0.25;
    this.vel[p] = vx + (Math.random() - 0.5) * 1.6; this.vel[p + 1] = vy + 0.5 + Math.random() * 0.7; this.vel[p + 2] = vz + (Math.random() - 0.5) * 1.6;
    this.y0[i] = y; this.age[i] = 0; this.life[i] = (1.6 + Math.random() * 1.6) * this.lifeMul;
    this.size0[i] = 0.7 + Math.random() * 0.45; this.grow[i] = 1.3 + Math.random() * 1.0;
    this.a0[i] = Math.min(0.38, 0.13 + 0.28 * strength) * (0.75 + Math.random() * 0.25) * this.aMul;
    this.rot[i] = Math.random() * 6.283;
  }

  // How much a tyre is smoking: locked or spinning (sliding speed through the contact) on a hard surface,
  // and a little from big lateral slides.
  static rate(w, speed) {
    if (w.Fz <= 50 || !w.st) return 0;
    const hard = (w.surf ?? 0) === 0 || w.surf === 2; if (!hard) return 0;
    const k = Math.abs(w.st.kappa), vs = Math.abs(w.st.vsx ?? k * speed);
    const lock = Math.min(1, Math.max(0, (k - 0.25) / 0.3)) * Math.min(1, vs / 7);
    const side = Math.min(1, Math.max(0, (w.rho - 1.7) / 2)) * Math.min(1, speed / 15) * 0.35;
    return Math.max(lock, side) * Math.min(1.2, w.Fz / 1800);
  }

  update(dt, cars, camera, renderer) {
    dt = Math.min(dt, 0.05);
    for (const c of cars) {
      let carry = this.carry.get(c); if (!carry) { carry = [0, 0, 0, 0]; this.carry.set(c, carry); }
      c.wheels.forEach((w, i) => {
        const r = TyreSmoke.rate(w, c.speed);
        if (r < 0.02) { carry[i] = 0; return; }
        carry[i] += r * 75 * dt;                       // up to ~75 puffs per second per tyre
        while (carry[i] >= 1) { carry[i] -= 1; const f = Math.random() * dt; this.emit(w.contact.x - c.vel.x * f, w.contact.y - c.vel.y * f, w.contact.z - c.vel.z * f, c.vel.x * 0.3, 0, c.vel.z * 0.3, r); } // spread along this frame's path
      });
    }
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= 1) { this.alpha[i] = 0; continue; }
      const a = (this.age[i] += dt / this.life[i]);
      if (a >= 1) { this.alpha[i] = 0; continue; }
      const p = i * 3, V = this.vel;
      V[p] = V[p] * drag + 0.35 * dt; V[p + 1] = V[p + 1] * drag + 0.25 * dt; V[p + 2] = V[p + 2] * drag + 0.15 * dt; // gentle breeze & lift
      this.pos[p] += V[p] * dt; this.pos[p + 1] += V[p + 1] * dt; this.pos[p + 2] += V[p + 2] * dt;
      this.size[i] = this.size0[i] * (1 + this.grow[i] * 3.2 * Math.sqrt(a));
      // keep the billboard's lower edge above the road so it isn't sliced flat
      this.pos[p + 1] = Math.max(this.pos[p + 1], this.y0[i] + this.size[i] * 0.36);
      this.alpha[i] = this.a0[i] * Math.min(1, a * 12) * Math.pow(1 - a, 1.6);
      this.rot[i] += dt * 0.3;
    }
    this.aPos.needsUpdate = true; this.aSize.needsUpdate = true; this.aAlpha.needsUpdate = true; this.geo.attributes.aRot.needsUpdate = true;
    const h = renderer.domElement.height;
    this.mat.uniforms.uScale.value = h / (2 * Math.tan(camera.fov * Math.PI / 360));
  }
}

function puffTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  // a few overlapping soft blobs make a billowy puff
  for (let k = 0; k < 9; k++) {
    const r = S * (0.18 + Math.random() * 0.16), cx = S / 2 + (Math.random() - 0.5) * S * 0.32, cy = S / 2 + (Math.random() - 0.5) * S * 0.32;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    const v = 200 + Math.floor(Math.random() * 55);
    g.addColorStop(0, `rgba(${v},${v},${v},0.42)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  }
  // keep it round overall
  x.globalCompositeOperation = 'destination-in';
  const m = x.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S / 2); m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = m; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); return t;
}
