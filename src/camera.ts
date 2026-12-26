import * as THREE from 'three';
import type { createTruck } from './truck';

export type View = 'chase' | 'hood' | 'driver';
export const VIEWS: View[] = ['chase', 'hood', 'driver'];
export const VIEW_LABELS = { chase: 'Chase', hood: 'Bonnet', driver: 'Driver' };
const { clamp, damp } = THREE.MathUtils;

export function createCameraRig(camera: THREE.PerspectiveCamera, truck: ReturnType<typeof createTruck>,
  ground: (x: number, z: number) => number, initial: View = 'chase') {
  const { motion, mesh, sprung } = truck;
  const heading = new THREE.Vector3(1, 0, 0);
  const desired = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const point = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const orientation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const orbit = { azimuth: 0, elevation: 0.19, zoom: 1 };
  let view = initial;
  let previous = '';
  let bounce = 0;
  let lastFov = 0;

  function lens(fov: number, near: number) {
    if (lastFov === fov && camera.near === near) return;
    camera.fov = lastFov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
  }

  // Pull the line of sight above dune crests as well as the camera itself.
  function clearGround(pos: THREE.Vector3, center: THREE.Vector3) {
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      point.lerpVectors(center, pos, t);
      const floor = ground(point.x, point.z) + 0.23 + t * 0.33;
      if (point.y < floor) pos.y += (floor - point.y) / t;
    }
  }

  // Keep the framing and the player's zoom when a phone rotates.
  const fit = () => clamp(7.78 / camera.aspect, 7.5, 34);
  function orbitBy(dx: number, dy: number, zoom = 0) {
    orbit.azimuth += dx;
    orbit.elevation = clamp(orbit.elevation + dy, -0.21, 1.48);
    orbit.zoom = clamp(orbit.zoom * Math.exp(zoom), 3.35 / fit(), 38 / fit());
  }
  function framePhoto() {
    heading.set(1, 0, 0).applyQuaternion(mesh.quaternion);
    orbit.azimuth = Math.atan2(heading.z, heading.x) + 0.87;
    orbit.zoom = 1;
    orbit.elevation = 0.18;
  }
  function update(dt: number, photo: boolean) {
    const current = photo ? 'photo' : view;
    const cut = previous !== current;
    previous = current;
    const smooth = (rate: number) => cut ? 1 : 1 - Math.exp(-rate * dt);
    if (photo) {
      lens(43, 0.052);
      aim.copy(mesh.position).y += 0.12;
      const distance = clamp(fit() * orbit.zoom, 3.35, 38);
      const r = Math.cos(orbit.elevation) * distance;
      camera.position.set(Math.cos(orbit.azimuth) * r, Math.sin(orbit.elevation) * distance, Math.sin(orbit.azimuth) * r).add(aim);
      clearGround(camera.position, aim);
      camera.lookAt(aim);
      return;
    }
    bounce = damp(bounce, motion.impact, 12, dt);
    if (view === 'chase') {
      lens(57, 0.1);
      const fwd = point.set(1, 0, 0).applyQuaternion(mesh.quaternion).setY(0);
      if (fwd.lengthSq() > 0.01) heading.lerp(fwd.normalize(), smooth(4.5)).normalize();
      const speed = Math.min(1, Math.abs(motion.speed) / 22);
      const distance = 8.25 + 1.06 * speed + clamp(motion.acceleration * 0.069, -0.38, 0.51);
      desired.copy(mesh.position).addScaledVector(heading, -distance + motion.speed * 0.156);
      desired.y += 2.67 + 0.59 * speed - bounce * 0.14;
      camera.position.lerp(desired, smooth(6.7));
      desired.copy(mesh.position).addScaledVector(heading, 1.18 + speed * 1.54);
      desired.y += 0.98;
      aim.lerp(desired, smooth(10));
      clearGround(camera.position, aim);
      camera.lookAt(aim);
      return;
    }
    const inside = view === 'driver';
    lens(inside ? 78 : 72, 0.034);
    // Reference the sprung shell so the view, dashboard and steering column
    // all move together even on a steep cross-slope.
    if (inside) point.set(-0.138, (truck.racing ? 1.546 : 1.643) - bounce * 0.019, -0.357);
    else point.set(0.95, 1.73 - bounce * 0.028, 0);
    camera.position.copy(truck.visualBody.localToWorld(point));
    sprung.getWorldQuaternion(orientation);
    rotation.setFromEuler(euler.set(inside ? -0.108 : -0.1, -Math.PI / 2, 0, 'YXZ'));
    camera.quaternion.slerp(orientation.multiply(rotation), smooth(inside ? 27 : 14));
  }

  return {
    update, framePhoto, orbitBy,
    view: () => view,
    cycle() { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; return VIEW_LABELS[view]; },
  };
}
