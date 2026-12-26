import type { View } from './camera';
import type { Position } from './landscape';
import { distance, nearSite, SITE_NAMES, type Site } from './sites';
import type { TruckSave } from './truck';
import type { TrackSample } from './tracks';

export type RoutePoint = [number, number];
export type Journal = {
  trail: RoutePoint[]; explored: RoutePoint[]; discoveries: Site[]; pin?: Position & { name?: string };
};
export type Journey = {
  version: 1 | 2; seed: string; clock: number; elapsed: number; view: View;
  truck: TruckSave; journal: Journal; tracks: TrackSample[];
};
const PREFIX = 'canonero:journey:';
const LATEST = 'canonero:latest';
const AUDIO = 'canonero:levels';
const CELL = 64;
export const SIGHT = 208;

export function createJournal(saved?: Journal) {
  const data: Journal = saved ?? { trail: [], explored: [], discoveries: [] };
  const visited = new Set(data.discoveries.map((site) => site.id));
  const explored = new Set(data.explored.map((p) => p.join(',')));
  let gridX = Infinity, gridZ = Infinity;
  function update(p: Position, nearby: Site[]) {
    const last = data.trail.at(-1);
    if (!last || Math.hypot(last[0] - p.x, last[1] - p.z) >= 5) {
      data.trail.push([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]);
      // Keep new turns in detail and thin older samples on very long journeys.
      if (data.trail.length > 7200) data.trail = data.trail.filter((_, i) => i >= 4800 || i % 2 === 0);
    }
    const a = Math.round(p.x / CELL) * CELL, b = Math.round(p.z / CELL) * CELL;
    if (gridX !== a || gridZ !== b) {
      const key = a + ',' + b;
      if (!explored.has(key)) {
        data.explored.push([a, b]);
        explored.add(key);
      }
      gridX = a; gridZ = b;
    }
    if (data.pin && distance(p, data.pin) < 11) {
      data.pin = undefined;
      return 'Waypoint reached';
    }
    for (const site of nearby) {
      if (visited.has(site.id) || !nearSite(site, p)) continue;
      visited.add(site.id);
      data.discoveries.push(site);
      return SITE_NAMES[site.kind] + (site.kind === 'summit' ? ' · ' + Math.round(site.y) + ' m' : ' · marked on map');
    }
  }
  return { data, update };
}

const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e8;
const point = (p: Position) => p && finite(p.x) && finite(p.z);
const tuple = (a: unknown, length: number): a is number[] => Array.isArray(a) && a.length === length && a.every(finite);
const unit = (n: number) => finite(n) && n >= 0 && n <= 1;

export function decodeJourney(raw: string, seed: string): Journey | undefined {
  try {
    const data: Journey = JSON.parse(raw);
    const { truck: v, journal: j } = data;
    if ((data.version !== 1 && data.version !== 2) || data.seed !== seed || !unit(data.clock) || !finite(data.elapsed) || data.elapsed < 0
      || !['chase', 'hood', 'driver'].includes(data.view)) return;
    if (!tuple(v.position, 3) || !tuple(v.rotation, 4) || Math.abs(Math.hypot(...v.rotation) - 1) > 0.01
      || !tuple(v.velocity, 3) || !tuple(v.angular, 3) || Math.hypot(...v.velocity) > 175 || Math.hypot(...v.angular) > 120
      || !tuple(v.sinkage, 4) || !v.sinkage.every(unit) || !unit(v.dirt) || (v.vehicle !== undefined && v.vehicle !== 'canonero' && v.vehicle !== 'dreadnought')
      || !Number.isInteger(v.gear) || v.gear < 1 || v.gear > (v.vehicle === 'dreadnought' ? 6 : 4)
      || !finite(v.steer) || Math.abs(v.steer) > 0.56) return;
    if (!Array.isArray(v.boards) || ![0, 2].includes(v.boards.length) || !v.boards.every((b) => point(b) && [b.y, b.yaw, b.slope].every(finite))
      || !Array.isArray(v.ruts) || !v.ruts.every((r) => tuple(r, 3) && Math.abs(r[2]) <= 1)) return;
    if (![j.trail, j.explored].every((a) => Array.isArray(a) && a.every((p) => tuple(p, 2)))
      || (j.pin !== undefined && (!point(j.pin) || (j.pin.name !== undefined && typeof j.pin.name !== 'string'))) || !Array.isArray(j.discoveries)
      || !j.discoveries.every((p) => point(p) && finite(p.y) && typeof p.id === 'string' && Object.hasOwn(SITE_NAMES, p.kind))) return;
    if (!Array.isArray(data.tracks) || data.tracks.length > 4096 ||
      !data.tracks.every((p) => tuple(p, 7) && Number.isInteger(p[0]) && p[0] >= 0 && p[0] <= 3)) return;
    return data;
  } catch {
    return;
  }
}

export function latestSeed() {
  try { return localStorage.getItem(LATEST) || undefined; } catch { return; }
}

// Old saves stored absolute elevations. Apply only the new sand relief,
// preserving clearance (including mid-jump), wheel history and momentum.
export function alignJourney(data: Journey, offset: (x: number, z: number) => number) {
  if (data.version === 2) return;
  const p = data.truck.position;
  p[1] += offset(p[0], p[2]);
  for (const board of data.truck.boards) board.y += offset(board.x, board.z);
  for (const track of data.tracks) track[3] += offset(track[2], track[4]);
  for (const site of data.journal.discoveries) site.y += offset(site.x, site.z);
  data.version = 2;
}

export function loadJourney(seed: string, offset: (x: number, z: number) => number) {
  try {
    const data = decodeJourney(localStorage.getItem(PREFIX + seed) ?? '', seed);
    if (data) alignJourney(data, offset);
    return data;
  } catch { return; }
}

export function saveJourney(data: Journey) {
  try {
    localStorage.setItem(PREFIX + data.seed, JSON.stringify(data));
    localStorage.setItem(LATEST, data.seed);
    return true;
  } catch {
    // A private or full storage area must never interrupt a drive.
    return false;
  }
}

export function loadVolume(): number {
  try {
    const value = JSON.parse(localStorage.getItem(AUDIO) ?? 'null');
    // Older saves stored two levels, with vehicle sound first.
    const volume = Array.isArray(value) && value.length === 2 ? value[0] : value;
    if (unit(volume)) return volume;
  } catch { /* use the default volume */ }
  return 0.52;
}

export function saveVolume(volume: number) {
  try { localStorage.setItem(AUDIO, JSON.stringify(volume)); } catch { /* still adjustable for the current drive */ }
}
