import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { stoneGLSL, type GroundMaps } from './rocks';
import { rippleGLSL, sandGLSL, sandLighting } from './sand';
import { softness } from './terrain';
import type { Landscape } from './landscape';

export const CHUNK_SIZE = 64; // m
export const CHUNK_CELLS = 32; // grid cells per side (2 m spacing)
const RADIUS = 5; // drivable chunks (mesh + collider) kept around the truck
const FAR_RADIUS = 12; // render-only coarse chunks out to here; scene fog must fully hide this distance
const FAR_CELLS = CHUNK_CELLS / 4; // 8 m spacing is plenty under the haze
const SKIRT = 8; // m a coarse chunk's edge hangs down, hiding cracks where it meets finer neighbours

type Height = (x: number, z: number) => number;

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

// Heights for chunk (cx, cz), centred at (cx, cz) * CHUNK_SIZE, in Rapier's heightfield layout
// (column-major: consecutive values walk along z). Samples sit on one world-aligned grid, so
// neighbouring chunks share their edge samples exactly: no seams.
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

export function createChunks(world: RAPIER.World, scene: THREE.Scene, landscape: Landscape, sand: GroundMaps) {
  const { height, groundColor } = landscape;
  const air = { value: new THREE.Vector2() };
  const material = createSandMaterial(sand, air);
  const color = new THREE.Color();
  const chunks = new Map<string, { cx: number; cz: number; mesh: THREE.Mesh; collider: RAPIER.Collider }>();
  const far = new Map<string, { cx: number; cz: number; mesh: THREE.Mesh }>();

  function surface(cx: number, cz: number, heights: Float32Array, cells: number, skirt: boolean) {
    const n = cells + 1;
    const step = CHUNK_SIZE / cells;
    const x0 = (cx - 0.5) * CHUNK_SIZE;
    const z0 = (cz - 0.5) * CHUNK_SIZE;
    const at = (xi: number, zi: number) => xi >= 0 && xi < n && zi >= 0 && zi < n ? heights[zi + xi * n] : height(x0 + xi * step, z0 + zi * step);
    const s = skirt ? 1 : 0; // the skirt is one extra ring of vertices folded straight down
    const m = n + 2 * s;
    const geometry = new THREE.PlaneGeometry(1, 1, m - 1, m - 1).rotateX(-Math.PI / 2);
    const { position, normal } = geometry.attributes;
    const colors = new Float32Array(m * m * 3);
    const surfaceType = new Float32Array(m * m * 4);
    // Plane vertices run x-fastest from -z to +z; heights run z-fastest.
    for (let zi = 0; zi < m; zi++) {
      for (let xi = 0; xi < m; xi++) {
        const i = Math.min(Math.max(xi - s, 0), cells);
        const j = Math.min(Math.max(zi - s, 0), cells);
        const v = xi + zi * m;
        const sag = i === xi - s && j === zi - s ? 0 : SKIRT;
        position.setXYZ(v, i * step - CHUNK_SIZE / 2, heights[j + i * n] - sag, j * step - CHUNK_SIZE / 2);
        // Smooth normals from central differences on the world grid, so neighbours agree at shared edges.
        normal.setXYZ(v, at(i - 1, j) - at(i + 1, j), 2 * step, at(i, j - 1) - at(i, j + 1));
        const soft = softness(heights[j + i * n], at(i + 1, j), at(i - 1, j), at(i, j + 1), at(i, j - 1), step); // reuses the grid's heights
        const [r, g, b] = groundColor(x0 + i * step, z0 + j * step, soft);
        const { kind, weight, wall } = landscape.sample(x0 + i * step, z0 + j * step);
        surfaceType[v * 4] = kind === 2 ? weight : 0;
        surfaceType[v * 4 + 1] = kind === 3 ? weight : 0;
        surfaceType[v * 4 + 2] = wall * weight;
        surfaceType[v * 4 + 3] = soft;
        color.setRGB(r, g, b, THREE.SRGBColorSpace).toArray(colors, v * 3); // to linear working space
      }
    }
    geometry.normalizeNormals();
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('surfaceType', new THREE.BufferAttribute(surfaceType, 4));
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    scene.add(mesh);
    return mesh;
  }

  function remove(mesh: THREE.Mesh) {
    scene.remove(mesh);
    mesh.geometry.dispose();
  }

  function add(cx: number, cz: number) {
    const heights = chunkHeights(height, cx, cz);
    const mesh = surface(cx, cz, heights, CHUNK_CELLS, false);
    mesh.receiveShadow = mesh.castShadow = true;
    const collider = world.createCollider(
      RAPIER.ColliderDesc.heightfield(CHUNK_CELLS, CHUNK_CELLS, heights, { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE })
        .setTranslation(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE),
    );
    chunks.set(`${cx},${cz}`, { cx, cz, mesh, collider });
  }

  function addFar(cx: number, cz: number) {
    far.set(`${cx},${cz}`, { cx, cz, mesh: surface(cx, cz, chunkHeights(height, cx, cz, FAR_CELLS), FAR_CELLS, true) });
  }

  // Load chunks within RADIUS of the focus, drop ones beyond RADIUS + 1 (slack so the border doesn't thrash).
  // Coarse chunks fill every other spot out to FAR_RADIUS and never overlap a drivable one. New chunks
  // appear at the fogged rim, so spreading them over frames (budget) hides the generation cost.
  let builtX = Infinity, builtZ = Infinity;
  function update(focus: THREE.Vector3, budget = 2) {
    const fx = Math.round(focus.x / CHUNK_SIZE);
    const fz = Math.round(focus.z / CHUNK_SIZE);
    if (builtX === fx && builtZ === fz) return;
    builtX = builtZ = Infinity;
    for (const [key, c] of chunks) {
      if ((c.cx - fx) ** 2 + (c.cz - fz) ** 2 <= (RADIUS + 1) ** 2) continue;
      remove(c.mesh);
      world.removeCollider(c.collider, false);
      chunks.delete(key);
      addFar(c.cx, c.cz); // straight away, so no hole opens; a coarse chunk is ~1/15 the work
    }
    for (const [key, c] of far) {
      if ((c.cx - fx) ** 2 + (c.cz - fz) ** 2 <= (FAR_RADIUS + 1) ** 2) continue;
      remove(c.mesh);
      far.delete(key);
    }
    let farBudget = budget * 4;
    for (let dx = -FAR_RADIUS; dx <= FAR_RADIUS; dx++) {
      for (let dz = -FAR_RADIUS; dz <= FAR_RADIUS; dz++) {
        const key = `${fx + dx},${fz + dz}`;
        const d2 = dx * dx + dz * dz;
        if (budget > 0 && d2 <= RADIUS * RADIUS && !chunks.has(key)) {
          if (far.has(key)) remove(far.get(key)!.mesh);
          far.delete(key);
          add(fx + dx, fz + dz);
          budget--;
        } else if (farBudget > 0 && d2 <= FAR_RADIUS * FAR_RADIUS && !chunks.has(key) && !far.has(key)) {
          addFar(fx + dx, fz + dz);
          farBudget--;
        }
      }
    }
    if (budget > 0 && farBudget > 0) {
      builtX = fx;
      builtZ = fz;
    }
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
