import { expect, test } from 'vitest';
import { createLandscape, DISTRICT as D } from './landscape';
import { createSurvey, destinations } from './sites';
import { createHeight } from './terrain';
import { createWeather } from './weather';

test('secondary drifts shape sand outside the starting basin without lifting rock, salt or water', () => {
  const seed = 'wind-carved';
  const base = createHeight(seed);
  const { duneOffset, height, spawn } = createLandscape(seed);
  expect(height(spawn.x, spawn.z)).toBe(base(spawn.x, spawn.z));
  for (const [x, z] of [[D, 0], [0, -D], [0, D]]) expect(duneOffset(x, z)).toBe(0);
  let low = 0, high = 0, steepest = 0;
  for (let x = -420; x <= 420; x += 2) {
    const drift = duneOffset(x, 210);
    expect(height(x, 210) - base(x, 210)).toBeCloseTo(drift, 9);
    steepest = Math.max(steepest, Math.abs(duneOffset(x + 2, 210) - drift) / 2);
    low = Math.min(low, drift);
    high = Math.max(high, drift);
  }
  expect(low).toBeLessThan(-0.5);
  expect(high).toBeGreaterThan(0.75);
  expect(steepest).toBeLessThan(0.31);
});

test('adjoining regions have no height steps or seams across district boundaries', () => {
  const { height } = createLandscape('pass');
  for (let x = -2.5 * D; x <= 2.5 * D; x += D) {
    for (let z = -2 * D; z < 2 * D; z += 13) {
      expect(Math.abs(height(x + 0.001, z) - height(x - 0.001, z))).toBeLessThan(0.01);
      expect(Math.abs(height(z, x + 0.001) - height(z, x - 0.001))).toBeLessThan(0.01);
    }
  }
});

test('each seed offers a clear pass, a firm flat, a spring and a climb near the dunes', () => {
  for (const seed of ['travel42', '1', 'erg', 'night']) {
    const land = createLandscape(seed);
    const { height, softness, region } = land;
    expect([region(D, 0), region(0, -D), region(0, D), region(-D, 0)]).toEqual([1, 2, 3, 4]);
    expect(height(-D, 0)).toBeGreaterThan(100);
    expect(height(0, D)).toBeLessThan(0);
    expect(height(0, D + 11)).toBeGreaterThan(0);
    expect(softness(0, -D)).toBe(0);
    for (let x = -128; x <= 128; x += 8) {
      const elevations = Array.from({ length: 81 }, (_, i) => height(D + x, -160 + i * 4));
      expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThan(12);
      expect(elevations.filter((v) => v < 3).length).toBeGreaterThanOrEqual(6);
      expect(Math.abs(height(x, -D) + 3)).toBeLessThan(0.08);
    }
    const survey = createSurvey(seed, land, { x: 0, z: 0 });
    const first = survey({ x: 0, z: 0 }, 1700);
    const revisit = survey({ x: D, z: 0 }, 3100);
    for (const point of first) expect(revisit.find((s) => s.id === point.id)).toEqual(point);
    for (const kind of ['acacia', 'camp', 'oasis', 'caravan', 'summit', 'wreck']) expect(first.some((s) => s.kind === kind)).toBe(true);
  }
});

test('only submerged tyre contacts inside a spring displace water', () => {
  const { height, waterDepth } = createLandscape('spring-check');
  expect(waterDepth(0, height(0, D), D)).toBeCloseTo(0.65);
  expect(waterDepth(0, 0.1, D)).toBe(0);
  expect(waterDepth(0, -0.5, D + 16)).toBe(0);
  expect(waterDepth(0, height(0, -D), -D)).toBe(0);
});

test('storm fronts build and clear gradually, resuming exactly on the same seed', () => {
  const weather = createWeather('erg');
  let peak = 0, previous = 0;
  for (let i = 1; i <= 750; i++) {
    const wind = weather.update(1);
    expect(Math.abs(previous - wind.storm)).toBeLessThan(0.08);
    if (i < 120 || i === 750) expect(wind.storm).toBe(0);
    if (i % 31 === 0) expect(createWeather('erg', i).wind).toEqual(wind);
    peak = Math.max(peak, wind.storm);
    previous = wind.storm;
  }
  expect(peak).toBe(1);
});

test('suggested routes lead to real locations, with the pass marker on its driveable floor', () => {
  const land = createLandscape('rock');
  const center = { x: 0, z: 0 };
  const points = createSurvey('rock', land, center)(center, 1650);
  const places = destinations(center, land, points);
  const pass = places.find((p) => p.name === 'Sandstone pass')!;
  expect(land.sample(pass.x, pass.z).wall).toBe(0);
  expect(places.some((p) => p.name === 'Palm spring')).toBe(true);
  expect(places.some((p) => p.name.endsWith('summit'))).toBe(true);
  expect(places.filter((p) => p.name === 'Camel caravan').length).toBeLessThanOrEqual(1);
});
