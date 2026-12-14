import { expect, test } from 'vitest';
import { shift } from './gearbox';
import { dieselLoop, engineSpeed } from './sound';

function revs(speed: number, throttle = 0, spin = 0) {
  const { rpm, gear } = shift(speed, 1);
  return engineSpeed({ speed, throttle, spin }, rpm, gear) * 4200;
}

test('the diesel pulls from a low idle, flares on slip and drops revs on an upshift', () => {
  expect(revs(0)).toBeCloseTo(750);
  expect(revs(0, 1)).toBeGreaterThan(revs(0));
  expect(revs(0, 1, 0.5)).toBeGreaterThan(revs(0, 1));
  expect(revs(-3, 0.5)).toBe(revs(3, 0.5));
  expect(revs(7.6, 1)).toBeLessThan(revs(7.4, 1));
  expect(revs(30, 1, 1)).toBeLessThanOrEqual(4200);
});

test.each([44100, 48000])('exhaust and injector pulses follow the four-cylinder idle at %i Hz', sampleRate => {
  const { exhaust, clatter } = dieselLoop(sampleRate);
  const period = sampleRate * 30 / revs(0); // two firings per revolution
  for (const samples of [exhaust, clatter]) {
    expect(samples.length % (period * 4)).toBe(0);
    // Every firing, including the one spanning the loop seam, has a distinct
    // attack followed by a quieter gap in the middle of the firing interval.
    for (let start = 0; start < samples.length; start += period) {
      let attack = 0, gap = 0;
      for (let i = 0; i < period; i++) {
        const power = samples[start + i] ** 2;
        if (i < period / 4 || i >= 3 * period / 4) attack += power;
        else gap += power;
      }
      expect(attack).toBeGreaterThan(3 * gap);
    }
  }
});
