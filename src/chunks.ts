import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { stoneGLSL, type GroundMaps } from './rocks';
import { rippleGLSL, sandGLSL, sandLighting } from './sand';
import {
  buildChunk, CHUNK_CELLS, CHUNK_SIZE, FAR_CELLS,
  type ChunkData, type ChunkRequest, type Height, type TerrainJob, type TerrainResult,
} from './chunkTerrain';
import type { Landscape } from './landscape';

export { CHUNK_CELLS, CHUNK_SIZE, chunkHeights } from './chunkTerrain';

const RADIUS = 5; // drivable chunks (mesh + collider) kept around the truck
const FAR_RADIUS = 12; // fog hides the boundary of the coarse render-only terrain
const QUEUE_LIMIT = 8;
const WORKER_TIMEOUT = 5000;

const offsets: { dx: number; dz: number; d2: number }[] = [];
for (let dz = -FAR_RADIUS; dz <= FAR_RADIUS; dz++) {
  for (let dx = -FAR_RADIUS; dx <= FAR_RADIUS; dx++) {
    const d2 = dx * dx + dz * dz;
    if (d2 <= FAR_RADIUS ** 2) offsets.push({ dx, dz, d2 });
  }
}
offsets.sort((a, b) => a.d2 - b.d2);

function chunkKey(cx: number, cz: number) {
  return `${cx},${cz}`;
}

function topology(cells: number) {
  const plane = new THREE.PlaneGeometry(1, 1, cells, cells);
  return { index: plane.index!.array, uv: plane.attributes.uv.array };
}

// Gravel and sliding grains sit on the rendered triangle. Sampling the
// continuous height instead can leave them hovering above sharp crests.
export function groundAt(height: Height, x: number, z: number, normal?: THREE.Vector3) {
  const step = CHUNK_SIZE / CHUNK_CELLS;
  const x0 = Math.floor(x / step) * step, z0 = Math.floor(z / step) * step;
  const a = height(x0 + step, z0), b = height(x0, z0 + step);
  const right = x - x0 + z - z0 > step;
  const h = right ? height(x0 + step, z0 + step) : height(x0, z0);
  const dx = right ? h - b : a - h, dz = right ? h - a : b - h;
  normal?.set(-dx, step, -dz).normalize();
  return a + (dx * (x - x0 - step) + dz * (z - z0)) / step;
}

type LoadedChunk = { cx: number; cz: number; mesh: THREE.Mesh; collider?: RAPIER.Collider };
type PendingChunk = { chunk: ChunkRequest; data?: ChunkData };

export function createChunks(world: RAPIER.World, scene: THREE.Scene, landscape: Landscape, sand: GroundMaps) {
  const air = { value: new THREE.Vector2() };
  const material = createSandMaterial(sand, air);
  const fineTopology = topology(CHUNK_CELLS);
  const coarseTopology = topology(FAR_CELLS + 2); // skirt adds a cell at each edge
  const loaded = new Map<string, LoadedChunk>();
  const pending = new Map<number, PendingChunk>();
  const queued = new Set<string>();
  let nextId = 0;
  let lastResultAt = 0;
  let worker: Worker | undefined;
  let fx = Infinity, fz = Infinity;
  let settled = false;

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    pending.clear();
    queued.clear();
  }

  try {
    const terrainWorker = new Worker(new URL('./chunkTerrain.worker.ts', import.meta.url), { type: 'module' });
    worker = terrainWorker;
    terrainWorker.onmessage = ({ data: { id, data } }: MessageEvent<TerrainResult>) => {
      const job = pending.get(id);
      if (job) {
        job.data = data;
        lastResultAt = performance.now();
      }
    };
    terrainWorker.onerror = terrainWorker.onmessageerror = () => {
      if (worker === terrainWorker) stopWorker();
    };
  } catch {
    // Module workers may be unavailable or blocked by the hosting page.
  }

  function remove(chunk: LoadedChunk) {
    scene.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
    if (chunk.collider) world.removeCollider(chunk.collider, false);
  }

  function install({ cx, cz, fine }: ChunkRequest, data: ChunkData) {
    const { index, uv } = fine ? fineTopology : coarseTopology;
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geometry.setAttribute('surfaceType', new THREE.BufferAttribute(data.surfaceType, 4));
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    mesh.receiveShadow = mesh.castShadow = fine;
    const collider = fine ? world.createCollider(
      RAPIER.ColliderDesc.heightfield(CHUNK_CELLS, CHUNK_CELLS, data.heights, { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE })
        .setTranslation(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE),
    ) : undefined;
    scene.add(mesh);

    const key = chunkKey(cx, cz);
    const previous = loaded.get(key);
    if (previous) remove(previous);
    loaded.set(key, { cx, cz, mesh, collider });
  }

  function loadNow(chunk: ChunkRequest) {
    install(chunk, buildChunk(landscape, chunk));
  }

  function needs(cx: number, cz: number, fine: boolean, d2: number) {
    const current = loaded.get(chunkKey(cx, cz));
    if (fine) return d2 <= RADIUS ** 2 && !current?.collider;
    // Keep an existing drivable chunk until its coarse replacement arrives.
    return d2 <= FAR_RADIUS ** 2 && (!current || (d2 > (RADIUS + 1) ** 2 && !!current.collider));
  }

  function queue(chunk: ChunkRequest) {
    const id = nextId++;
    const job: TerrainJob = { id, seed: landscape.seed, chunk };
    if (pending.size === 0) lastResultAt = performance.now();
    try {
      worker!.postMessage(job);
    } catch {
      stopWorker();
      return false;
    }
    pending.set(id, { chunk });
    queued.add(chunkKey(chunk.cx, chunk.cz));
    return true;
  }

  function collect(fineBudget: number, coarseBudget: number) {
    for (const [id, { chunk, data }] of pending) {
      if (!data) continue;
      const { cx, cz, fine } = chunk;
      const wanted = needs(cx, cz, fine, (cx - fx) ** 2 + (cz - fz) ** 2);
      if (wanted && (fine ? fineBudget <= 0 : coarseBudget <= 0)) continue;
      pending.delete(id);
      queued.delete(chunkKey(cx, cz));
      if (!wanted) continue;
      install(chunk, data);
      if (fine) fineBudget--;
      else coarseBudget--;
    }
  }

  function fill(fine: boolean, budget: number) {
    let remaining = false;
    for (const { dx, dz, d2 } of offsets) {
      if (fine && d2 > RADIUS ** 2) break;
      const cx = fx + dx, cz = fz + dz;
      if (!needs(cx, cz, fine, d2)) continue;
      if (budget <= 0 || queued.has(chunkKey(cx, cz)) || pending.size >= QUEUE_LIMIT) {
        remaining = true;
        continue;
      }
      const chunk = { cx, cz, fine };
      if (worker && queue(chunk)) remaining = true;
      else loadNow(chunk);
      budget--;
    }
    return remaining;
  }

  function update(focus: THREE.Vector3, budget = 2) {
    const x = Math.round(focus.x / CHUNK_SIZE), z = Math.round(focus.z / CHUNK_SIZE);
    if (x !== fx || z !== fz) {
      const jump = Math.max(Math.abs(x - fx), Math.abs(z - fz)) > RADIUS;
      fx = x;
      fz = z;
      settled = false;
      for (const [key, c] of loaded) {
        if ((c.cx - fx) ** 2 + (c.cz - fz) ** 2 <= (FAR_RADIUS + 1) ** 2) continue;
        remove(c);
        loaded.delete(key);
      }
      // Startup/teleport must have ground under the truck before physics runs.
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = fx + dx, cz = fz + dz;
          if (!loaded.get(chunkKey(cx, cz))?.collider) loadNow({ cx, cz, fine: true });
        }
      }
      // Fill the visible horizon on the first frame and after a discontinuous move.
      // During ordinary driving the worker streams new chunks at the fogged rim.
      if (jump) {
        for (const { dx, dz } of offsets) {
          const cx = fx + dx, cz = fz + dz;
          if (!loaded.has(chunkKey(cx, cz))) loadNow({ cx, cz, fine: false });
        }
      }
    }

    if (settled || budget <= 0) return;
    if (worker && performance.now() - lastResultAt > WORKER_TIMEOUT && [...pending.values()].some(job => !job.data)) {
      stopWorker();
    }
    const fineBudget = Math.min(budget, 2);
    collect(fineBudget, fineBudget * 4);
    const fineRemaining = fill(true, worker ? fineBudget : Math.min(fineBudget, 1));
    const coarseRemaining = fill(false, Math.min(QUEUE_LIMIT - fineBudget, fineBudget * 4));
    settled = !fineRemaining && !coarseRemaining && pending.size === 0;
  }

  return { update, atmosphere: (time: number, heat: number) => air.value.set(time, heat) };
}

// Sand: rough PBR, with wind ripples (crests across the +x wind) shaded in near the camera and broad tone drift.
function createSandMaterial(sand: GroundMaps, air: { value: THREE.Vector2 }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sand, { air });
    shader.vertexShader = 'attribute vec4 surfaceType; varying vec3 vWorld; varying vec4 vSurface;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vSurface = surfaceType;
      vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = `
      varying vec3 vWorld;
      varying vec4 vSurface;
      uniform vec2 air;
      uniform vec3 rockGrid;
      uniform sampler2D rockShade;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      ${sandGLSL}
      ${stoneGLSL}
      ${rippleGLSL}
      float crust(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = fract(p);
        vec2 best = vec2(5.0);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 d = vec2(float(i), float(j));
          vec2 k = cell + d;
          vec2 diff = d + 0.1 + 0.8 * vec2(hash(k), hash(k + 17.4)) - f;
          float r = dot(diff, diff);
          best = vec2(min(best.x, r), min(best.y, max(best.x, r)));
        }
        return sqrt(best.y) - sqrt(best.x);
      }
    ` + sandLighting(shader.fragmentShader)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 st = vWorld.xz;
        float grit = vnoise(st * 2.8);
        float cliff = smoothstep(0.014, 0.48, vSurface.z);
        float cover = 1. - max(max(vSurface.x, vSurface.y), cliff);
        vec3 scan = sandSample(st);
        float coarse = mix(0.57, 0.19, vSurface.w);
        float stain = vnoise(st * vec2(.036, .064)) - 0.5;
        float drift = vnoise(st * vec2(.39, .061) + 2.8 * stain) - 0.5;
        diffuseColor.rgb *= mix(vec3(1.), vec3(1. + coarse * (scan.z - 1.) + 0.055 * drift) +
          vec3(0.068, 0.152, 0.225) * stain, cover);
        diffuseColor.rgb *= 1.0 + vSurface.y * (0.29 * (grit - 0.5) - 0.17 * smoothstep(0.74, 0.95, grit));
        float seam = 0.0;
        if (vSurface.x > 0.02) {
          float edge = crust(st * 0.91 + 0.056 * (grit - 0.5));
          seam = (1.0 - smoothstep(0.0, 0.037, edge)) * (1.0 - smoothstep(21.0, 72.0, length(vWorld-cameraPosition)));
          diffuseColor.rgb *= 1.0 - vSurface.x * (0.22 * seam - 0.055 * (grit - 0.5));
        }`)
      .replace('#include <opaque_fragment>', `
        vec2 uv = (vWorld.xz - rockGrid.xy) * rockGrid.z;
        float contact = texture2D(rockShade, uv + .5).r;
        outgoingLight *= 1. - .82 * contact * (1. - smoothstep(.34, .44, max(abs(uv.x), abs(uv.y))));
        // A grazing-angle mirage confined to hot salt pans, without a screen pass.
        float distanceXZ = length(cameraPosition.xz - vWorld.xz);
        float grazing = 1.0 - smoothstep(0.014, 0.078, abs(cameraPosition.y - vWorld.y) / max(distanceXZ, 1.0));
        float shimmer = vnoise(vec2(distanceXZ * 0.39 - air.x, vWorld.z * 0.037 + 0.14 * air.x));
        float heat = air.y * vSurface.x * grazing * smoothstep(46.0, 170.0, distanceXZ);
        outgoingLight = mix(outgoingLight, vec3(0.72, 0.88, 1.04), heat * (0.42 + 0.44 * shimmer));
        #include <opaque_fragment>`)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 up = (vec4(normal, 0.0) * viewMatrix).xyz; // world-space normal
        vec2 relief = cover * coarse * scan.xy - sandRipples(st, up.y, cover);
        if (cliff > 0.) {
          // Break up the exposed sandstone in all directions. Use larger
          // fractures on the cliff and retain metre-scale grain up close.
          vec2 face = st + vWorld.y * vec2(.37, -.61);
          float wear = vnoise(face * .086) - .5;
          float oxide = vnoise(face * .24 + wear) - .5;
          vec3 p = vWorld * .083 + vec3(wear, oxide, -wear) * .28;
          vec4 stone = stoneSample(p, up);
          float detail = 1. - smoothstep(16., 65., length(cameraPosition - vWorld));
          if (detail > 0.) stone += stoneSample(vWorld / 2.4, up) * (.58 * detail);
          vec3 tint = vec3(.91 + .82 * stone.w + .35 * wear) + oxide * vec3(.12, .29, .38);
          diffuseColor.rgb *= mix(vec3(1.), max(vec3(.24), tint), cliff);
          up += cliff * (.88 * stone.xyz + vec3(oxide, wear, -oxide) * .25);
        }
        up = normalize(up + vec3(relief.x, 0., relief.y));
        up = normalize(up + vec3(seam * 0.083, 0.0, seam * -0.024));
        normal = normalize((viewMatrix * vec4(up, 0.0)).xyz);`);
  };
  return material;
}
