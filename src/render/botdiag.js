// Bot diagnostics overlay: what the selected AI driver is "thinking", drawn onto the track in the style of a
// self-driving car's visualisation.
//   - planned path: the line it will follow for the next few seconds, coloured by its speed plan
//     (green = speeding up, blue = holding speed, amber/red = slowing / braking zone)
//   - steering target: the pure-pursuit point it is aiming at, with a line from the car to it
//   - corridor: the lane edges it refuses to cross because of cars alongside
//   - the other cars it is reacting to, boxed by how (following, passing, side by side, just watching)
//   - a ring under the selected car
import * as THREE from 'three';

const N = 120;                       // path samples
const SN = 40;                       // stopping-bar samples
const KIND_COL = { following: 0xff4d3d, passing: 0x3dd6ff, alongside: 0xffc23d, watching: 0x9aa3a8 };

function textSprite() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 72;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false }));   // constant size on screen
  s.renderOrder = 12; s.userData = { c, t, txt: '' }; s.visible = false; s.center.set(0.5, 0);
  return s;
}
function setSprite(s, txt, col) {
  if (s.userData.txt === txt + col) return; s.userData.txt = txt + col;
  const { c, t } = s.userData, g = c.getContext('2d');
  g.clearRect(0, 0, 256, 72);
  g.font = '700 34px Oswald, "Arial Narrow", sans-serif'; const w = Math.min(248, g.measureText(txt).width + 26);
  g.fillStyle = 'rgba(8,14,20,0.78)'; g.beginPath(); g.roundRect((256 - w) / 2, 4, w, 48, 10); g.fill();
  g.fillStyle = col; g.fillRect((256 - w) / 2, 4, 6, 48);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 128 + 3, 29);
  g.fillStyle = 'rgba(8,14,20,0.78)'; g.beginPath(); g.moveTo(118, 52); g.lineTo(138, 52); g.lineTo(128, 68); g.fill();
  t.needsUpdate = true;
}

export class BotDiagOverlay {
  constructor(scene) {
    this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    const additive = (o) => Object.assign({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }, o);
    // planned path ribbon
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const idx = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setIndex(idx);
    this.path = new THREE.Mesh(g, new THREE.MeshBasicMaterial(additive({ vertexColors: true, side: THREE.DoubleSide })));
    this.path.frustumCulled = false; this.path.renderOrder = 10; this.group.add(this.path);
    // the plain racing line (no bias, no overtaking), thin and white: shows how far the plan has moved off it
    this.line = this.makeLine(N, 0xffffff, 0.35); this.group.add(this.line);
    // corridor edges (cars alongside)
    this.edgeL = this.makeLine(24, 0xffc23d, 0.95); this.edgeR = this.makeLine(24, 0xffc23d, 0.95); this.group.add(this.edgeL, this.edgeR);
    // steering target
    this.aim = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 28), new THREE.MeshBasicMaterial(additive({ color: 0xffffff, side: THREE.DoubleSide })));
    this.aim.rotation.x = -Math.PI / 2; this.aim.renderOrder = 11; this.group.add(this.aim);
    this.aimDot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), this.aim.material); this.aimDot.rotation.x = -Math.PI / 2; this.group.add(this.aimDot);
    this.aimLine = this.makeLine(2, 0xffffff, 0.8); this.group.add(this.aimLine);
    // ring under the selected car
    this.sel = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.55, 48), new THREE.MeshBasicMaterial(additive({ color: 0x3dd6ff, side: THREE.DoubleSide, opacity: 0.9 })));
    this.sel.rotation.x = -Math.PI / 2; this.sel.renderOrder = 11; this.group.add(this.sel);
    // boxes round the cars it is reacting to
    this.boxes = [];
    for (let i = 0; i < 12; i++) {
      const b = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false }));
      b.frustumCulled = false; b.renderOrder = 12; b.visible = false; this.group.add(b);
      const t = textSprite(); t.scale.set(0.1, 0.028, 1); this.group.add(t);
      this.boxes.push({ b, t });
    }
    // stopping-distance check: a bar along its lane from the car out to the distance it needs to get down to the slower
    // car's speed (magenta = room to spare, red = it is braking because of it, amber = check switched off and short),
    // with a cross-bar where it would be down to speed and a label
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SN * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const si = []; for (let i = 0; i < SN - 1; i++) { const a = i * 2; si.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } sg.setIndex(si);
    this.stop = new THREE.Mesh(sg, new THREE.MeshBasicMaterial(additive({ color: 0xff00c8, opacity: 0.75, side: THREE.DoubleSide })));
    this.stop.frustumCulled = false; this.stop.renderOrder = 11; this.group.add(this.stop);
    this.stopEnd = this.makeLine(2, 0xffffff, 1); this.stopEnd.material.depthTest = false; this.group.add(this.stopEnd);
    this.stopTag = textSprite(); this.stopTag.scale.set(0.12, 0.034, 1); this.group.add(this.stopTag);
    this._p = {}; this._f = {};
  }
  makeLine(n, col, op) {
    const l = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)),
      new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false }));
    l.frustumCulled = false; l.renderOrder = 11; return l;
  }
  hide() { this.group.visible = false; }

  /** driver: the AIDriver; units: 'mph' | 'kmh' */
  update(driver, world, units, camPos) {
    const D = driver && driver.diag; if (!D) { this.group.visible = false; return; }
    this.group.visible = true;
    const car = driver.car, tr = driver.track, v = Math.max(0, car.vfw || 0);
    const H = 0.06, p = this._p, f = this._f;
    // --- planned path: from the car out to ~5 s ahead (at least 80 m)
    const span = Math.max(80, Math.min(320, v * 5)), ds = span / (N - 1);
    const pos = this.path.geometry.attributes.position.array, col = this.path.geometry.attributes.color.array, lp = this.line.geometry.attributes.position.array;
    const bias = driver.lineBias, ot = D.retire ? 0 : (D.overtake || 0);
    let prevV = driver.targetSpeed(car.s);
    const lim = tr.half - 1.1;
    for (let i = 0; i < N; i++) {
      const s = tr.wrapS(car.s + i * ds), u = i / (N - 1);
      // the plan fades from where the car is now onto the line it is heading for
      const tNow = car.t, tPlan = Math.max(-lim, Math.min(lim, tr.lineOffset(s) + bias + ot));
      const w = Math.min(1, (i * ds) / Math.max(8, D.Ld || 10)), t = tNow + (tPlan - tNow) * (w * w * (3 - 2 * w));
      const fr = tr.frameAt(s, f), half = 0.8 * (1 - u * 0.45);
      for (let k = 0; k < 2; k++) {
        const tt = t + (k ? half : -half), x = fr.x + fr.rx * tt, z = fr.z + fr.rz * tt, y = tr.heightAtST(s, tt, x, z) + H;
        pos.set([x, y, z], (i * 2 + k) * 3);
      }
      const rl = tr.lineOffset(s), xl = fr.x + fr.rx * rl, zl = fr.z + fr.rz * rl; lp.set([xl, tr.heightAtST(s, rl, xl, zl) + H * 0.5, zl], i * 3);
      // colour from the speed plan's slope
      const vt = driver.targetSpeed(s), dv = (vt - prevV) / ds; prevV = vt;
      let r, g, b;
      if (dv < -0.08) { const k = Math.min(1, (-dv - 0.08) / 0.5); r = 1; g = 0.75 - 0.55 * k; b = 0.15; }
      else if (dv > 0.05) { r = 0.2; g = 1; b = 0.45; }
      else { r = 0.2; g = 0.65; b = 1; }
      const a = 0.62 * (1 - u * 0.75);
      for (let k = 0; k < 2; k++) col.set([r, g, b, a], (i * 2 + k) * 4);
    }
    this.path.geometry.attributes.position.needsUpdate = true; this.path.geometry.attributes.color.needsUpdate = true;
    this.line.geometry.attributes.position.needsUpdate = true;
    // --- stopping-distance check
    const S = D.stop;
    if (S && S.need > 0.5) {
      const col = S.limiting ? 0xff3b2f : !S.on && S.need > S.ds ? 0xffc23d : 0xff00c8;
      this.stop.material.color.setHex(col); this.stopEnd.material.color.setHex(col);
      const sp = this.stop.geometry.attributes.position.array, len = Math.min(S.need, 160), tt0 = car.t;
      for (let i = 0; i < SN; i++) {
        const s = tr.wrapS(car.s + 2.5 + (len - 2.5) * i / (SN - 1)), fr = tr.frameAt(s, f);
        for (let k = 0; k < 2; k++) { const tt = tt0 + (k ? 0.18 : -0.18), x = fr.x + fr.rx * tt, z = fr.z + fr.rz * tt; sp.set([x, tr.heightAtST(s, tt, x, z) + H * 2, z], (i * 2 + k) * 3); }
      }
      this.stop.geometry.attributes.position.needsUpdate = true;
      const se = tr.wrapS(car.s + len), fe = tr.frameAt(se, f), ea = this.stopEnd.geometry.attributes.position.array;
      for (let k = 0; k < 2; k++) { const tt = tt0 + (k ? 1.1 : -1.1), x = fe.x + fe.rx * tt, z = fe.z + fe.rz * tt; ea.set([x, tr.heightAtST(se, tt, x, z) + 0.12, z], k * 3); }
      this.stopEnd.geometry.attributes.position.needsUpdate = true;
      setSprite(this.stopTag, `STOP ${Math.round(S.need)} m · GAP ${Math.round(S.ds)} m`, '#' + col.toString(16).padStart(6, '0'));
      tr.pointAt(se, tt0, p); this.stopTag.position.set(p.x, p.y + 0.4, p.z);
      this.stop.visible = this.stopEnd.visible = this.stopTag.visible = true;
    } else this.stop.visible = this.stopEnd.visible = this.stopTag.visible = false;
    // --- corridor edges
    const edge = (L, tEdge) => {
      if (!(Math.abs(tEdge) < 50)) { L.visible = false; return; }
      L.visible = true; const a = L.geometry.attributes.position.array;
      for (let i = 0; i < 24; i++) { const s = tr.wrapS(car.s - 8 + i * 1.2), fr = tr.frameAt(s, f), x = fr.x + fr.rx * tEdge, z = fr.z + fr.rz * tEdge; a.set([x, tr.heightAtST(s, tEdge, x, z) + 0.35, z], i * 3); }
      L.geometry.attributes.position.needsUpdate = true;
    };
    edge(this.edgeL, D.lo); edge(this.edgeR, D.hi);
    // --- steering target
    const showAim = !!D.p;
    this.aim.visible = this.aimDot.visible = this.aimLine.visible = showAim;
    if (showAim) {
      this.aim.position.set(D.p.x, D.p.y + H * 1.5, D.p.z); this.aimDot.position.copy(this.aim.position);
      const a = this.aimLine.geometry.attributes.position.array; a.set([car.pos.x, car.pos.y + 0.2, car.pos.z, D.p.x, D.p.y + 0.1, D.p.z]);
      this.aimLine.geometry.attributes.position.needsUpdate = true;
    }
    // --- selected car ring
    tr.pointAt(car.s, car.t, p); this.sel.position.set(car.pos.x, p.y + H, car.pos.z);
    // --- cars it is reacting to
    let n = 0;
    for (const r of D.rel || []) {
      if (n >= this.boxes.length) break;
      const o = r.car;
      if (camPos && (o.pos.x - camPos.x) ** 2 + (o.pos.z - camPos.z) ** 2 < 36) continue;   // right by the camera: the box would smear across the screen
      const { b, t } = this.boxes[n++], q = o.q;
      const fx = 1 - 2 * (q.y * q.y + q.z * q.z), fz = 2 * (q.x * q.z - q.w * q.y), hl = 2.2, hw = 1.05, rx = -fz, rz = fx;
      tr.pointAt(o.s, o.t, p); const y = p.y + 0.12;
      b.geometry.attributes.position.array.set([
        o.pos.x + fx * hl + rx * hw, y, o.pos.z + fz * hl + rz * hw, o.pos.x + fx * hl - rx * hw, y, o.pos.z + fz * hl - rz * hw,
        o.pos.x - fx * hl - rx * hw, y, o.pos.z - fz * hl - rz * hw, o.pos.x - fx * hl + rx * hw, y, o.pos.z - fz * hl + rz * hw]);
      b.geometry.attributes.position.needsUpdate = true;
      const c = KIND_COL[r.kind] || 0xffffff; b.material.color.setHex(c); b.material.opacity = r.kind === 'watching' ? 0.5 : 1; b.visible = true;
      if (r.kind !== 'watching') {
        setSprite(t, r.kind === 'passing' ? `PASS ${r.side > 0 ? 'RIGHT' : 'LEFT'}` : r.kind.toUpperCase(), '#' + c.toString(16).padStart(6, '0'));
        t.position.set(o.pos.x, o.pos.y + 1.45, o.pos.z); t.visible = true;
      } else t.visible = false;
    }
    for (let i = n; i < this.boxes.length; i++) { this.boxes[i].b.visible = false; this.boxes[i].t.visible = false; }
  }
}
