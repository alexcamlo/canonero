import type { Landscape } from './landscape';
import { softness } from './terrain';

export const CHUNK_SIZE = 64;
export const CHUNK_CELLS = 32;
export const FAR_CELLS = CHUNK_CELLS / 4;
const SKIRT = 8; // metres; hides cracks where coarse and fine edges meet

export type Height = (x: number, z: number) => number;
export type ChunkRequest = { cx: number; cz: number; fine: boolean };
export type ChunkData = {
  heights: Float32Array<ArrayBuffer>;
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  colors: Float32Array<ArrayBuffer>;
  surfaceType: Float32Array<ArrayBuffer>;
};
export type TerrainJob = { id: number; seed: string; chunk: ChunkRequest };
export type TerrainResult = { id: number; data: ChunkData };

// Column-major for Rapier. Samples sit on one world-aligned grid, so neighbours
// share their edge samples exactly.
export function chunkHeights(height: Height, cx: number, cz: number, cells = CHUNK_CELLS) {
  const n = cells + 1;
  const step = CHUNK_SIZE / cells;
  const x0 = (cx - 0.5) * CHUNK_SIZE;
  const z0 = (cz - 0.5) * CHUNK_SIZE;
  const heights = new Float32Array(n * n);
  for (let xi = 0; xi < n; xi++) {
    for (let zi = 0; zi < n; zi++) heights[zi + xi * n] = height(x0 + xi * step, z0 + zi * step);
  }
  return heights;
}

// Vertex colors are stored in Three's linear sRGB working space.
function linearSRGB(c: number) {
  return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function buildChunk(landscape: Landscape, { cx, cz, fine }: ChunkRequest): ChunkData {
  const cells = fine ? CHUNK_CELLS : FAR_CELLS;
  const n = cells + 1;
  const s = fine ? 0 : 1;
  const m = n + 2 * s;
  const step = CHUNK_SIZE / cells;
  const x0 = (cx - 0.5) * CHUNK_SIZE;
  const z0 = (cz - 0.5) * CHUNK_SIZE;
  const { height, sample, groundColor } = landscape;
  const heights = chunkHeights(height, cx, cz, cells);
  const positions = new Float32Array(m * m * 3);
  const normals = new Float32Array(m * m * 3);
  const colors = new Float32Array(m * m * 3);
  const surfaceType = new Float32Array(m * m * 4);
  const rgb: [number, number, number] = [0, 0, 0];
  const at = (i: number, j: number) => i >= 0 && i < n && j >= 0 && j < n
    ? heights[j + i * n]
    : height(x0 + i * step, z0 + j * step);

  // Row-major for Three; the mesh and collider use the same height samples.
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const v = i + s + (j + s) * m;
      const h = heights[j + i * n];
      const xp = at(i + 1, j), xm = at(i - 1, j), zp = at(i, j + 1), zm = at(i, j - 1);
      const dx = Math.fround(xm - xp), dz = Math.fround(zm - zp), up = 2 * step;
      const scale = 1 / Math.sqrt(dx * dx + up * up + dz * dz);
      positions[v * 3] = i * step - CHUNK_SIZE / 2;
      positions[v * 3 + 1] = h;
      positions[v * 3 + 2] = j * step - CHUNK_SIZE / 2;
      normals[v * 3] = dx * scale;
      normals[v * 3 + 1] = up * scale;
      normals[v * 3 + 2] = dz * scale;

      const soft = softness(h, xp, xm, zp, zm, step);
      groundColor(x, z, soft, rgb);
      const { kind, weight, wall } = sample(x, z);
      surfaceType[v * 4] = kind === 2 ? weight : 0;
      surfaceType[v * 4 + 1] = kind === 3 ? weight : 0;
      surfaceType[v * 4 + 2] = wall * weight;
      surfaceType[v * 4 + 3] = soft;
      colors[v * 3] = linearSRGB(rgb[0]);
      colors[v * 3 + 1] = linearSRGB(rgb[1]);
      colors[v * 3 + 2] = linearSRGB(rgb[2]);
    }
  }

  if (!fine) {
    // Fold one extra ring straight down, copying the edge's shaded attributes.
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) {
        if (i > 0 && i < m - 1 && j > 0 && j < m - 1) continue;
        const edge = Math.min(Math.max(i, 1), n) + Math.min(Math.max(j, 1), n) * m;
        const v = i + j * m;
        positions.copyWithin(v * 3, edge * 3, edge * 3 + 3);
        positions[v * 3 + 1] -= SKIRT;
        normals.copyWithin(v * 3, edge * 3, edge * 3 + 3);
        colors.copyWithin(v * 3, edge * 3, edge * 3 + 3);
        surfaceType.copyWithin(v * 4, edge * 4, edge * 4 + 4);
      }
    }
  }

  return { heights, positions, normals, colors, surfaceType };
}
