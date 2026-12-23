// Studio viewer for car models: the car alone, white cyclorama, camera presets for reference matching.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildBuiltCar, BUILT, loadBuiltCars } from '../render/builtcar.js';
import ferrari312 from '../data/cars/ferrari312.js';
import bt24 from '../data/cars/bt24.js';

const q = new URLSearchParams(location.search);
const W = +q.get('w') || 866, H = +q.get('h') || 402;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.setPixelRatio(1); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.style.margin = '0'; document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xffffff);
const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = env;
scene.add(new THREE.HemisphereLight(0xffffff, 0xdddddd, 0.25));
const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(3, 8, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); sun.shadow.radius = 6; scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const def = q.get('car') === 'bt24' ? bt24 : ferrari312, FER = BUILT[def.model];
const livery = Object.assign({}, def.livery, { number: q.get('n') || '18' });
loadBuiltCars().then(() => {
const F = buildBuiltCar(def, livery, true, env);
const car = new THREE.Group(); car.add(F.src); scene.add(car);
if (q.get('driver') !== '1') { F.head.visible = false; F.src.traverse(o => { if (o.isMesh && o.material && /overalls|skin|glove/.test(o.material.name)) o.visible = false; }); for (const w of F.wrists) w.visible = false; }
const hubs = { FL: [def.trackF / 2, FER.rF, FER.zF], FR: [-def.trackF / 2, FER.rF, FER.zF], RL: [def.trackR / 2, FER.rR, FER.zF - def.wheelbase], RR: [-def.trackR / 2, FER.rR, FER.zF - def.wheelbase] };
for (const c in F.wheels) { const g = new THREE.Group(); g.position.set(...hubs[c]); g.add(F.wheels[c].spin, F.wheels[c].fixed); car.add(g); }
car.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity *= +(q.get('env') || 0.45); } });
// stats
let tris = 0; car.traverse(o => { if (o.isMesh && o.visible) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
window.__stats = { tris: Math.round(tris) }; window.__car = car;
// camera: azimuth from the nose toward the car's left (deg), elevation (deg), distance, fov, target
const az = (+q.get('az') || 55) * Math.PI / 180, el = (+q.get('el') || 24) * Math.PI / 180, dist = +q.get('d') || 14, fov = +q.get('fov') || 19;
const tz = q.get('tz') !== null ? +q.get('tz') : 0.0, ty = q.get('ty') !== null ? +q.get('ty') : 0.35;
const cam = new THREE.PerspectiveCamera(fov, W / H, 0.1, 100);
cam.position.set(Math.sin(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, tz + Math.cos(az) * Math.cos(el) * dist);
cam.lookAt(0, ty, tz);
if (q.get('ortho')) { const s = +q.get('ortho'); const oc = new THREE.OrthographicCamera(-s * W / H, s * W / H, s, -s, 0.1, 100); oc.position.copy(cam.position); oc.lookAt(0, ty, tz); renderer.render(scene, oc); }
else renderer.render(scene, cam);
window.__done = true;
});
