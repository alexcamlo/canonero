import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { createTruck, switchTruck } from './truck';
import { rally, rallyDrive } from './rallyDrive';

test('SADEV upshifts in sequence with hysteresis and limits shaft power', () => {
  let gear = 1;
  for (let i = 0; i <= 480; i++) {
    const speed = i / 10;
    const drive = rallyDrive(speed, gear);
    expect(drive.gear - gear).toBeGreaterThanOrEqual(0);
    expect(drive.gear - gear).toBeLessThanOrEqual(1);
    expect(drive.force * 4 * speed).toBeLessThanOrEqual(265000 * 0.9 + 1);
    gear = drive.gear;
  }
  expect(gear).toBe(6);
  expect(rallyDrive(48, gear).force).toBe(0);
});

test.each([0, 1])('Dreadnought suspension, acceleration and braking on softness %i', async softness => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.1, 100).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 1.5, 0), () => softness, null);
    function run(frames: number, throttle = 0, brake = 0) {
      for (let i = 0; i < frames; i++) {
        truck.update({ throttle, brake, steer: 0 }, 1 / 60);
        world.step();
      }
      truck.render(1);
    }
    run(120);
    expect(truck.tyres.every(t => t.load > 0)).toBe(true);
    expect(truck.body.mass()).toBeCloseTo(rally.mass, 1);
    expect(truck.snapshot().vehicle).toBe('dreadnought');
    expect(truck.motion.load).toBeCloseTo(1, 2);
    expect(truck.mesh.position.y).toBeCloseTo(softness ? 0.90 : 0.94, 1);
    run(300, 1);
    expect(truck.motion.speed).toBeGreaterThan(softness ? 12 : 22);
    expect(truck.motion.speed).toBeLessThan(softness ? 19 : 30);
    run(1500, 1);
    expect(truck.motion.speed).toBeGreaterThan(softness ? 25 : 40);
    expect(truck.motion.speed).toBeLessThan(48);
    if (!softness) expect(truck.state().gear).toBe(6);
    const moving = truck.snapshot();
    const parked = switchTruck(moving);
    expect(parked.vehicle).toBe('canonero');
    expect(parked.position).toEqual(moving.position);
    expect(parked.rotation).toEqual(moving.rotation);
    expect(parked.gear).toBe(1);
    expect(parked.velocity).toEqual([0, 0, 0]);
    expect(switchTruck(parked).vehicle).toBe('dreadnought');
    const before = truck.motion.speed;
    run(30, 0, 1);
    expect(truck.motion.speed).toBeLessThan(before - 1);
  } finally { world.free(); }
});

test('independent suspension settles after landing and applies tighter lock on the inside wheel', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.1, 200).setTranslation(0, -0.1, 0));
    const truck = createTruck(world, new THREE.Scene(), new THREE.Vector3(0, 2.4, 0), () => 0, null);
    let impact = 0;
    for (let frame = 0; frame < 180; frame++) {
      truck.update({ throttle: 0, brake: 0, steer: 0 }, 1 / 60);
      world.step();
      impact = Math.max(impact, truck.motion.load);
    }
    expect(impact).toBeGreaterThan(2);
    expect(truck.motion.load).toBeCloseTo(1, 2);
    for (let i = 0; i < 120; i++) {
      truck.update({ throttle: 0.55, brake: 0, steer: 0.5 }, 1 / 60);
      world.step();
    }
    truck.render(1);
    expect(truck.wheels[0].rotation.y).toBeGreaterThan(truck.wheels[1].rotation.y);
    expect(truck.mesh.position.z).toBeLessThan(-0.2);
    expect(truck.tyres.every(t => t.load > 0)).toBe(true);
  } finally { world.free(); }
});
