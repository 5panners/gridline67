// Before a standing start: a camera flight down the grid, from ahead of pole to the back row, which then eases into
// the player's own view. The race holds the countdown until it is over (main.js).
import * as THREE from 'three';

const BLEND = 1.8;   // seconds to ease from the end of the flight into the player's camera
const smooth = (a) => a * a * (3 - 2 * a);

export function gridPan(track, cars) {
  // how far round the lap each car sits, measured back from the line so the grid never wraps
  // (located from the car's position: just placed, it has not stepped yet, so its own `s` is not set)
  const back = cars.map((c) => ((track.length - track.locate(c.pos.x, c.pos.z, -1, {}).s) % track.length + track.length) % track.length);
  const from = Math.min(...back) - 10, to = Math.max(...back) - 7;          // metres behind the line
  const travel = Math.max(6, Math.min(10, (to - from) / 9));                // 6 s for a short grid, 10 s at most
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), p = {};
  const m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  const at = (behind, t, h, out) => { track.pointAt(((track.length - behind) % track.length + track.length) % track.length, t, p); return out.set(p.x, p.y + h, p.z); };
  const w = Math.min(1, track.half / 7.5);   // narrower road, tighter sweep
  let time = 0;
  return {
    duration: travel + BLEND,
    get time() { return time; },
    // call after the camera rig has placed `cam` in the player's view; false once the flight is over
    update(dt, cam) {
      time += dt;
      if (time >= travel + BLEND) return false;
      const k = Math.min(1, time / travel), d = from + (to - from) * (0.15 * smooth(k) + 0.85 * k);
      at(d, w * (6 - 11.5 * smooth(k)), 2.5 - 0.6 * smooth(k), eye);   // drifting across the road, a little lower at the back
      at(d + 11, 0, 0.45, aim);
      q.setFromRotationMatrix(m.lookAt(eye, aim, UP));
      const b = smooth(Math.max(0, (time - travel) / BLEND));
      pos.copy(eye).lerp(cam.position, b);
      cam.position.copy(pos); cam.quaternion.copy(q.slerp(cam.quaternion, b));
      cam.fov = 48 + (cam.fov - 48) * b; cam.updateProjectionMatrix();
      return true;
    },
  };
}
