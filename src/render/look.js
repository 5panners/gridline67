// The picture as a whole: colour response, haze, and the two surfaces that fill most of the screen (tarmac and grass).
// Everything here is done inside the ordinary materials, so there is no post-processing pass to pay for.
import * as THREE from 'three';
import { canvas, tex } from './textures.js';

// Haze colour (linear light): the same as the bottom of the painted sky, so far hills and trees melt into it
/** Low quality: the surfaces without their second layer of detail */
let lite = false; export const setLite = (v) => { lite = v; };
export const HAZE = new THREE.Color().setRGB(0.52, 0.62, 0.72, THREE.LinearSRGBColorSpace);

const C = THREE.ShaderChunk;
// three.js mixes fog in after the colour response, which turns distant things grey: do it before, in linear light
C.tonemapping_fragment = C.fog_fragment.replaceAll('fogFactor', 'hazeF') + '\n' + C.tonemapping_fragment; C.fog_fragment = '';
// Colour response of a 1960s reversal film: soft shoulder, slightly lifted warm shadows, greens held back
C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(vec3(0.0), mix(vec3(l), color, 0.90));
  color = (color * (2.51 * color * 0.72 + 0.10)) / (color * (2.43 * color * 0.72 + 0.62) + 0.13);
  return saturate(color * vec3(1.012, 1.0, 0.972) + vec3(0.0022, 0.0020, 0.0024));
}`);

// ---------------------------------------------------------------- noise shared by the surfaces (tiles every 256 px)
let noise = null;
export function noiseTex() {
  if (noise) return noise;
  const N = 256, out = new Float32Array(N * N * 2); let seed = 77; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let ch = 0; ch < 2; ch++) for (const [f, a] of [[4, 0.4], [9, 0.27], [21, 0.18], [48, 0.15]]) {
    const g = Array.from({ length: f * f }, rnd);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N * f, v = y / N * f, i = u | 0, j = v | 0, s = (t) => t * t * (3 - 2 * t), p = s(u - i), q = s(v - j), i1 = (i + 1) % f, j1 = (j + 1) % f;
      out[(y * N + x) * 2 + ch] += a * ((g[j * f + i] * (1 - p) + g[j * f + i1] * p) * (1 - q) + (g[j1 * f + i] * (1 - p) + g[j1 * f + i1] * p) * q);
    }
  }
  const d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { for (let c = 0; c < 2; c++) d[i * 4 + c] = Math.max(0, Math.min(255, (out[i * 2 + c] - 0.5) * 2.1 * 128 + 128)); d[i * 4 + 3] = 255; }
  noise = new THREE.DataTexture(d, N, N); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true; noise.anisotropy = 1; noise.needsUpdate = true;
  return noise;
}

function patch(m, key, uniforms, pars, map, extra = {}) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNoise: { value: noiseTex() } }, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform sampler2D uNoise; ${pars}`).replace('#include <map_fragment>', map);
    for (const k in extra) sh.fragmentShader = sh.fragmentShader.replace(k, extra[k]);
  };
  const k = key + (lite ? '-lite' : ''); if (lite) m.defines = { ...m.defines, LITE: 1 }; m.customProgramCacheKey = () => k; return m;
}

/** Grass that never shows its tile: two scales of the blades, patches of clover and dry stalks, and wind-bleached tops */
export function grassMaterial(map, { rough = 1 } = {}) {
  return patch(new THREE.MeshLambertMaterial({ map, vertexColors: true }), 'grass', { uRough: { value: rough } }, 'uniform float uRough;', `
    vec2 gp = vWp.xz; float gd = length(vWp - cameraPosition);
    vec3 g1 = texture2D(map, vMapUv).rgb;
    #ifdef LITE
    vec3 g2 = g1;
    #else
    vec3 g2 = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.21).rgb;
    #endif
    vec2 nA = texture2D(uNoise, gp / 310.0).rg, nB = texture2D(uNoise, gp / 37.0).rg;
    vec3 g = mix(g1, g2, clamp(0.25 + gd * 0.012, 0.25, 0.7));
    float dry = smoothstep(0.42, 0.85, nA.r * 0.55 + nB.r * 0.45), lush = smoothstep(0.5, 0.9, nA.g * 0.5 + nB.g * 0.5);
    g = mix(g, g * vec3(1.42, 1.12, 1.05), dry * 0.75 * uRough); g = mix(g, g * vec3(0.72, 0.88, 0.8), lush * 0.6);
    float gl = dot(g, vec3(0.3, 0.6, 0.1)); g = mix(vec3(gl), g, 0.74);
    diffuseColor.rgb *= g * (0.82 + 0.36 * nB.g);`);
}

/** Tarmac: aggregate up close, laid in two widths with a joint, stained and patched, dusty at the edges, and with the
 *  pale sheen every road takes on when you look along it */
export function tarmacMaterial(map, half) {
  return patch(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9, metalness: 0 }), 'tarmac', { uHalf: { value: half }, uSky: { value: HAZE } }, 'uniform float uHalf; uniform vec3 uSky; float tmRough = 0.0;', `
    float rt = vMapUv.x * 7.5, rs = vMapUv.y * 7.5, rd = length(vWp - cameraPosition);
    vec3 a1 = texture2D(map, vMapUv).rgb;
    vec3 a = a1;
    #ifndef LITE
    vec2 du = dFdx(vMapUv).yx * 2.7, dv = dFdy(vMapUv).yx * 2.7;
    if (rd < 14.0) a = mix(a1 * textureGrad(map, vMapUv.yx * 2.7 + 0.31, du, dv).rgb / 0.072, a1, 0.35 + 0.65 * rd / 14.0);   // finer stones close to
    #endif
    a = mix(a, vec3(0.071, 0.070, 0.067), clamp(rd * 0.006, 0.0, 0.45));
    vec2 n1 = texture2D(uNoise, vec2(rt / 16.0, rs / 85.0)).rg, n2 = texture2D(uNoise, vec2(rt / 5.0, rs / 9.0)).rg;
    a *= 0.80 + 0.40 * n1.r; a *= vec3(0.965, 0.99, 1.02); a = mix(a, a * 1.28, smoothstep(0.55, 0.8, n2.r) * 0.35);
    float px = fwidth(rt); float seam = smoothstep(0.035 + px, 0.0, abs(rt + 0.12 * (n2.g - 0.5) - 0.9)) * 0.045 / (0.045 + px);
    a *= 1.0 - 0.26 * seam;
    float ed = uHalf - abs(rt) - 0.5 * n2.g; float dust = smoothstep(0.9, -0.1, ed);
    a = mix(a, vec3(0.115, 0.098, 0.072), dust * 0.55);
    tmRough = n2.r; diffuseColor.rgb *= a;`, {
    '#include <roughnessmap_fragment>': 'float roughnessFactor = roughness - 0.16 * tmRough;',
    '#include <opaque_fragment>': `float gz = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0); outgoingLight += uSky * 0.17 * pow(gz, 7.0) * (0.75 + 0.5 * tmRough);
    #include <opaque_fragment>`,
  });
}

/** soft darkening of the ground under hedges, walls and stands is painted in the geometry; this is a tuft of grass */
export function tuftTexture() {
  const W = 256, H = 128, c = canvas(W, H), x = c.getContext('2d'); let seed = 991; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.fillStyle = 'rgba(92,112,52,0)'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 190; i++) {
    const cx = 14 + r() * (W - 28), h = (0.35 + 0.65 * r()) * H * (1 - 0.35 * Math.abs(cx / W * 2 - 1)), lean = (r() - 0.5) * 46, w = 2.2 + r() * 2.6, dry = r();
    const g = x.createLinearGradient(0, H, 0, H - h), top = dry > 0.8 ? [168, 158, 104] : [94 + r() * 34, 118 + r() * 30, 58 + r() * 20];
    g.addColorStop(0, `rgb(${top.map((v) => v * 0.5 | 0)})`); g.addColorStop(0.6, `rgb(${top.map((v) => v * 0.85 | 0)})`); g.addColorStop(1, `rgb(${top.map((v) => v | 0)})`);
    x.fillStyle = g; x.beginPath(); x.moveTo(cx - w, H); x.quadraticCurveTo(cx - w / 2, H - h * 0.6, cx + lean, H - h); x.quadraticCurveTo(cx + w / 2 + lean * 0.1, H - h * 0.55, cx + w, H); x.fill();
  }
  return tex(c, { aniso: 4 });
}
