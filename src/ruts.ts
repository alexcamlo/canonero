// Centimetre-sized footprints would overwhelm a long drive. A tyre-width grid,
// sampled bilinearly, keeps the two tracks distinct without a physics mesh rebuild.
const CELL = 0.32;
const MAX_CELLS = 24576;
const key = (i: number, j: number) => i + ',' + j;
export type Rut = [number, number, number]; // cell x, z, packed (+) or excavated (−)

export function createRuts(saved: Rut[] = []) {
  const cells = new Map<string, number>();
  for (const [x, z, amount] of saved.slice(-MAX_CELLS)) cells.set(key(x, z), amount);

  function sample(x: number, z: number) {
    const u = x / CELL, v = z / CELL;
    const i = Math.floor(u), j = Math.floor(v);
    const fx = u - i, fz = v - j;
    return (1 - fz) * ((1 - fx) * (cells.get(key(i, j)) ?? 0) + fx * (cells.get(key(i + 1, j)) ?? 0))
      + fz * ((1 - fx) * (cells.get(key(i, j + 1)) ?? 0) + fx * (cells.get(key(i + 1, j + 1)) ?? 0));
  }

  function press(x: number, z: number, distance: number, spin: number, dt: number, dx = 0, dz = 0) {
    // A passing tyre packs the surface. Spinning in place hollows it out.
    if (distance < 0.001 && spin < 0.02) return;
    const count = Math.max(1, Math.min(8, Math.ceil(distance / CELL)));
    const pack = Math.min(1, distance / (CELL * count)) * 0.65 * (1 - spin);
    for (let i = count - 1; i >= 0; i--) {
      const k = key(Math.round((x - dx * i / count) / CELL), Math.round((z - dz * i / count) / CELL));
      const previous = cells.get(k) ?? 0;
      const amount = previous + pack * (1 - previous) - spin * dt / count * 2.8 * (1 + previous);
      cells.delete(k);
      cells.set(k, Math.max(-1, Math.min(1, amount)));
      if (cells.size > MAX_CELLS) cells.delete(cells.keys().next().value!);
    }
  }

  // Persist the most recent stretch, in order, even after turning around.
  function snapshot(): Rut[] {
    return Array.from(cells).slice(-4096).map(([k, amount]) => {
      const [x, z] = k.split(',').map(Number);
      return [x, z, Math.round(amount * 100) / 100];
    });
  }

  return { sample, press, snapshot };
}

export const rutSoftness = (sand: number, packed: number) =>
  Math.min(1, sand * (1 - packed * 0.65));
