import { expect, test } from 'vitest';
import { createRuts, rutSoftness } from './ruts';

test('high-speed tyre movement leaves continuous support when reversing over the same line', () => {
  const ground = createRuts();
  for (let i = 1; i <= 20; i++) ground.press(0.48 * i, 0, 0.48, 0, 1 / 60, 0.48, 0);
  for (let i = 28; i > 0; i--) expect(ground.sample(i * 0.32, 0)).toBeGreaterThan(0.25);
});

test('a tyre packs only the track it follows, and stationary wheelspin digs it back out', () => {
  const bed = createRuts();
  for (let i = 0; i < 32; i++) bed.press(i / 10, -0.95, 0.1, 0, 1 / 60);
  expect(rutSoftness(0.9, bed.sample(1.6, -0.95))).toBeLessThan(0.7);
  expect(bed.sample(1.6, 0.95)).toBe(0);
  const saved = createRuts(bed.snapshot());
  expect(saved.sample(1.6, -0.95)).toBeCloseTo(bed.sample(1.6, -0.95), 2);
  for (let i = 0; i < 60; i++) bed.press(1.6, -0.95, 0, 1, 1 / 60);
  const dug = bed.sample(1.6, -0.95);
  expect(dug).toBeLessThan(-0.75);
  for (let i = 0; i < 60; i++) bed.press(1.6, -0.95, 0, 0, 1 / 60);
  expect(bed.sample(1.6, -0.95)).toBe(dug);
});
