import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { castShadows, createSunlight } from './sunlight';

test('a dune casts its shadow away from the sun in all four directions', () => {
  const size = 41;
  const center = 20 * size + 20;
  const grid = new Float32Array(size ** 2);
  const map = new Uint8Array(grid.length * 2);
  grid[center] = 9;
  for (const [x, z] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    castShadows(grid, { x, y: 0.25, z }, size, 3, map);
    const step = x + z * size;
    expect(map[center * 2]).toBe(0);
    expect(map[(center + step) * 2]).toBe(0);
    expect(map[(center - 10 * step) * 2]).toBe(255);
    expect(map[(center - 12 * step) * 2]).toBe(0);
    castShadows(grid, { x, y: 1, z }, size, 3, map);
    expect(map[(center - 4 * step) * 2]).toBe(0);
  }
});

test('oblique light crosses cell boundaries and flat ground never shadows itself', () => {
  const grid = new Float32Array(25 * 25).fill(-7);
  const map = new Uint8Array(grid.length * 2);
  castShadows(grid, { x: 0.5, y: 0.2, z: -1 }, 25, 1, map);
  expect(map.every((p) => p === 0)).toBe(true);
  for (let x = 0; x < 25; x++) grid[3 * 25 + x] = 0;
  castShadows(grid, { x: 0.5, y: 0.4, z: -1 }, 25, 1, map);
  expect(map[(14 * 25 + 7) * 2]).toBe(255);
  expect(map[(22 * 25 + 7) * 2]).toBe(0);
});

test('the terrain shadow grid scrolls in world space and only samples new strips', () => {
  let queries = 0;
  const light = createSunlight((x, z) => { queries++; return x === 18 && Math.abs(z) < 70 ? 11 : 0; });
  const dir = new Vector3(1, 0.21, 0.25).normalize();
  light.update({ x: 0, z: 0 }, dir, 0);
  const { data, width } = light.uniforms.terrainLight.value.image;
  if (!data) throw new Error('No shadow samples');
  const initial = queries;
  expect(initial).toBe(width * width);
  const center = (initial - 1) / 2;
  expect(data[center * 2]).toBe(255);
  light.update({ x: 5, z: 3 }, dir, 0);
  expect(queries).toBe(initial);
  light.update({ x: 48, z: -48 }, dir, 0);
  expect(queries - initial).toBeLessThan(initial / 8);
  expect(data[(center - 16 + width * 16) * 2]).toBe(255);
  light.update({ x: 48, z: -48 }, dir, 1);
  expect(light.uniforms.daylight.value.x).toBeLessThan(0.1);
});
