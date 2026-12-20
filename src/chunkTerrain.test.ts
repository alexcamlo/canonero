import RAPIER from '@dimforge/rapier3d-compat';
import { Color, Mesh, Scene, SRGBColorSpace, Vector3 } from 'three';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { buildChunk, CHUNK_CELLS, CHUNK_SIZE, FAR_CELLS, type TerrainJob, type TerrainResult } from './chunkTerrain';
import { createChunks } from './chunks';
import { createLandscape } from './landscape';
import type { GroundMaps } from './rocks';
import { softness } from './terrain';

const landscape = createLandscape('terrain-streaming');
beforeAll(async () => { await RAPIER.init(); });
afterEach(() => vi.unstubAllGlobals());

test('render data matches the seeded heightfield, biome colors, and neighbouring chunks', () => {
  const fine = buildChunk(landscape, { cx: 0, cz: -14, fine: true });
  const east = buildChunk(landscape, { cx: 1, cz: -14, fine: true });
  const coarse = buildChunk(landscape, { cx: 0, cz: -14, fine: false });
  const n = CHUNK_CELLS + 1;
  const step = CHUNK_SIZE / CHUNK_CELLS;
  const i = 12, j = 20, v = i + j * n;
  const x = i * step - CHUNK_SIZE / 2, z = j * step - CHUNK_SIZE / 2 - 14 * CHUNK_SIZE;
  const h = fine.heights[j + i * n];
  const xp = fine.heights[j + (i + 1) * n], xm = fine.heights[j + (i - 1) * n];
  const zp = fine.heights[j + 1 + i * n], zm = fine.heights[j - 1 + i * n];
  const soft = softness(h, xp, xm, zp, zm, step);
  const normal = new Vector3(xm - xp, 2 * step, zm - zp).normalize();
  const [r, g, b] = landscape.groundColor(x, z, soft);
  const color = new Color().setRGB(r, g, b, SRGBColorSpace);
  const { weight } = landscape.sample(x, z);
  expect(fine.positions[v * 3 + 1]).toBe(Math.fround(landscape.height(x, z)));
  expect(fine.normals.slice(v * 3, v * 3 + 3)).toEqual(Float32Array.from(normal.toArray()));
  expect(fine.colors.slice(v * 3, v * 3 + 3)).toEqual(Float32Array.from(color.toArray()));
  expect(fine.surfaceType.slice(v * 4, v * 4 + 4)).toEqual(Float32Array.of(weight, 0, 0, soft));

  for (let row = 0; row < n; row++) {
    expect(fine.positions[(row * n + n - 1) * 3 + 1]).toBe(east.positions[row * n * 3 + 1]);
  }
  const m = FAR_CELLS + 3;
  const row = 3, skirt = row * m, edge = skirt + 1;
  expect(coarse.positions[edge * 3 + 1]).toBe(fine.positions[(row - 1) * 4 * n * 3 + 1]);
  expect(coarse.positions[skirt * 3 + 1]).toBe(Math.fround(coarse.positions[edge * 3 + 1] - 8));
  expect(coarse.colors.slice(skirt * 3, skirt * 3 + 3)).toEqual(coarse.colors.slice(edge * 3, edge * 3 + 3));
});

class TestWorker {
  static current: TestWorker;
  jobs: TerrainJob[] = [];
  onmessage!: (result: { data: TerrainResult }) => void;
  onerror!: () => void;
  terminate = vi.fn();

  constructor() { TestWorker.current = this; }
  postMessage(job: TerrainJob) { this.jobs.push(job); }
  complete(jobs: TerrainJob[]) {
    for (const { id, chunk } of jobs) this.onmessage({ data: { id, data: buildChunk(landscape, chunk) } });
  }
}

function setup() {
  vi.stubGlobal('Worker', TestWorker);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const scene = new Scene();
  const chunks = createChunks(world, scene, landscape, {} as GroundMaps);
  const focus = new Vector3();
  const mesh = (x: number, z: number) => scene.children.find(c => c.position.x === x * CHUNK_SIZE && c.position.z === z * CHUNK_SIZE) as Mesh | undefined;
  chunks.update(focus, Infinity);
  return { world, scene, focus, chunks, mesh, worker: TestWorker.current };
}

test('provisions startup ground, prioritizes fine jobs, bounds the queue and ignores stale results after a jump', () => {
  const { world, chunks, focus, worker, mesh } = setup();
  try {
    expect(world.colliders.len()).toBe(9);
    expect(mesh(0, 0)?.castShadow).toBe(true);
    expect(mesh(12, 0)?.castShadow).toBe(false);
    for (let i = 0; i < 10; i++) chunks.update(focus);
    expect(worker.jobs).toHaveLength(8);
    expect(worker.jobs[0]).toMatchObject({ seed: landscape.seed, chunk: { fine: true } });
    const first = worker.jobs.shift()!;
    const { cx, cz } = first.chunk;
    expect(cx * cx + cz * cz).toBe(4);
    expect(mesh(cx, cz)?.castShadow).toBe(false);
    worker.complete([first]);
    chunks.update(focus);
    expect(mesh(cx, cz)?.castShadow).toBe(true);
    expect(world.colliders.len()).toBe(10);

    focus.x = 40 * CHUNK_SIZE;
    chunks.update(focus);
    expect(mesh(40, 0)?.castShadow).toBe(true);
    expect(mesh(52, 0)?.castShadow).toBe(false);
    worker.complete(worker.jobs.splice(0));
    chunks.update(focus);
    expect(mesh(cx, cz)).toBeUndefined();
    expect(worker.jobs[0].chunk.cx).toBeGreaterThan(35);

    worker.onerror();
    expect(worker.terminate).toHaveBeenCalledOnce();
    chunks.update(focus);
    expect(world.colliders.len()).toBe(10);
  } finally {
    world.free();
  }
});

test('recovers from a stalled worker and ignores its late terrain replies', () => {
  let now = 0;
  vi.stubGlobal('performance', { now: () => now });
  const { world, chunks, focus, worker, mesh } = setup();
  try {
    const first = worker.jobs[0].chunk;
    now = 4900;
    chunks.update(focus);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(mesh(first.cx, first.cz)?.castShadow).toBe(false);

    now = 5100;
    chunks.update(focus);
    expect(worker.terminate).toHaveBeenCalledOnce();
    const replacement = mesh(first.cx, first.cz);
    expect(replacement?.castShadow).toBe(true);
    worker.complete(worker.jobs);
    chunks.update(focus);
    expect(mesh(first.cx, first.cz)).toBe(replacement);
    expect(world.colliders.len()).toBe(11); // nine immediate chunks, one synchronous install per update
  } finally {
    world.free();
  }
});

test('keeps fine terrain installed until its coarse replacement arrives', () => {
  const { world, scene, chunks, focus, worker, mesh } = setup();
  try {
    focus.x = 5 * CHUNK_SIZE;
    chunks.update(focus);
    worker.complete(worker.jobs.splice(0));
    const previous = mesh(0, 0)!;
    focus.x = 7 * CHUNK_SIZE;
    chunks.update(focus);
    expect(mesh(0, 0)).toBe(previous);
    let replacement: TerrainJob | undefined;
    for (let i = 0; i < 8 && !replacement; i++) {
      const jobs = worker.jobs.splice(0);
      replacement = jobs.find(({ chunk }) => !chunk.fine && chunk.cx === 0 && chunk.cz === 0);
      worker.complete(jobs);
      chunks.update(focus);
    }
    expect(replacement).toBeDefined();
    expect(mesh(0, 0)?.castShadow).toBe(false);
    expect(scene.children).not.toContain(previous);
  } finally {
    world.free();
  }
});
