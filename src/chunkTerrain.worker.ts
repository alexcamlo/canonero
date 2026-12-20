import { buildChunk, type TerrainJob, type TerrainResult } from './chunkTerrain';
import { createLandscape, type Landscape } from './landscape';

let landscape: Landscape | undefined;

// The worker and synchronous fallback share this mesh builder and seed.
self.addEventListener('message', ({ data: { id, seed, chunk } }: MessageEvent<TerrainJob>) => {
  if (landscape?.seed !== seed) landscape = createLandscape(seed);
  const data = buildChunk(landscape, chunk);
  const result: TerrainResult = { id, data };
  const transfer = [data.heights.buffer, data.positions.buffer, data.normals.buffer, data.colors.buffer, data.surfaceType.buffer];
  self.postMessage(result, { transfer });
});
