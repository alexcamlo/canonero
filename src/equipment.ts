import * as THREE from 'three';
import { Parts, type Point } from './geometry';
import type { createTruck } from './truck';

const black = 0x202021;
const aluminium = 0x9a998f;

function recoveryBoard() {
  const b = new Parts();
  const orange = 0xc85923;
  b.box(orange, [1.16, 0.026, 0.282], [0, 0, 0]);
  for (const sign of [-1, 1]) {
    b.box(0xd86a30, [1.18, 0.043, 0.018], [0, 0, sign * 0.129]);
    for (let i = 0; i < 5; i++) b.box(0x592f20, [0.105, 0.004, 0.027], [(i - 2) * 0.229, 0.014, sign * 0.094]);
    b.box(0x823820, [1.025, 0.009, 0.012], [0, 0.017, sign * 0.052]);
    for (let i = 0; i < 16; i++) b.box(0xe57936, [0.027, 0.021, 0.047], [-0.515 + i * 0.068, 0.021, sign * 0.029]);
    b.box(orange, [0.121, 0.028, 0.273], [sign * 0.597, -0.015, 0], -sign * 0.21);
  }
  return b.mesh('traction-board');
}

export function fitEquipment(truck: ReturnType<typeof createTruck>, scene: THREE.Scene) {
  if (truck.racing) {
    const board = recoveryBoard();
    return placedBoards(truck, scene, [board, board.clone()]);
  }
  const kit = new Parts();
  const snorkel: Point[] = [[1.14, 1.271, 0.826], [1.086, 1.372, 0.854], [0.857, 1.429, 0.822],
    [0.464, 1.877, 0.701], [0.429, 1.994, 0.672], [0.443, 2.045, 0.672]];
  for (let i = 1; i < snorkel.length; i++) {
    kit.rod(black, snorkel[i - 1], snorkel[i], 0.054, 0.054, 14);
    kit.oval(black, [0.054, 0.054, 0.054], snorkel[i]);
  }
  kit.box(black, [0.145, 0.113, 0.151], [0.485, 2.068, 0.672], 0.08);
  kit.box(0x0b0c0c, [0.01, 0.089, 0.133], [0.56, 2.073, 0.672], 0.08);
  for (let i = -2; i < 3; i++) kit.box(0x525250, [0.012, 0.006, 0.133], [0.566, 2.073 + 0.017 * i, 0.672]);
  kit.rod(aluminium, [0.438, 1.963, 0.68], [0.435, 1.979, 0.677], 0.055, 0.055, 14);
  kit.rod(black, [0.53, 1.799, 0.717], [0.53, 1.799, 0.639], 0.023);
  for (const side of [-1, 1]) {
    // Two parked wipers conform to the compound curve of the windscreen.
    const z = side * 0.32;
    const blade = (s: number): Point => [0.845 - s * s * 0.19, 1.463 - s * 0.022, s];
    kit.rod(black, [0.89 - (z + 0.21) ** 2 * 0.19, 1.406, z + 0.21], blade(z), 0.011, 0.008);
    for (let i = -2; i < 2; i++) kit.rod(black, blade(z + 0.14 * i), blade(z + 0.14 * (i + 1)), 0.009);
    for (const end of [-1, 1]) {
      const x = end > 0 ? 2.227 : -2.377;
      kit.box(black, [0.139, 0.076, 0.067], [x, 0.511, side * 0.521]);
      kit.add(new THREE.TorusGeometry(0.048, 0.013, 8, 18).rotateY(1.571), 0xa53d23, x + end * 0.055, 0.454, side * 0.521);
      kit.rod(aluminium, [x + end * 0.055, 0.5, side * 0.521 - 0.05], [x + end * 0.055, 0.5, side * 0.521 + 0.05], 0.012);
    }
    kit.box(black, [0.088, 0.067, 0.503], [-2.676, 1.195 + side * 0.204, 0.272]);
  }
  truck.visualBody.add(kit.mesh('expedition-equipment'));
  const board = recoveryBoard();
  const mounts = [board, board.clone()];
  mounts.forEach((m, i) => {
    m.rotation.z = Math.PI / 2;
    m.position.set(-2.741 - i * 0.047, 1.195, 0.272);
    truck.visualBody.add(m);
  });
  const clamps = new Parts();
  for (const sign of [-1, 1]) {
    clamps.box(black, [0.012, 0.031, 0.302], [-2.826, 1.195 + sign * 0.202, 0.272]);
    clamps.box(aluminium, [0.014, 0.039, 0.056], [-2.836, 1.195 + sign * 0.202, 0.272]);
  }
  const straps = clamps.mesh('spare-wheel-straps');
  truck.visualBody.add(straps);

  const update = placedBoards(truck, scene, mounts.map(m => m.clone()));
  return () => {
    update();
    mounts.forEach((mount, i) => { mount.visible = !truck.boards[i]; });
    straps.visible = truck.boards.length === 0;
  };
}

function placedBoards(truck: ReturnType<typeof createTruck>, scene: THREE.Scene, placed: THREE.Mesh[]) {
  scene.add(...placed);
  return () => {
    placed.forEach((board, i) => {
      const spot = truck.boards[i];
      board.visible = !!spot;
      if (!spot) return;
      board.position.set(spot.x, spot.y + 0.019, spot.z);
      board.rotation.set(0, spot.yaw, spot.slope, 'YXZ');
    });
  };
}
