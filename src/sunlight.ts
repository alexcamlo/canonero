import * as THREE from 'three';
import { smooth } from './terrain';

type Height = (x: number, z: number) => number;
type Direction = Pick<THREE.Vector3, 'x' | 'y' | 'z'>;

// Sweep from the sunward edge. Each sample inherits the interpolated height
// of the previous row's shadow, less the drop of the ray across one cell.
// R stores terrain shade, G stores shelter from the surrounding slopes.
export function castShadows(heights: Float32Array, light: Direction, size: number, step: number, map: Uint8Array) {
  const horizontal = Math.abs(light.x) >= Math.abs(light.z);
  const major = horizontal ? light.x : light.z;
  const minor = horizontal ? light.z : light.x;
  const stride = horizontal ? 1 : size;
  const across = horizontal ? size : 1;
  const side = minor < 0 ? -1 : 1;
  const run = Math.max(0.00001, Math.abs(major));
  const drop = Math.max(0, light.y) * step / run;
  const fraction = Math.abs(minor) / run;
  const skyline = new Float32Array(size);
  // Walk the row so the two skyline values we read have not yet been replaced.
  for (let row = 0; row < size; row++) {
    const start = (major > 0 ? size - 1 - row : row) * stride;
    for (let i = 0; i < size; i++) {
      const col = side > 0 ? i : size - 1 - i;
      const p = start + col * across;
      const h = heights[p];
      const next = i === size - 1 ? skyline[col] : skyline[col + side];
      const ray = row ? skyline[col] + (next - skyline[col]) * fraction - drop : h;
      skyline[col] = Math.max(h, ray);
      map[p * 2] = 255 * smooth((ray - h - 0.03) / 0.84);
    }
  }
}

const SIZE = 321;
const STEP = 3;
const SHIFT = 16;

export function createSunlight(height: Height) {
  const pixels = new Uint8Array(SIZE * SIZE * 2);
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RGFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  const center = new THREE.Vector3(Infinity, Infinity, 1 / (SIZE * STEP));
  const previous = new THREE.Vector3();
  const daylight = new THREE.Vector2();
  let grid = new Float32Array(SIZE * SIZE);
  let spare = new Float32Array(grid.length);

  function scroll(cx: number, cz: number) {
    // Reuse the overlapping part of the world grid as the vehicle moves.
    const dx = (cx - center.x) / STEP, dz = (cz - center.y) / STEP;
    const half = (SIZE - 1) / 2;
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const x = i + dx, z = j + dz;
      spare[j * SIZE + i] = x >= 0 && z >= 0 && x < SIZE && z < SIZE
        ? grid[z * SIZE + x]
        : height(cx + (i - half) * STEP, cz + (j - half) * STEP);
    }
    [grid, spare] = [spare, grid];
    center.set(cx, cz, center.z);
    const r = 9;
    for (let j = r; j < SIZE - r; j++) for (let i = r; i < SIZE - r; i++) {
      const k = j * SIZE + i;
      const hollow = grid[k - r] + grid[k + r] + grid[k - r * SIZE] + grid[k + r * SIZE] - 4 * grid[k];
      pixels[k * 2 + 1] = Math.min(255, Math.max(0, 100 + hollow * 12));
    }
  }

  function update(p: { x: number; z: number }, light: THREE.Vector3, storm: number) {
    const sun = smooth((light.y + 0.025) / 0.145) * (1 - 0.92 * storm);
    daylight.set(sun, sun * (1 - smooth((light.y - 0.16) / 0.51)));
    if (!sun) return;
    const snap = STEP * SHIFT;
    const cx = Math.round(p.x / snap) * snap, cz = Math.round(p.z / snap) * snap;
    const moved = cx !== center.x || cz !== center.y;
    if (!moved && previous.distanceToSquared(light) < 0.000001) return;
    if (moved) scroll(cx, cz);
    castShadows(grid, light, SIZE, STEP, pixels);
    previous.copy(light);
    texture.needsUpdate = true;
  }
  return { update, uniforms: { terrainLight: { value: texture }, lightGrid: { value: center }, daylight: { value: daylight } } };
}
