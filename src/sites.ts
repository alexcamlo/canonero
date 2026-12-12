import { DISTRICT, type Landscape, type Position } from './landscape';
import { prng } from './terrain';

export const SITE_NAMES = {
  camp: 'Desert camp', acacia: 'Lone acacia', oasis: 'Palm spring', wreck: 'Buried wreck',
  caravan: 'Camel caravan', summit: 'Dune summit',
};
export type SiteKind = keyof typeof SITE_NAMES;
export type Site = Position & { id: string; kind: SiteKind; y: number };
export const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);
export const nearSite = (site: Site, point: Position) => distance(site, point) < (site.kind === 'summit' ? 14 : 38);
export type Destination = Position & { name: string };

// Offer one nearby example of each landmark, without filling in unexplored land.
export function destinations(center: Position, land: Landscape, sites: Site[]) {
  const options = new Map<string, Destination>();
  const offer = (kind: string, place: Destination) => {
    const previous = options.get(kind);
    if (distance(center, place) < 38 || (previous && distance(center, previous) <= distance(center, place))) return;
    options.set(kind, place);
  };
  for (const { kind, x, y, z } of sites) {
    const name = kind === 'summit' ? Math.round(y) + ' m summit' : SITE_NAMES[kind];
    offer(kind, { x, z, name });
  }
  const cx = Math.round(center.x / DISTRICT), cz = Math.round(center.z / DISTRICT);
  for (let i = cx - 2; i <= cx + 2; i++) for (let j = cz - 2; j <= cz + 2; j++) {
    const x = i * DISTRICT, z = j * DISTRICT;
    const kind = land.district(i, j);
    if (kind === 1) offer('canyon', { x, z: z + land.pass(0), name: 'Sandstone pass' });
    if (kind === 2) offer('salt', { x, z, name: 'Salt flats' });
  }
  return [...options.values()].sort((a, b) => distance(center, a) - distance(center, b));
}

const CELL = 314;
const kinds: SiteKind[] = ['acacia', 'camp', 'wreck', 'caravan', 'acacia', 'camp', 'summit'];
export function createSurvey(seed: string, land: Landscape, origin: Position) {
  function locate(i: number, j: number): Site | undefined {
    const id = 'site/' + i + '/' + j;
    const random = prng(seed + id);
    const first = i === 0 && j === 0;
    if (!first && random() < 0.32) return;
    let x = origin.x + i * CELL + (first ? 145 : (random() - 0.5) * 144);
    let z = origin.z + j * CELL + (first ? -18 : (random() - 0.5) * 144);
    const kind = first ? 'acacia' : kinds[Math.floor(random() * kinds.length)];
    if (kind === 'summit') {
      // Walk to the nearest actual local maximum, rather than a marker on a slope.
      for (const step of [24, 12, 6, 3]) {
        for (let k = 0; k < 3; k++) {
          const ox = x, oz = z;
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const tx = ox + dx * step, tz = oz + dz * step;
            if (land.height(tx, tz) > land.height(x, z)) { x = tx; z = tz; }
          }
        }
      }
      if (![0, 4].includes(land.region(x, z))) return;
      const y = land.height(x, z);
      if (y < 13 || y < land.height(x - 6, z) || y < land.height(x + 6, z)) return;
    } else {
      const relief = (x: number, z: number) => Math.hypot(
        land.height(x - 5, z) - land.height(x + 5, z), land.height(x, z - 5) - land.height(x, z + 5));
      let best = relief(x, z);
      const ox = x, oz = z;
      for (let k = 0; k < 28 && best > 0.33; k++) {
        const a = ox + random() * 84 - 42, b = oz + random() * 84 - 42;
        const score = relief(a, b);
        if (score < best) { best = score; x = a; z = b; }
      }
      if (!first && (best > 1.6 || distance({ x, z }, origin) < 110)) return;
    }
    const { dx, dz, kind: region } = land.sample(x, z);
    if (region === 3 && Math.hypot(dx, dz) < 70) return;
    return { id, kind, x, z, y: land.height(x, z) };
  }

  return (center: Position, radius: number) => {
    const result: Site[] = [];
    const r = Math.ceil((radius + 210) / CELL);
    const cx = Math.round((center.x - origin.x) / CELL), cz = Math.round((center.z - origin.z) / CELL);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const site = locate(i, j);
      if (site && distance(center, site) < radius) result.push(site);
    }
    const dx = Math.round(center.x / DISTRICT), dz = Math.round(center.z / DISTRICT);
    const range = Math.ceil(radius / DISTRICT);
    for (let i = dx - range; i <= dx + range; i++) for (let j = dz - range; j <= dz + range; j++) {
      const region = land.district(i, j);
      if (region !== 3 && region !== 4) continue;
      const x = i * DISTRICT, z = j * DISTRICT;
      if (distance(center, { x, z }) >= radius) continue;
      const kind = region === 3 ? 'oasis' : 'summit';
      result.push({ x, z, kind, y: land.height(x, z), id: kind + '/' + i + '/' + j });
    }
    return result;
  };
}
