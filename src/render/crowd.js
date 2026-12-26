// Instanced billboard crowd: tens of thousands of spectators in one draw call, cheering as cars pass.
import * as THREE from 'three';
import { crowdAtlas, rand } from './textures.js';

export class Crowd {
  constructor() { this.items = []; this.zones = []; }
  add(x, y, z, scale = 1, excit = 1) { this.items.push(x, y, z, Math.floor(rand() * 16), scale * (0.9 + rand() * 0.2), rand() * 6.28, excit); }
  zone(x, z, n) { this.zones.push({ x, z, n }); }
  build(scene) {
    const n = this.items.length / 7;
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
    const off = new Float32Array(n * 3), dat = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const k = i * 7;
      off[i * 3] = this.items[k]; off[i * 3 + 1] = this.items[k + 1]; off[i * 3 + 2] = this.items[k + 2];
      dat[i * 4] = this.items[k + 3]; dat[i * 4 + 1] = this.items[k + 4]; dat[i * 4 + 2] = this.items[k + 5]; dat[i * 4 + 3] = this.items[k + 6];
    }
    geo.setAttribute('offset', new THREE.InstancedBufferAttribute(off, 3));
    geo.setAttribute('data', new THREE.InstancedBufferAttribute(dat, 4));
    geo.instanceCount = n;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.uniforms = {
      atlas: { value: crowdAtlas() }, camPos: { value: new THREE.Vector3() }, time: { value: 0 },
      carPos: { value: new THREE.Vector3(1e6, 0, 0) }, car2: { value: new THREE.Vector3(1e6, 0, 0) },
      fogColor: { value: scene.fog.color }, fogDensity: { value: scene.fog.density }, sunDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 offset; attribute vec4 data;
        uniform vec3 camPos; uniform float time; uniform vec3 carPos; uniform vec3 car2;
        varying vec2 vUv; varying float vFog; varying float vShade;
        void main(){
          vec3 c = offset;
          vec3 toCam = camPos - c; toCam.y = 0.0; vec3 fw = normalize(toCam + vec3(1e-4));
          vec3 right = vec3(fw.z, 0.0, -fw.x);
          float sc = data.y;
          float d1 = distance(carPos.xz, c.xz), d2 = distance(car2.xz, c.xz);
          float ex = data.w * max(smoothstep(140.0, 20.0, d1), 0.7*smoothstep(90.0, 15.0, d2));
          float wave = step(0.35, fract(data.z*3.1 + time*0.13)) * step(0.5, ex);
          float bob = sin(time*(2.0+ex*9.0) + data.z*7.0) * (0.01 + 0.05*ex);
          vec3 p = c + right * (position.x * 0.62 * sc) + vec3(0.0, position.y * 1.74 * sc + bob, 0.0);
          // turn heads toward the action: lean slightly
          vUv = vec2((data.x + uv.x) / 16.0, (uv.y + (1.0 - wave)) * 0.5);
          vShade = 0.85 + 0.15 * fract(data.z * 13.7);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vFog = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D atlas; uniform vec3 fogColor; uniform float fogDensity;
        varying vec2 vUv; varying float vFog; varying float vShade;
        void main(){
          vec4 t = texture2D(atlas, vUv);
          if (t.a < 0.5) discard;
          vec3 col = pow(t.rgb, vec3(2.2)) * vShade * 1.15; col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.72) * 0.94 + 0.012;
          float f = 1.0 - exp(-fogDensity*fogDensity*vFog*vFog);
          col = mix(col, fogColor, f);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.count = n;
  }
  update(t, cam, car, car2) {
    if (!this.uniforms) return;
    this.uniforms.time.value = t; this.uniforms.camPos.value.copy(cam);
    if (car) this.uniforms.carPos.value.copy(car); if (car2) this.uniforms.car2.value.copy(car2);
  }
}
