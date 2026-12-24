import * as THREE from 'three';
import { Parts } from './geometry';
import type { createTruck } from './truck';

const trim = 0x242526;
const leather = 0x36332f;

// Replace just the original static steering wheel. It is a disconnected island
// in the upholstery mesh, which also contains the seat backs and headrests.
function removeStaticWheel(body: THREE.Group) {
  const cabin = body.getObjectByName('interior') as THREE.Mesh;
  const g = cabin.geometry as THREE.BufferGeometry;
  const p = g.attributes.position;
  const triangles = [];
  for (let i = 0; i < g.index!.count; i += 3) {
    const a = g.index!.getX(i), b = g.index!.getX(i + 1), c = g.index!.getX(i + 2);
    const wheel = [a, b, c].every((v) => p.getX(v) > 0.24 && p.getX(v) < 0.539
      && p.getY(v) > 1.12 && p.getY(v) < 1.476 && p.getZ(v) < -0.145 && p.getZ(v) > -0.527);
    if (!wheel) triangles.push(a, b, c);
  }
  cabin.geometry = g.clone().setIndex(triangles);
}

function instrumentCluster() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.13), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  mesh.name = 'instrument-cluster';
  mesh.position.set(0.441, 1.358, -0.36);
  mesh.rotation.set(0, -Math.PI / 2, -0.27, 'ZXY');
  let previous = '';
  function draw(speed: number, rpm: number, gear: string, light: number) {
    const key = [speed, rpm, gear, Math.round(light * 15)].join('/');
    if (previous === key) return;
    previous = key;
    const ink = light > 0.3 ? '#ffb56c' : '#f6edda';
    ctx.fillStyle = '#131415';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    function dial(cx: number, value: number, max: number, unit: string) {
      ctx.save();
      ctx.translate(cx, 127);
      ctx.strokeStyle = '#606261';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 120, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.font = 'bold 19px system-ui';
      ctx.fillText(unit, 0, 56);
      const angle = (v: number) => (0.74 + 1.52 * v) * Math.PI;
      for (let i = 0; i <= 30; i++) {
        const c = Math.cos(angle(i / 30)), s = Math.sin(angle(i / 30));
        const r = i % 5 === 0 ? 93 : 102;
        ctx.lineWidth = i % 5 === 0 ? 5 : 2;
        ctx.strokeStyle = i >= 25 && max === 6 ? '#ef6539' : ink;
        ctx.beginPath();
        ctx.moveTo(c * r, s * r);
        ctx.lineTo(c * 111, s * 111);
        ctx.stroke();
        if (i % 5 === 0) ctx.fillText(String(i * max / 30), c * 76, s * 76);
      }
      const a = angle(Math.min(1, value / max));
      ctx.strokeStyle = '#ff5327';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(91 * Math.cos(a), 91 * Math.sin(a));
      ctx.stroke();
      ctx.restore();
    }
    dial(143, rpm / 1000, 6, '×1000');
    dial(625, speed, 120, 'km/h');
    ctx.fillStyle = ink;
    ctx.font = 'bold 36px monospace';
    ctx.fillText(gear, 384, 40);
    ctx.font = 'bold 46px monospace';
    ctx.fillText(String(speed), 384, 99);
    map.needsUpdate = true;
  }
  return { mesh, draw };
}

export function createCabin(truck: ReturnType<typeof createTruck>) {
  const body = truck.visualBody;
  removeStaticWheel(body);
  const dash = new Parts();
  dash.box(0x171719, [0.09, 0.53, 1.43], [0.596, 0.914, 0]);
  dash.box(trim, [0.19, 0.136, 1.32], [0.59, 1.266, 0]);
  // Soft pad across the scuttle, with a recessed demister vent under the glass.
  dash.oval(0x252627, [0.183, 0.062, 0.786], [0.681, 1.36, 0], 32);
  dash.rod(0x131515, [0.574, 1.392, -0.67], [0.574, 1.392, 0.67], 0.017);
  dash.box(0x1b1b1d, [0.056, 0.052, 1.41], [0.514, 1.333, 0]);
  dash.box(0x17181a, [0.22, 0.15, 0.423], [0.585, 1.344, -0.36], -0.26);
  dash.box(leather, [0.241, 0.026, 0.46], [0.57, 1.426, -0.36], -0.06);
  dash.rod(leather, [0.449, 1.429, -0.582], [0.449, 1.429, -0.138], 0.014, 0.014, 12);
  dash.rod(trim, [0.55, 1.19, -0.36], [0.305, 1.285, -0.36], 0.048, 0.038);
  for (const z of [-0.08, 0.08, 0.57]) {
    dash.box(0x1a1918, [0.083, 0.097, 0.14], [0.49, 1.3, z]);
    for (let i = 0; i < 5; i++) dash.box(0x595856, [0.012, 0.005, 0.116], [0.448, 1.266 + i * 0.017, z]);
  }
  dash.box(0x17181a, [0.083, 0.168, 0.338], [0.487, 1.165, 0]);
  for (const z of [-0.11, 0, 0.11]) {
    dash.rod(0x767474, [0.47, 1.19, z], [0.435, 1.19, z], 0.034, 0.031, 20);
    dash.rod(0x232326, [0.435, 1.19, z], [0.427, 1.19, z], 0.028, 0.028, 20);
    dash.box(0xd19b63, [0.004, 0.013, 0.003], [0.426, 1.208, z]);
  }
  dash.box(trim, [0.037, 0.072, 0.225], [0.381, 1.782, 0]);
  dash.box(0x687379, [0.005, 0.059, 0.211], [0.361, 1.782, 0]);
  dash.rod(trim, [0.39, 1.803, 0], [0.446, 1.853, 0], 0.013);
  for (const sign of [-1, 1]) {
    dash.box(0x242528, [1.035, 0.454, 0.071], [0.134, 1.109, sign * 0.762]);
    dash.rod(trim, [-0.273, 1.323, sign * 0.745], [0.582, 1.323, sign * 0.745], 0.038, 0.049, 12);
    dash.box(leather, [0.163, 0.186, 0.235], [-1.257, 1.49, sign * 0.357], 0.09);
    dash.box(0x403f3b, [0.14, 0.414, 0.103], [-0.229, 1.217, sign * 0.557], 0.12);
  }
  body.add(dash.mesh('dashboard'));

  const wheel = new Parts();
  wheel.add(new THREE.TorusGeometry(0.174, 0.016, 10, 48).rotateY(Math.PI / 2), trim);
  wheel.oval(trim, [0.049, 0.066, 0.085], [0, 0, 0]);
  for (const z of [-1, 1]) {
    wheel.rod(leather, [0, -0.015, 0.025 * z], [0, 0.016, 0.166 * z], 0.039, 0.019);
    wheel.rod(leather, [0, -0.01, 0.015 * z], [0, -0.15, 0.083 * z], 0.021);
  }
  const steering = wheel.mesh('steering-wheel');
  steering.rotation.order = 'ZXY';
  steering.position.set(0.302, 1.224, -0.36);
  steering.rotation.z = -0.32;
  body.add(steering);

  const person = new Parts();
  person.oval(0x3e4641, [0.156, 0.306, 0.202], [-0.079, 1.265, -0.36]);
  person.rod(0x8e6044, [-0.065, 1.388, -0.36], [-0.045, 1.568, -0.36], 0.071);
  person.oval(0x93684f, [0.107, 0.139, 0.097], [-0.041, 1.638, -0.36], 16);
  person.oval(0x25231f, [0.112, 0.091, 0.104], [-0.052, 1.703, -0.36], 16);
  person.oval(0x25231f, [0.093, 0.012, 0.092], [0.04, 1.708, -0.36]);
  person.oval(0x87583e, [0.019, 0.025, 0.015], [0.065, 1.627, -0.36]);
  person.rod(0x282522, [0.061, 1.658, -0.402], [0.061, 1.658, -0.318], 0.006);
  person.oval(0x392c22, [0.085, 0.047, 0.075], [-0.005, 1.546, -0.36]);
  for (const side of [-1, 1]) {
    person.oval(0x20201f, [0.019, 0.024, 0.039], [0.055, 1.654, -0.36 + side * 0.042]);
    person.rod(0x232320, [0.049, 1.661, -0.36 + side * 0.067], [-0.05, 1.66, -0.36 + side * 0.099], 0.007);
    person.rod(0x474e46, [-0.068, 1.421, -0.36 + side * 0.153], [0.074, 1.223, -0.36 + side * 0.22], 0.07, 0.047);
    person.rod(0x93684f, [0.074, 1.223, -0.36 + side * 0.22], [0.314, 1.28, -0.36 + side * 0.162], 0.045, 0.033);
    person.oval(0x93684f, [0.039, 0.049, 0.036], [0.316, 1.283, -0.36 + side * 0.162]);
  }
  const driver = person.mesh('driver');
  body.add(driver);
  const dials = instrumentCluster();
  body.add(dials.mesh);

  return (inside: boolean, light: number, gear: number, rpm: number) => {
    driver.visible = !inside;
    steering.rotation.x = -truck.motion.steer * 5.4; // +steer = left; +x rotation turns the rim right
    dials.mesh.visible = inside;
    if (inside) dials.draw(Math.round(Math.abs(truck.motion.speed) * 3.6), Math.round(rpm * 42) * 100,
      truck.motion.reversing ? 'R' : 'D' + gear, light);
  };
}
