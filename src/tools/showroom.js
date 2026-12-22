// Showroom: orbit viewer for the high-detail car model (dist/showroom.html). Not part of the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import glb from '../assets/esferair-312-67.glb';

const $ = (id) => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1b1d21); scene.fog = new THREE.Fog(0x1b1d21, 9, 22);
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.62;
const sun = new THREE.DirectionalLight(0xfff4e6, 2.0); sun.position.set(2.5, 5, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6 }); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.01; sun.shadow.radius = 4; scene.add(sun);
const rim = new THREE.DirectionalLight(0xbfd4ff, 0.9); rim.position.set(-4, 2, -3); scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ color: 0x26282d, roughness: 0.95, metalness: 0, envMapIntensity: 0.25 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 60);
const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * 0.53; ctl.minDistance = 0.25; ctl.maxDistance = 11;

// position, target, field of view, driver shown
const VIEWS = {
  front34: [[3.3, 1.55, 3.9], [0, 0.34, 0], 30, true],
  side: [[7.4, 0.75, 0], [0, 0.36, -0.05], 25, true],
  front: [[0, 0.8, 6.2], [0, 0.4, 0], 22, true],
  rear34: [[-2.9, 1.7, -3.7], [0, 0.34, -0.3], 30, true],
  top: [[0.01, 7.6, 0], [0, 0, 0], 27, true],
  cockpit: [[0.55, 1.45, -0.55], [-0.01, 0.46, 0.09], 37, false],
  eye: [[0, 0.83, -0.20], [0, 0.56, 0.42], 68, false],
  engine: [[1.5, 1.25, -1.75], [0, 0.46, -0.85], 32, true],
  wheel: [[1.95, 0.55, 1.85], [0.73, 0.29, 1.2], 26, true],
};
let car = null, driver = null, gloves = null, turn = false, wantDriver = true, current = 'front34';
function setView(name) {
  current = name; const [p, t, fov, drv] = VIEWS[name];
  cam.position.set(...p); ctl.target.set(...t); cam.fov = fov; cam.updateProjectionMatrix();
  setDriver(drv);
  turn = false; $('turn').classList.remove('on'); if (car) { car.rotation.y = 0; renderer.shadowMap.needsUpdate = true; }
  for (const b of document.querySelectorAll('[data-view]')) b.classList.toggle('on', b.dataset.view === name);
  ctl.update();
}
function setDriver(on) {
  wantDriver = on; if (driver) driver.visible = on; if (gloves) gloves.visible = on; $('driver').classList.toggle('on', on); renderer.shadowMap.needsUpdate = true;
}
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => setView(b.dataset.view);
$('driver').onclick = () => setDriver(!wantDriver);
$('turn').onclick = () => { turn = !turn; $('turn').classList.toggle('on', turn); };
$('wire').onclick = () => {
  const on = $('wire').classList.toggle('on');
  car?.traverse((o) => { if (o.isMesh) o.material.wireframe = on; });
};

// textures as <img> rather than fetched blobs: a strict page policy can block fetch() of blob: URLs
const bitmap = window.createImageBitmap; window.createImageBitmap = undefined;
new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (g) => {
  car = g.scene; scene.add(car);
  let tris = 0, meshes = 0; const mats = new Set();
  car.traverse((o) => {
    if (o.name === 'F312_DriverGroup') driver = o;
    if (o.name === 'F312_Gloves') gloves = o;
    if (!o.isMesh) return;
    meshes++; mats.add(o.material); tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    o.castShadow = o.material.name !== 'glass'; o.receiveShadow = true;
    for (const k of ['map', 'normalMap']) if (o.material[k]) o.material[k].anisotropy = renderer.capabilities.getMaxAnisotropy();
  });
  $('stats').textContent = `${Math.round(tris).toLocaleString()} triangles · ${mats.size} materials · ${(glb.byteLength / 1048576).toFixed(2)} MB .glb`;
  window.__stats = { tris, meshes, mats: mats.size };
  setView(current); window.__car = car; window.__ready = true;
}, (e) => { $('stats').textContent = 'Could not load the model: ' + e.message; });
window.createImageBitmap = bitmap;

const size = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', size); size(); setView('front34');
window.__view = setView;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (turn && car) { car.rotation.y += dt * 0.35; renderer.shadowMap.needsUpdate = true; }
  ctl.update(); renderer.render(scene, cam);
});
