/// <reference types="node" />
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, test, vi } from 'vitest';
import { createTruck, TRUCK } from './truck';
import { createTruckModel } from './truckModel';
import { addTruckShadows } from './truckShadows';
import { detailTruck } from './details';

test('shadow casters follow the body, spare and moving wheels at low cost', async () => {
  const bytes = readFileSync(new URL('../public/models/prado-j90.glb', import.meta.url));
  const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const { body, wheels } = createTruckModel(model.scene, TRUCK);
  addTruckShadows(body, wheels);
  const casters: THREE.Mesh[] = [];
  const root = new THREE.Group().add(body, ...wheels);
  root.traverse((node) => { if (node instanceof THREE.Mesh && node.castShadow) casters.push(node); });
  const proxies = casters.filter((node) => node.name === 'tyre-shadow');
  expect(proxies).toHaveLength(5);
  expect(proxies.every((node) => node.material instanceof THREE.MeshBasicMaterial && !node.material.colorWrite && !node.material.depthWrite)).toBe(true);
  expect(body.getObjectByName('spare')!.getObjectByName('tyre-shadow')).toBeDefined();
  const floor = body.getObjectByName('floor-shadow') as THREE.Mesh;
  expect(floor.castShadow).toBe(true);
  expect((floor.material as THREE.MeshBasicMaterial).colorWrite).toBe(false);
  floor.geometry.computeBoundingBox();
  const bounds = floor.geometry.boundingBox!.clone().translate(floor.position);
  expect(bounds.containsPoint(new THREE.Vector3(0, 0.77, 0))).toBe(true);
  expect(bounds.containsPoint(new THREE.Vector3(-2.2, 0.77, 0))).toBe(false);
  expect(bounds.max.y).toBeCloseTo(1.34);
  expect(bounds.containsPoint(new THREE.Vector3(0, 1.4, 0))).toBe(false);
  wheels.forEach((wheel) => expect(wheel.getObjectByName('tyre-shadow')).toBeDefined());
  expect(casters.length).toBeLessThan(12);
  expect(casters.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0)).toBeLessThan(20000);
  wheels[0].rotation.y = 0.4;
  wheels[0].position.y = -0.8;
  root.updateMatrixWorld(true);
  const frontProxy = wheels[0].getObjectByName('tyre-shadow')!;
  expect(frontProxy.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(-0.8);
  expect(frontProxy.getWorldQuaternion(new THREE.Quaternion()).y).not.toBe(0);
});

test('assembled truck keeps exterior equipment shadows without casting interior and suspension details', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    const bytes = readFileSync(new URL('../public/models/prado-j90.glb', import.meta.url));
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const scene = new THREE.Scene();
    const truck = createTruck(world, scene, new THREE.Vector3(), () => 0, model.scene);
    const updateDetails = detailTruck(truck, scene);
    updateDetails(0, false, 1, 0, 100);
    const casters: THREE.Mesh[] = [];
    truck.mesh.traverse((node) => { if (node instanceof THREE.Mesh && node.castShadow) casters.push(node); });
    for (const name of ['dashboard', 'driver', 'steering-wheel', 'halogen-bulbs', 'reflectors', 'damper', 'all-terrain-tread']) {
      expect(casters.some((node) => node.name === name), name).toBe(false);
    }
    expect(casters.filter((node) => node.name === 'tyre-shadow')).toHaveLength(5);
    expect(casters.some((node) => node.name === 'expedition-equipment')).toBe(true);
    expect(casters.filter((node) => node.name === 'traction-board')).toHaveLength(2);
    expect(casters.length).toBeLessThan(15);
    expect(casters.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0)).toBeLessThan(24000);
    truck.boards.push({ x: 1, y: 0, z: 0, yaw: 0, slope: 0 });
    updateDetails(0, false, 1, 0, 100);
    expect(casters.filter((node) => node.name === 'traction-board' && node.visible)).toHaveLength(1);
    expect(scene.children.filter((node) => node.name === 'traction-board' && node.visible && node.castShadow)).toHaveLength(1);
  } finally {
    world.free();
    vi.unstubAllGlobals();
  }
});
