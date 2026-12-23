// Sky, sun, fog, terrain ground and distant horizon.
import * as THREE from 'three';
import { canvas, tex, grass, rand } from './textures.js';

export function buildSky(scene, def) {
  const sunEl = def.sun.elevation * Math.PI / 180, sunAz = def.sun.azimuth * Math.PI / 180;
  const sunDir = new THREE.Vector3(Math.cos(sunEl) * Math.sin(sunAz), Math.sin(sunEl), -Math.cos(sunEl) * Math.cos(sunAz)).normalize();
  const geo = new THREE.SphereGeometry(5000, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: sunDir }, time: { value: 0 }, cloud: { value: def.weather.cloud } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 sunDir; uniform float time; uniform float cloud;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=0.5, s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        vec3 zen = vec3(0.24,0.42,0.72), hor = vec3(0.70,0.78,0.86);
        vec3 col = mix(hor, zen, pow(y, 0.55));
        float sd = max(dot(d, sunDir), 0.0);
        col += vec3(1.0,0.9,0.7) * pow(sd, 8.0) * 0.25 + vec3(1.0,0.95,0.85) * pow(sd, 900.0) * 6.0;
        // British summer cumulus
        if (d.y > 0.0) {
          vec2 uv = d.xz / (d.y + 0.12) * 1.3 + vec2(time*0.004, time*0.0015);
          float c = fbm(uv);
          float cov = smoothstep(0.62 - cloud*0.32, 0.86, c);
          float shade = fbm(uv*1.7 + 3.1);
          vec3 cc = mix(vec3(0.62,0.64,0.68), vec3(1.0,0.99,0.96), smoothstep(0.3,0.75,shade)) ;
          cc += vec3(1.,0.95,0.8)*pow(sd,6.)*0.25;
          col = mix(col, cc, cov * smoothstep(0.0, 0.08, d.y));
        }
        col = mix(col, vec3(0.72,0.77,0.80), exp(-y*14.0)*0.55);
        if (d.y < 0.) col = vec3(0.45,0.5,0.45);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat); sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(0xaebfc9, def.scenery === 'ardennes' ? 0.00032 : 0.00042);
  const hemi = new THREE.HemisphereLight(0xc6d8ee, 0x5f6b3e, def.scenery === 'ardennes' ? 1.35 : 1.05); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  sun.position.copy(sunDir).multiplyScalar(400);
  sun.castShadow = true;
  if (def.scenery === 'ardennes') sun.shadow.intensity = 0.8;   // light filters through the spruces
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 10; sc.far = 900;
  scene.add(sun); scene.add(sun.target);
  return { sky, sun, sunDir, mat, update(t, focus) { mat.uniforms.time.value = t; sky.position.copy(focus); sun.position.copy(focus).addScaledVector(sunDir, 400); sun.target.position.copy(focus); } };
}

// Large terrain grid; height near the track is pushed under the high-res verge ribbons.
export function buildGround(scene, track, Q) {
  const size = 3600, seg = Q.groundSeg;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const loc = {}; let hint = -1;
  const reach = track.boundary + 11;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    track.locate(x, z, -1, loc); // global search: a hinted walk can lock onto the wrong leg of the circuit
    let y = track.terrain(x, z);
    const at = Math.abs(loc.t);
    // Under the road, verges and banks the ground is kept below road level so that big ground triangles
    // spanning the circuit can never poke through the asphalt (the ribbons carry the visible surface there)
    const road = Math.min(track.heightAtST(loc.s, -track.half, x, z), track.heightAtST(loc.s, track.half, x, z), track.heightAtST(loc.s, 0, x, z)) - 0.8;
    if (at < reach) y = Math.min(road, track.heightAtST(loc.s, loc.t, x, z) - 0.6);
    else if (at < reach + 25) { const u = (at - reach) / 25; y = Math.min(road, track.heightAtST(loc.s, loc.t, x, z) - 0.6) * (1 - u) + y * u; }
    pos.setY(i, y);
    const v = 0.85 + 0.25 * (rand() - 0.5) + 0.12 * Math.sin(x * 0.01) * Math.cos(z * 0.013);
    // mown stripes and patches
    const stripe = (Math.floor((x + z * 0.3) / 14) % 2) ? 1.04 : 0.97;
    col[i * 3] = v * stripe * 0.95; col[i * 3 + 1] = v * stripe; col[i * 3 + 2] = v * stripe * 0.85;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = grass(); g.repeat.set(size / 9, size / 9);
  const mat = new THREE.MeshLambertMaterial({ map: g, vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// Distant Northamptonshire countryside: wooded horizon ring
export function buildHorizon(scene) {
  const W = 2048, H = 256, c = canvas(W, H), x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  for (let layer = 0; layer < 3; layer++) {
    const base = [150, 170, 195][layer], col = ['#7f8f8a', '#5f7360', '#465a3c'][layer];
    x.fillStyle = col; x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= W; i += 4) {
      const hh = base - 30 * Math.sin(i * 0.004 + layer) - 18 * Math.sin(i * 0.017 + layer * 2) - (rand() * 10) * (layer + 1) * 0.6;
      x.lineTo(i, hh);
    }
    x.lineTo(W, H); x.fill();
  }
  const t = tex(c); t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
  const geo = new THREE.CylinderGeometry(2400, 2400, 160, 64, 1, true);
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, color: 0xc9d2d4 });
  const m = new THREE.Mesh(geo, mat); m.position.y = 40; m.renderOrder = -5;
  scene.add(m);
  return m;
}
