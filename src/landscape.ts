import { createNoise2D } from 'simplex-noise';
import { createDrifts, createGroundColor, createHeight, createSoftness, findFlatSpot, prng, regionWeights, smooth } from './terrain';

export type Position = { x: number; z: number };
export const DISTRICT = 920;
export const SPRING_RADIUS = 9.4;
export const LAND = ['Golden dunes', 'Sandstone pass', 'Salt flats', 'Rocky plain', 'Star dunes'] as const;
type Region = 0 | 1 | 2 | 3 | 4;
const stone = [0.59, 0.45, 0.335];
const cliff = [0.72, 0.397, 0.24];
const salt = [0.904, 0.874, 0.78];

// A region fades completely into the surrounding dunes before the next cell.
// Seeded terrain and the survey map use these same world-space functions.
export function createLandscape(seed: string) {
  const dunes = createHeight(seed);
  const drifts = createDrifts(seed);
  // Keep the original firm starting basin and the survey's seed origin.
  const spawn = findFlatSpot(dunes, createSoftness(dunes), 0, 0, 150, 10);
  const sand = createGroundColor(seed);
  const duneWeights = regionWeights(seed);
  const random = prng(seed + '/bedrock');
  const noise = createNoise2D(random);
  const phase = random() * Math.PI * 2;
  const hash = Math.floor(random() * 0x7fffffff);
  const pass = (dx: number) => 64 * Math.sin(dx / 106 + phase) + 19 * Math.sin(dx / 38 + phase * 3);

  function district(i: number, j: number): Region {
    if (i === 0 && j === 0) return 0;
    // The neighbouring districts put all four detours within a couple of minutes.
    if (i === 1 && j === 0) return 1;
    if (i === 0 && j === -1) return 2;
    if (i === 0 && j === 1) return 3;
    if (i === -1 && j === 0) return 4;
    let h = hash ^ Math.imul(i, 0x51d7348d) ^ Math.imul(j, 0x6859f2ad);
    h = Math.imul(h ^ h >>> 16, 0x45d9f3b);
    return (Math.abs(h ^ h >>> 16) % 5) as Region;
  }

  const field = { kind: 0 as Region, weight: 0, wall: 0, dx: 0, dz: 0 };
  function sample(x: number, z: number) {
    const i = Math.round(x / DISTRICT), j = Math.round(z / DISTRICT);
    const kind = district(i, j);
    const dx = x - i * DISTRICT, dz = z - j * DISTRICT;
    field.dx = dx;
    field.dz = dz;
    field.kind = kind;
    field.weight = field.wall = 0;
    if (kind === 0) return field;
    const edge = Math.max(Math.abs(dx), Math.abs(dz));
    const radius = Math.sqrt(dx * dx + dz * dz) + 52 * noise(x * 0.002, z * 0.002);
    field.weight = smooth((458 - radius) / 244) * smooth((460 - edge) / 82);
    if (kind === 1 && field.weight > 0) {
      // Interlocking bends leave an uninterrupted, driveable line through the walls.
      const turn = pass(dx);
      const bank = Math.abs(dz - turn) + 5.5 * noise(x / 56, z / 53) + 1.6 * noise(x / 18, z / 19);
      const foot = smooth((bank - 13) / 38);
      const face = smooth((bank - 23) / 15);
      field.wall = (foot * 0.41 + face * 0.59) * (1 - smooth((bank - 68) / 93));
    }
    return field;
  }

  function duneOffset(x: number, z: number, area = sample(x, z)) {
    const sand = area.kind === 4 ? 1 : 1 - area.weight;
    if (!sand) return 0;
    const distance = Math.sqrt((x - spawn.x) ** 2 + (z - spawn.z) ** 2);
    return sand * smooth((distance - 60) / 64) * drifts(x, z);
  }

  function height(x: number, z: number) {
    const area = sample(x, z);
    const { kind, weight, wall, dx, dz } = area;
    const drift = duneOffset(x, z, area);
    if (weight === 0) return dunes(x, z) + drift;
    let bed = 0;
    if (kind === 1) {
      const relief = 29 + 10 * noise(x / 134, z / 125) + 3 * noise(x / 24, z / 23);
      bed = 2.2 * noise(x / 163, z / 168) + wall * relief + 1.7 * smooth((wall - 0.45) * 13)
        + wall * (0.65 * noise(x / 7.1, z / 8.6) + 0.28 * noise(x / 3.8, z / 4.5));
    } else if (kind === 2) {
      bed = -3 + 0.063 * noise(x / 34, z / 39);
    } else if (kind === 3) {
      // A low spring at the heart of this gravel plain keeps the waterline level.
      const d = Math.hypot(dx / 1.5, dz) + noise(dx / 13, dz / 11) * 1.03 + noise(dx / 5, dz / 6) * 0.27;
      const basin = -0.65 + 1.1 * smooth((d - 4.2) / 4.8);
      const hills = 4.5 * noise(x / 195, z / 262) + 0.35 * noise(x / 19, z / 20) + 0.065 * noise(x / 4, z / 4);
      bed = basin + smooth((d - 15) / 49) * (hills - basin);
    } else {
      const r = Math.hypot(dx, dz);
      const angle = Math.atan2(dz, dx);
      const arms = Math.cos(5 * angle + r / 156 + phase);
      bed = 106 * (1 - smooth(r / 338)) + Math.min(1, r / 100) * (10 * arms + 5 * noise(x / 105, z / 110));
    }
    return (weight === 1 ? bed : weight * bed + (1 - weight) * dunes(x, z)) + drift;
  }

  const loose = createSoftness(height);
  function softness(x: number, z: number) {
    const { weight, kind, wall, dx, dz } = sample(x, z);
    const sand = loose(x, z);
    if (kind === 2) return sand * (1 - weight);
    if (kind === 3) return Math.hypot(dx / 1.5, dz) < 8 ? 0.8 : sand * (1 - weight * 0.82);
    return sand * (1 - wall * weight * 0.95);
  }

  function groundColor(x: number, z: number, soft: number, out?: [number, number, number]) {
    const color = sand(x, z, soft, out);
    const { kind, weight, wall, dx, dz } = sample(x, z);
    const target = kind === 2 ? salt : kind === 3 ? stone : cliff;
    const blend = kind === 1 ? weight * smooth(wall * 3.4) : kind === 2 || kind === 3 ? weight : 0;
    for (let c = 0; c < 3; c++) color[c] += blend * (target[c] - color[c]);
    if (kind === 3 && Math.abs(dx) < 38 && Math.abs(dz) < 28) {
      const shore = Math.hypot(dx / 1.5, dz) + noise(dx / 13, dz / 11);
      const wet = (1 - smooth((shore - 5) / 5)) * 0.46;
      const grass = smooth((shore - 6) / 3) * (1 - smooth((shore - 10) / 8)) * (0.5 + 0.46 * noise(x / 5, z / 6));
      color[0] *= 1 - wet - grass * 0.37;
      color[1] *= 1 - wet + grass * 0.1;
      color[2] *= 1 - wet - grass * 0.33;
    }
    return color;
  }

  function region(x: number, z: number): Region {
    const { kind, weight } = sample(x, z);
    if (weight > 0.44) return kind;
    return duneWeights(x, z)[2] > 0.62 ? 4 : 0;
  }

  // Match the sand mask used when shading the terrain, including the
  // drivable sandy floor between the sandstone walls.
  function sandCover(x: number, z: number) {
    const { kind, weight, wall } = sample(x, z);
    if (kind === 2 || kind === 3) return 1 - weight;
    return 1 - smooth((wall * weight - 0.014) / 0.466);
  }

  // Only the spring has a water plane. Salt flats and low dunes can also
  // have negative elevations, but their tyre contacts stay dry.
  function waterDepth(x: number, y: number, z: number) {
    if (y >= 0) return 0;
    const { kind, dx, dz } = sample(x, z);
    return kind === 3 && Math.hypot(dx / 1.5, dz) < SPRING_RADIUS ? -y : 0;
  }
  return { seed, height, softness, groundColor, district, region, sample, pass, waterDepth, spawn, duneOffset, sandCover };
}
export type Landscape = ReturnType<typeof createLandscape>;
