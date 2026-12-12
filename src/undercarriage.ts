import * as THREE from 'three';
import { Parts } from './geometry';
import type { createTruck } from './truck';

export function undercarriage(truck: ReturnType<typeof createTruck>) {
  const frame = new Parts();
  const black = 0x252528, steel = 0x545353;
  for (const sign of [-1, 1]) {
    frame.box(black, [3.95, 0.162, 0.105], [0, -0.472, sign * 0.527]);
    frame.box(steel, [0.105, 0.089, 1.24], [1.01 * sign, -0.487, 0]);
    frame.rod(black, [1.44, -0.526, sign * 0.48], [1.29, -0.578, sign * 0.681], 0.045);
  }
  frame.box(0x444344, [0.86, 0.074, 1.1], [1.346, -0.582, 0]);
  frame.box(0x595858, [0.505, 0.067, 1.1], [1.964, -0.49, 0], 0.372);
  frame.rod(0x373638, [-1.4, -0.499, 0], [1.27, -0.52, 0], 0.059);
  truck.mesh.add(frame.mesh('ladder-frame'));

  const axles = [1.4, -1.4].map((x) => {
    const assembly = new Parts();
    assembly.rod(black, [0, 0, -0.748], [0, 0, 0.748], 0.058, 0.058, 12);
    assembly.oval(black, [0.197, 0.125, 0.163], [0, 0, 0], 14);
    for (const sign of [-1, 1]) {
      assembly.rod(steel, [0, 0, sign * 0.64], [0, 0, sign * 0.731], 0.1, 0.128);
      assembly.rod(black, [0, 0, sign * 0.61], [-Math.sign(x) * 0.47, 0.09, sign * 0.53], 0.031);
    }
    const axle = assembly.mesh(x > 0 ? 'front-half-shafts' : 'rear-axle');
    axle.position.x = x;
    truck.mesh.add(axle);
    return axle;
  });

  const struts = truck.wheels.map((wheel) => {
    const s = new Parts();
    s.rod(steel, [0, 0, 0], [0, 1, 0], 0.029);
    s.rod(0x9f542a, [0, 0, 0], [0, 0.58, 0], 0.044);
    for (let i = 0; i < 6; i++) s.add(new THREE.TorusGeometry(0.066, 0.011, 5, 12).rotateX(1.571), black, 0, 0.13 + i * 0.14, 0);
    const strut = s.mesh('damper');
    strut.position.set(wheel.position.x, 0, wheel.position.z * 0.75);
    truck.mesh.add(strut);
    return strut;
  });

  return () => {
    const wheels = truck.wheels;
    for (let j = 0; j < axles.length; j++) {
      const left = wheels[j * 2].position, right = wheels[j * 2 + 1].position;
      axles[j].position.y = (left.y + right.y) / 2;
      axles[j].rotation.x = Math.atan2(left.y - right.y, right.z - left.z);
    }
    struts.forEach((s, i) => {
      s.position.y = wheels[i].position.y;
      s.scale.y = Math.max(0.07, -0.267 - s.position.y);
    });
  };
}
