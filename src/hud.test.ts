import { expect, test } from 'vitest';
import { compass, hudIdle, recoveryHint } from './hud';

test('recovery shows how to stop, place boards and move off on a phone', () => {
  expect(recoveryHint(false, 'ready', true)).toBe('');
  expect(recoveryHint(true, 'moving', true)).toMatch(/let go/i);
  expect(recoveryHint(true, 'unsupported', true)).toMatch(/firm ground/i);
  expect(recoveryHint(true, 'ready', true)).toBe('Sinking');
  // The guidance stays until the truck clears the boards, even if the tyres have already lifted.
  expect(recoveryHint(false, 'placed', true)).toMatch(/drag.*up.*down to reverse/i);
  expect(recoveryHint(true, 'placed', false)).toMatch(/forward.*reverse/i);
  expect(recoveryHint(false, 'placed', true, 8)).toMatch(/Pause → Firm ground/);
  expect(recoveryHint(true, 'moving', true, 8)).toMatch(/Pause → Firm ground/);
  expect(recoveryHint(true, 'ready', true, 8)).toBe('Sinking');
});

test('idle resets on change and otherwise accrues', () => {
  expect(hudIdle(2, true, 0.1)).toBe(0);
  expect(hudIdle(2, false, 0.5)).toBe(2.5);
});

test('compass: north is -z, east is +x', () => {
  expect(compass(0, -1)).toBe('N 0°');
  expect(compass(1, 0)).toBe('E 90°');
  expect(compass(-1, 0)).toBe('W 270°');
});
