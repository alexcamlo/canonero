import * as THREE from 'three';
import { expect, test } from 'vitest';
import { ENV, keyBlend, needsBlend, type Mix } from './environment';

const keys = ENV.times.length;
const weights = (t: number) => {
  const { a, b, w } = keyBlend(t);
  const out = new Array<number>(keys).fill(0);
  out[a] += 1 - w;
  out[b] += w;
  return out;
};

test('keys are sorted, mirror dawn into dusk and fit a ~10 MiB mobile budget', () => {
  ENV.times.forEach((t, i) => i && expect(t).toBeGreaterThan(ENV.times[i - 1]));
  ENV.times.forEach((t) => expect(ENV.times.some((d) => Math.abs(d - (1 - t)) < 1e-9)).toBe(true));
  const layer = 3 * Math.max(ENV.size, 112) * 4 * ENV.size * 8; // RGBA16F CubeUV, as PMREMGenerator lays it out
  expect(((keys + 1) * layer) / 2 ** 20).toBeLessThan(11); // the cache plus the blended target, no depth
  const near = ENV.times.filter((t) => Math.abs(t - 0.25) < 0.06 || Math.abs(t - 0.75) < 0.06).length;
  expect(near).toBeGreaterThan(keys / 2); // most keys sit where the sun crosses the horizon
});

test('a key time uses that key alone, and times wrap', () => {
  ENV.times.forEach((t, i) => expect(keyBlend(t)).toEqual({ a: i, b: (i + 1) % keys, w: 0 }));
  expect(keyBlend(1)).toEqual(keyBlend(0));
  expect(keyBlend(-0.25)).toEqual(keyBlend(0.75));
  const night = keyBlend(0); // midnight is halfway across the night span, last key to first
  expect(night.a).toBe(keys - 1);
  expect(night.b).toBe(0);
  expect(night.w).toBeCloseTo(0.5);
});

test('the dusk key the old uniform ring blurred is now sampled directly', () => {
  expect(ENV.times.some((t) => Math.abs(t - 0.74) < 0.005)).toBe(true);
  const { a, b } = keyBlend(0.738);
  expect(ENV.times[b] - ENV.times[a]).toBeLessThan(0.0151);
});

test('the blend changes smoothly across key boundaries and the 1 → 0 wrap', () => {
  const steps = 20000;
  const shortest = Math.min(...ENV.times.map((t, i) => (ENV.times[(i + 1) % keys] - t + 1) % 1));
  let previous = weights(0);
  for (let n = 1; n <= steps; n++) {
    const next = weights(n / steps);
    const change = next.reduce((sum, v, i) => sum + Math.abs(v - previous[i]), 0);
    expect(change).toBeLessThan(2.01 / (shortest * steps));
    expect(next.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1);
    previous = next;
  }
});

test('keyBlend reuses its output', () => {
  const out = { a: 0, b: 0, w: 0 };
  expect(keyBlend(0.4, ENV.times, out)).toBe(out);
});

const mix = (w: number, storm = 0, haze = 0): Mix => ({ a: 3, b: 4, w, storm, haze: new THREE.Color(haze, haze, haze) });

test('the blend is redrawn only when it moved visibly', () => {
  expect(needsBlend(mix(0.5), mix(0.5 + ENV.step.w / 2))).toBe(false);
  expect(needsBlend(mix(0.5), mix(0.5 + ENV.step.w))).toBe(true);
  expect(needsBlend(mix(0.99), { ...mix(0), a: 4, b: 5 })).toBe(true); // next key pair
  expect(needsBlend({ ...mix(0), a: -1 }, mix(0))).toBe(true); // forced after a (re)bake
  expect(needsBlend(mix(0.5, 0.3), mix(0.5, 0.3 + ENV.step.storm / 2))).toBe(false);
  expect(needsBlend(mix(0.5, 0.3), mix(0.5, 0.3 + ENV.step.storm))).toBe(true);
  expect(needsBlend(mix(0.5, 0.003), mix(0.5, 0))).toBe(true); // a storm always clears fully
});

test('haze only matters through storm dust', () => {
  expect(needsBlend(mix(0.5, 0, 0), mix(0.5, 0, 1))).toBe(false);
  expect(needsBlend(mix(0.5, 0.5, 0.2), mix(0.5, 0.5, 0.2 + ENV.step.haze))).toBe(false);
  expect(needsBlend(mix(0.5, 0.5, 0.2), mix(0.5, 0.5, 0.2 + 2 * ENV.step.haze))).toBe(true);
});
