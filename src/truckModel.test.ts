/// <reference types="node" />
import { readFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { createTruckModel } from './truckModel';
import { createTruck, TRUCK } from './truck';
import { CHUNK_CELLS, CHUNK_SIZE, chunkHeights } from './chunks';

async function readModel() {
  const bytes = readFileSync(new URL('../public/models/prado-j90.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return scene;
}

test('the exported truck has paired edges, unique triangles and consistent normals', async () => {
  const model = await readModel();
  model.updateMatrixWorld(true);
  const faces = new Set<string>();
  const edges = new Set<string>();
  let pairs = 0;
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry: THREE.BufferGeometry = node.geometry;
    const { position, normal } = geometry.attributes;
    const triangle = new THREE.Triangle();
    const faceNormal = new THREE.Vector3();
    const vertexNormal = new THREE.Vector3();
    // Creases and material boundaries can split a physical vertex across indices or meshes.
    const points = Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld).toArray().join(','));
    for (let i = 0; i < (geometry.index?.count ?? position.count); i += 3) {
      const indices = [0, 1, 2].map((j) => geometry.index?.getX(i + j) ?? i + j);
      const vertices = indices.map((j) => points[j]);
      const label = `${node.name} triangle ${i / 3}`;
      const key = [...vertices].sort().join('/');
      if (faces.has(key)) throw new Error(`Duplicate ${label}`);
      faces.add(key);
      triangle.setFromAttributeAndIndices(position, indices[0], indices[1], indices[2]).getNormal(faceNormal);
      if (!indices.every((j) => vertexNormal.fromBufferAttribute(normal, j).dot(faceNormal) > 0)) {
        throw new Error(`Collapsed or inverted ${label}`);
      }
      // Each edge of a closed mesh occurs once in each direction.
      for (let j = 0; j < 3; j++) {
        const from = vertices[j], to = vertices[(j + 1) % 3];
        if (edges.has(`${from}/${to}`)) throw new Error(`Repeated edge on ${label}`);
        if (edges.has(`${to}/${from}`)) pairs++;
        edges.add(`${from}/${to}`);
      }
    }
  });
  expect(edges.size - 2 * pairs, 'unpaired edges').toBe(0);
});

test('the roof has a single exterior surface above both windshield corners', async () => {
  const model = await readModel();
  model.updateMatrixWorld(true);
  const body = model.getObjectByName('body')!;
  // A folded panel can still have paired edges but exposes two skins from above.
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 1.1);
  for (const x of [-0.05, 0.01, 0.08]) {
    for (const z of [-0.5, -0.49, 0.49, 0.5]) {
      ray.ray.origin.set(x, 3, z);
      const heights = ray.intersectObject(body).map((hit) => hit.point.y.toFixed(5));
      expect(new Set(heights).size, `roof at ${x}, ${z}`).toBe(1);
    }
  }
});

test('the truck keeps its satin champagne paint, reflective mirrors and matte trim', async () => {
  const model = await readModel();
  const materials = new Set<THREE.MeshStandardMaterial>();
  model.traverse((node) => { if (node instanceof THREE.Mesh) materials.add(node.material); });
  const paint = [...materials].find((material) => material.name === 'body-paint')!;
  const mirror = [...materials].find((material) => material.name === 'mirror-glass')!;
  expect(paint.color.getHex()).toBe(0xb8aa8d);
  createTruckModel(model, TRUCK);
  expect(paint.color.getHex()).toBe(0xb8aa8d);
  expect(paint.metalness).toBeGreaterThan(0);
  expect(paint.roughness).toBeLessThan(1);
  expect(mirror.metalness).toBeGreaterThan(paint.metalness);
  expect(mirror.roughness).toBeLessThan(paint.roughness);
  for (const material of materials) {
    if (material !== paint && material !== mirror) {
      expect(material.metalness, material.name).toBe(0);
      expect(material.roughness, material.name).toBe(1);
    }
    expect(material.fog, material.name).toBe(true);
    if (material instanceof THREE.MeshPhysicalMaterial) expect(material.clearcoat).toBe(0);
  }
  expect([...materials].some((material) => material.name === 'headlamp')).toBe(true);
});

test('both sides have black pillars, darker rear glass and black mirror housings', async () => {
  const { body } = createTruckModel(await readModel(), TRUCK);
  const ray = new THREE.Raycaster();
  // Sample the outside of the assembled truck in the GLB's ground-relative coordinates.
  function surface(origin: THREE.Vector3Tuple, direction: THREE.Vector3Tuple) {
    ray.set(body.localToWorld(new THREE.Vector3(...origin)), new THREE.Vector3(...direction));
    const hit = ray.intersectObject(body)[0];
    return (hit.object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material;
  }
  body.updateMatrixWorld(true);
  for (const side of [-1, 1]) {
    const panel = (x: number) => surface([x, 1.63, side * 2], [0, 0, -side]);
    const trim = panel(-0.25);
    expect(trim.name).toBe('black-trim');
    expect(Math.max(...trim.color.toArray())).toBeLessThan(0.015);
    expect(panel(-1.16)).toBe(trim);
    const front = panel(0.14);
    const rear = panel(-0.65);
    expect(front.name).toBe('glass');
    expect(rear.name).toBe('tinted-glass');
    expect(panel(-1.5)).toBe(rear);
    for (const channel of ['r', 'g', 'b'] as const) {
      expect(rear.color[channel]).toBeLessThan(front.color[channel]);
    }

    // The truck faces +X. Only the rear-facing inset should be reflective.
    for (const y of [1.415, 1.47, 1.52]) {
      expect(surface([3, y, side * 0.95], [-1, 0, 0])).toBe(trim);
      expect(surface([-3, y, side * 0.95], [1, 0, 0]).name).toBe('mirror-glass');
    }
    expect(surface([-3, 1.47, side * 1.024], [1, 0, 0])).toBe(trim);
  }
});

test('GLB wheels match physics mounts, radius and outward orientation', async () => {
  const { body, wheels } = createTruckModel(await readModel(), TRUCK);
  expect(wheels).toHaveLength(4);
  for (const [i, wheel] of wheels.entries()) {
    expect(body.getObjectByName(wheel.name)).toBeUndefined();
    expect(wheel.position.toArray()).toEqual([i < 2 ? TRUCK.wheelX : -TRUCK.wheelX, TRUCK.wheelY, i % 2 ? TRUCK.wheelZ : -TRUCK.wheelZ]);
    const bounds = new THREE.Box3().setFromObject(wheel);
    const size = bounds.getSize(new THREE.Vector3());
    expect(bounds.getCenter(new THREE.Vector3()).distanceTo(wheel.position)).toBeLessThan(0.001);
    expect(size.x / 2).toBeCloseTo(TRUCK.wheelRadius, 2);
    expect(size.y / 2).toBeCloseTo(TRUCK.wheelRadius, 2);
    const outward = new THREE.Vector3(0, 0, -1).applyQuaternion(wheel.children[0].quaternion);
    expect(outward.z).toBeCloseTo(i % 2 ? 1 : -1);
    const orientation = wheel.children[0].quaternion.clone();
    wheel.rotation.set(0, 0.4, 1.2, 'YXZ');
    wheel.scale.set(0.94, 0.94, 1);
    expect(wheel.children[0].quaternion.equals(orientation)).toBe(true);
  }
  body.updateMatrixWorld(true);
  const spare = new THREE.Box3().setFromObject(body.getObjectByName('spare')!).getSize(new THREE.Vector3());
  expect(spare.y).toBeCloseTo(spare.z, 3);
  expect(new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3()).x).toBeLessThan(5.2);
});

test('imported arches clear the tyres at full compression, including both steering locks', async () => {
  const { body, wheels } = createTruckModel(await readModel(), TRUCK);
  body.updateMatrixWorld(true);
  const wheelY = TRUCK.wheelY - (TRUCK.suspensionRest - TRUCK.suspensionTravel);
  const ray = new THREE.Raycaster();
  const up = new THREE.Vector3(0, 1, 0);
  for (const wheel of wheels) {
    const center = wheel.position.clone().setY(wheelY);
    const halfWidth = new THREE.Box3().setFromObject(wheel).getSize(new THREE.Vector3()).z / 2;
    // The inside shoulder passes closest to the liner partway through a turn.
    for (const turn of center.x > 0 ? [-1, -0.5, 0, 0.5, 1] : [0]) {
      const steer = turn * TRUCK.maxSteer;
      const inward = new THREE.Vector3(0, 0, -Math.sign(center.z)).applyAxisAngle(up, steer);
      // Check the whole opening head-on. When steering, follow the width of the tyre.
      const outside = steer === 0 ? 2 - Math.abs(center.z) : halfWidth;
      ray.far = outside + halfWidth;
      for (let i = 0; i <= 24; i++) {
        const angle = Math.PI * i / 24;
        const crown = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0)
          .multiplyScalar(TRUCK.wheelRadius).applyAxisAngle(up, steer).add(center);
        ray.set(crown.addScaledVector(inward, -outside), inward);
        expect(ray.intersectObject(body, true), `${wheel.name}, steer ${steer}, angle ${angle}`).toHaveLength(0);
      }
    }
  }
}, 120000);

test('imported truck drives, steers and lights the road with its fixed sand tyres', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1.5, 0), () => 0, await readModel());
    const input = { throttle: 0, brake: 0, steer: 0, viewToggle: false };
    for (let i = 0; i < 120; i++) {
      truck.update(input, 1 / 60);
      world.step();
    }
    const start = truck.body.translation();
    input.throttle = 1;
    input.steer = 0.5;
    for (let i = 0; i < 120; i++) {
      truck.update(input, 1 / 60);
      world.step();
      truck.render(1);
    }
    expect(new THREE.Vector3().copy(truck.body.translation()).distanceTo(start)).toBeGreaterThan(1);
    const front = truck.mesh.getObjectByName('wheel_front_left')!;
    const rear = truck.mesh.getObjectByName('wheel_rear_left')!;
    expect(front.rotation.y).toBeCloseTo(truck.vehicle.wheelSteering(0)!);
    expect(rear.rotation.y).toBe(0);
    expect(Math.abs(front.rotation.z)).toBeGreaterThan(0.1);
    expect(front.scale.y).toBeCloseTo(0.9 + 0.1 * TRUCK.sandPressure);
    truck.headlights(1);
    const spots = truck.sprung.children.filter((child) => child instanceof THREE.SpotLight);
    const lamps = spots.filter((child) => !child.name.startsWith('driving_'));
    const driving = spots.filter((child) => child.name.startsWith('driving_'));
    expect(driving).toHaveLength(4);
    expect(driving.every((lamp) => lamp.intensity > 0 && lamp.target.position.x > lamp.position.x)).toBe(true);
    expect(driving.filter((lamp) => lamp.angle < 0.2)).toHaveLength(2);
    truck.mesh.updateMatrixWorld(true);
    for (const side of ['left', 'right']) {
      const mount = truck.mesh.getObjectByName(`driving_light_${side}`)!;
      const position = mount.getWorldPosition(new THREE.Vector3());
      for (const kind of ['flood', 'long']) {
        const beam = truck.mesh.getObjectByName(`driving_${kind}_${side}`)!;
        expect(beam.getWorldPosition(new THREE.Vector3()).distanceTo(position)).toBeCloseTo(0.05, 3);
        expect(beam.castShadow).toBe(false);
      }
    }
    expect(truck.mesh.getObjectByName('hood_scoop')).toBeDefined();
    expect(lamps).toHaveLength(2);
    expect(lamps.every((lamp) => lamp.intensity === TRUCK.headlightIntensity)).toBe(true);
    const lenses: THREE.MeshStandardMaterial[] = [];
    truck.mesh.traverse((node) => { if (node instanceof THREE.Mesh && node.material.name === 'headlamp') lenses.push(node.material); });
    expect(lenses.length).toBeGreaterThan(0);
    expect(lenses.every((material) => material.emissive.r === 1)).toBe(true);
    truck.headlights(0);
    expect(driving.every((lamp) => lamp.intensity === 0)).toBe(true);
    expect(lenses.every((material) => material.emissive.r === 0)).toBe(true);
  } finally {
    world.free();
  }
}, 120000);


test('fixed sand setup starts, climbs and crosses a dune using only throttle', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const height = (x: number) => x <= 10 || x >= 100 ? 0
    : x < 70 ? 5 - 5 * Math.cos(Math.PI * (x - 10) / 60)
      : 5 + 5 * Math.cos(Math.PI * (x - 70) / 30);
  try {
    for (let cx = -1; cx <= 3; cx++) {
      for (let cz = -1; cz <= 1; cz++) {
        world.createCollider(RAPIER.ColliderDesc.heightfield(CHUNK_CELLS, CHUNK_CELLS,
          chunkHeights(height, cx, cz), { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE })
          .setTranslation(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE));
      }
    }
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1.5, 0),
      (x: number) => x > 70 && x < 100 ? 0.8 : 0.4, await readModel());
    const input = { throttle: 0, brake: 0, steer: 0, viewToggle: false };
    for (let i = 0; i < 300; i++) {
      truck.update(input, 1 / 60);
      world.step();
    }
    input.throttle = 0.75;
    let peak = 0;
    for (let i = 0; i < 35 * 60 && truck.body.translation().x < 120; i++) {
      truck.update(input, 1 / 60);
      world.step();
      peak = Math.max(peak, truck.body.translation().y);
    }
    expect(peak).toBeGreaterThan(10);
    expect(truck.body.translation().x).toBeGreaterThanOrEqual(120);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(truck.body.rotation()).y).toBeGreaterThan(0.9);
    input.throttle = 0;
    input.brake = 1;
    for (let i = 0; i < 8 * 60; i++) {
      truck.update(input, 1 / 60);
      world.step();
    }
    expect(truck.vehicle.currentVehicleSpeed()).toBeLessThan(-0.5);
  } finally {
    world.free();
  }
}, 120000);

test('glazing covers upper and lower window edges on both sides, front and rear', async () => {
  const model = await readModel();
  model.updateMatrixWorld(true);
  const glass = model.getObjectByName('glass')!;
  const ray = new THREE.Raycaster();
  for (const side of [-1, 1]) {
    for (const [x, y] of [[-1.5, 1.90], [-0.5, 1.85], [0.3, 1.76], [-1.5, 1.45], [-0.5, 1.40], [0.3, 1.38]]) {
      ray.set(new THREE.Vector3(x, y, side * 2), new THREE.Vector3(0, 0, -side));
      ray.far = 1.4;
      expect(ray.intersectObject(glass).length, `side ${side}, window edge ${x}, ${y}`).toBeGreaterThan(0);
    }
  }
  for (const end of [-1, 1]) {
    for (const y of [1.45, 1.80]) {
      for (const z of [-0.5, 0, 0.5]) {
        ray.set(new THREE.Vector3(end * 3, y, z), new THREE.Vector3(-end, 0, 0));
        ray.far = end > 0 ? 3.2 : 1.2;
        expect(ray.intersectObject(glass).length, `end ${end}, window edge ${y}, ${z}`).toBeGreaterThan(0);
      }
    }
  }
});

test('soft sand settles at rest, permits a gentle launch and leaves airborne wheels unloaded', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1.5, 0), () => 1, await readModel());
    const input = { throttle: 0, brake: 0, steer: 0, viewToggle: false };
    const step = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) {
        truck.update(input, 1 / 60);
        world.step();
      }
    };
    step(10);
    const settled = truck.state().sinkage;
    step(20);
    truck.state().sinkage.forEach((depth, i) => {
      expect(depth).toBeLessThan(0.3);
      expect(depth).toBeCloseTo(settled[i], 2);
    });
    const start = truck.body.translation().x;
    input.throttle = 0.5;
    step(3);
    expect(truck.body.translation().x - start).toBeGreaterThan(2);
    expect(Math.max(...truck.state().sinkage)).toBeLessThan(0.3);
    truck.body.setTranslation({ x: 0, y: 50, z: 0 }, true);
    truck.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    const airborne = truck.state().sinkage;
    input.throttle = 1;
    step(0.5);
    expect(truck.state().sinkage).toEqual(airborne);
    truck.reset(0, 0, 0);
    expect(truck.state().sinkage).toEqual([0, 0, 0, 0]);
  } finally {
    world.free();
  }
});

test('excess throttle digs into soft sand and steering scrubs momentum', async () => {
  await RAPIER.init();
  const model = await readModel();
  const trial = (throttle: number, steer: number) => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    try {
      world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));
      const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1.5, 0), () => 1, model.clone(true));
      const input = { throttle: 0, brake: 0, steer: 0, viewToggle: false };
      for (let i = 0; i < 600; i++) {
        truck.update(input, 1 / 60);
        world.step();
      }
      input.throttle = throttle;
      input.steer = steer;
      let peakSinkage = 0;
      for (let i = 0; i < 180; i++) {
        truck.update(input, 1 / 60);
        world.step();
        peakSinkage = Math.max(peakSinkage, ...truck.state().sinkage);
      }
      return { speed: truck.vehicle.currentVehicleSpeed(), peakSinkage };
    } finally {
      world.free();
    }
  };
  const gentle = trial(0.5, 0);
  expect(trial(1, 0).peakSinkage).toBeGreaterThan(gentle.peakSinkage + 0.01);
  expect(trial(0.5, 1).speed).toBeLessThan(gentle.speed * 0.9);
});

test('tyre tread rolls with the truck going forward and in reverse', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1, 0), () => 0, await readModel());
    const drive = (pedal: number, frames: number) => {
      for (let i = 0; i < frames; i++) {
        truck.update({ throttle: Math.max(0, pedal), brake: Math.max(0, -pedal), steer: 0 }, 1 / 60);
        world.step();
      }
      truck.render(1);
    };
    drive(0, 120);
    for (const direction of [1, -1]) {
      drive(direction * 0.7, 150);
      const start = truck.body.translation().x;
      const angles = truck.wheels.map((wheel) => wheel.rotation.z);
      drive(direction * 0.7, 12);
      const distance = truck.body.translation().x - start;
      expect(distance * direction).toBeGreaterThan(0.1);
      truck.wheels.forEach((wheel, i) => {
        const rolled = (angles[i] - wheel.rotation.z) * TRUCK.wheelRadius;
        expect(rolled / distance).toBeCloseTo(1, 1);
      });
    }
  } finally { world.free(); }
});

test('boards physically support the rear axle, release a bogged 4×4 and stay behind until collected', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 0.84, 0), () => 1, await readModel(), {
      position: [0, 0.84, 0], rotation: [0, 0, 0, 1], velocity: [0, 0, 0], angular: [0, 0, 0],
      gear: 1, steer: 0, dirt: 0.32, sinkage: [0.65, 0.65, 0.65, 0.65], boards: [], ruts: [],
    });
    function drive(frames: number, throttle: number, brake = 0) {
      for (let i = 0; i < frames; i++) {
        truck.update({ throttle, brake, steer: 0 }, 1 / 60);
        world.step();
      }
    }
    expect(truck.state().boardState).toBe('unsupported');
    expect(truck.deploy()).toMatch(/Firm ground/);
    drive(150, 0);
    expect(truck.state().boardState).toBe('ready');
    expect(truck.deploy()).toMatch(/under rear/);
    expect(truck.state().boardState).toBe('placed');
    const origin = truck.body.translation().x;
    expect(truck.boards).toHaveLength(2);
    const board = truck.boards[0].x;
    drive(22, 0.55);
    expect(truck.tyres.map((t) => t.supported)).toEqual([false, false, true, true]);
    expect(truck.state().sinkage[2]).toBeLessThan(0.13);
    expect(truck.boards[0].x).toBe(board);
    expect(truck.snapshot().dirt).toBeGreaterThanOrEqual(0.32);
    drive(270, 0.88);
    expect(truck.body.translation().x).toBeGreaterThan(origin + 5);
    expect(truck.boards).toHaveLength(0);
    expect(truck.state().boardState).toBe('moving');
    expect(truck.deploy()).toMatch(/Stop/);
    expect(truck.motion.reversing).toBe(false);
    drive(1, 0, 1);
    expect(truck.motion.braking).toBe(true);
    drive(180, 0, 0.7);
    expect(truck.motion.reversing).toBe(true);
    expect(truck.motion.braking).toBe(false);
  } finally { world.free(); }
});
