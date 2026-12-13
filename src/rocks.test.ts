/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { rockContacts, rockShapes } from './rocks';

test('Blender exports matching, shaded boulders and lightweight distant silhouettes', async () => {
  const bytes = readFileSync(new URL('../public/models/desert-rocks.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const shapes = rockShapes(scene);
  expect(shapes.length).toBeGreaterThanOrEqual(4);
  for (const { near, far } of shapes) {
    expect(near.index!.count / 3).toBeGreaterThan(500);
    expect(far.index!.count / 3).toBeLessThanOrEqual(96);
    for (const mesh of [near, far]) {
      mesh.computeBoundingBox();
      const { position, normal, color } = mesh.attributes;
      expect(color.count).toBe(position.count);
      const p = new Vector3(), n = new Vector3();
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i);
        n.fromBufferAttribute(normal, i);
        expect(n.length()).toBeCloseTo(1, 3);
        expect(p.dot(n)).toBeGreaterThan(0);
      }
    }
    // A detail swap must not move the stone or significantly change its silhouette.
    expect(near.boundingBox!.min.distanceTo(far.boundingBox!.min)).toBeLessThan(0.25);
    expect(near.boundingBox!.max.distanceTo(far.boundingBox!.max)).toBeLessThan(0.25);
  }
});

test('rock contact stays centred, narrows uphill and clears on streaming', () => {
  const shade = rockContacts();
  const { data, width } = shade.uniforms.rockShade.value.image;
  if (!data) throw new Error('Missing contact map');
  const center = width * width / 2 + width / 2;
  shade.clear(145, -280);
  shade.stamp(145, -280, 1, new Vector3(0, 1, 0));
  expect(data[center]).toBeGreaterThan(240);
  expect(data[center + 4]).toBe(data[center + width * 4]);
  shade.clear(145, -280);
  shade.stamp(145, -280, 1, new Vector3(2, 1, 0).normalize());
  expect(data[center + 4]).toBe(0);
  expect(data[center + width * 4]).toBeGreaterThan(0);
  shade.clear(145, 0);
  shade.stamp(145, -280, 1, new Vector3(0, 1, 0));
  expect(data.some(Boolean)).toBe(false);
});
