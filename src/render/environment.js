// Sky, sun, fog, terrain ground and distant horizon.
import * as THREE from 'three';
import { canvas, tex, grass, rand } from './textures.js';
import { HAZE, grassMaterial } from './look.js';
import skyUrl from '../assets/sky.webp';

let skyT = null, skyReady = null;
/** resolves when the picture has been decoded */
export const loadSky = () => { skyTexture(); return skyReady; };
export function skyTexture() {
  if (skyT) return skyT;
  const img = new Image(); skyT = new THREE.Texture(img); skyT.colorSpace = THREE.SRGBColorSpace; skyT.wrapS = THREE.RepeatWrapping; skyT.minFilter = THREE.LinearFilter; skyT.generateMipmaps = false;
  skyReady = new Promise((ok) => { img.onload = img.onerror = () => { skyT.needsUpdate = true; ok(); }; }); img.src = skyUrl; return skyT;
}
export const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }';
export const SKY_FRAG = `varying vec3 vDir; uniform sampler2D map; uniform vec3 sunDir; uniform vec3 haze;
  vec3 skyColour(vec3 d){
    float el = asin(clamp(d.y, 0.0, 1.0)), se = asin(sunDir.y), be = 0.8901;                  // 51 degrees: the sun in the picture
    el = el < se ? el * be / se : 1.5708 - (1.5708 - el) * (1.5708 - be) / (1.5708 - se);
    float az = atan(sunDir.x * d.z - sunDir.z * d.x, dot(d.xz, sunDir.xz)) / 6.28318;
    vec3 c = textureLod(map, vec2(az, clamp(pow(el / 1.5708, 0.7407), 0.0005, 0.9995)), 0.0).rgb * 1.45;
    return mix(c, haze, smoothstep(0.05, -0.01, d.y));
  }`;

export function buildSky(scene, def) {
  const sunEl = def.sun.elevation * Math.PI / 180, sunAz = def.sun.azimuth * Math.PI / 180;
  const sunDir = new THREE.Vector3(Math.cos(sunEl) * Math.sin(sunAz), Math.sin(sunEl), -Math.cos(sunEl) * Math.cos(sunAz)).normalize();
  // the sky is a picture of ray-marched cumulus (tools/sky/bake.py), turned so that its sun stands where ours does
  const geo = new THREE.SphereGeometry(5000, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { map: { value: skyTexture() }, sunDir: { value: sunDir }, haze: { value: HAZE } }, vertexShader: SKY_VERT,
    fragmentShader: `${SKY_FRAG}
      void main(){ vec3 d = normalize(vDir); gl_FragColor = vec4(skyColour(d), 1.0);
        float sd = max(dot(d, sunDir), 0.0); gl_FragColor.rgb += vec3(1.0,0.93,0.8) * (smoothstep(0.99985, 0.99996, sd) * 30.0 + pow(sd, 700.0) * 1.6);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat); sky.renderOrder = 2;   // last of the solid things: only where nothing covers it
  sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.FogExp2(HAZE, def.scenery === 'ardennes' ? 0.00032 : 0.00042);
  const hemi = new THREE.HemisphereLight(0xc6d8ee, 0x6b7050, def.scenery === 'ardennes' ? 1.25 : 1.0); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffedd2, 3.15);
  sun.position.copy(sunDir).multiplyScalar(400);
  sun.castShadow = true;
  if (def.scenery === 'ardennes') sun.shadow.intensity = 0.8;   // light filters through the spruces
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 10; sc.far = 900;
  scene.add(sun); scene.add(sun.target);
  // the shadow map covers a square that leads the car in the direction of view, moved in whole texels so that the edges
  // of shadows stand still
  const X = new THREE.Vector3(0, 1, 0).cross(sunDir).normalize(), Y = new THREE.Vector3().crossVectors(sunDir, X), c = new THREE.Vector3(), v = new THREE.Vector3();
  return { sky, sun, sunDir, mat, update(t, focus, camera) {
    sky.position.copy(camera.position); c.copy(focus); camera.getWorldDirection(v); v.y = 0; if (v.lengthSq() > 1e-4) c.addScaledVector(v.normalize(), 32);
    const w = 120 / sun.shadow.mapSize.x, a = c.dot(X), b = c.dot(Y); c.addScaledVector(X, Math.round(a / w) * w - a).addScaledVector(Y, Math.round(b / w) * w - b);
    sun.position.copy(c).addScaledVector(sunDir, 400); sun.target.position.copy(c); } };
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
  const mat = grassMaterial(g);
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.renderOrder = 1;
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
