import { expect, test } from 'vitest';
import { createJournal, decodeJourney, type Journey } from './journey';
import type { Site } from './sites';

const spring: Site = { id: 'oasis/0/1', kind: 'oasis', x: -40, y: 1.25, z: 920 };
const trip: Journey = {
  version: 1, seed: 'explore', elapsed: 501, clock: 0.63, view: 'driver',
  truck: {
    position: [108.35, 18.2, -15], rotation: [0, 0, 0, 1], velocity: [8, 0, 0], angular: [0, 0.2, 0],
    gear: 2, steer: 0.35, dirt: 0.419, sinkage: [0.02, 0.03, 0.15, 0.01], boards: [], ruts: [[1, -3, 0.4]],
  },
  journal: { trail: [[0, 0], [1, 1]], explored: [[0, 0]], discoveries: [spring], pin: { x: 90, z: 840 } },
  tracks: [[2, 500, 101.5, 18.2, -15, 0.45, 0.2]],
};

test('a saved drive round trips without losing precision or leaking between worlds', () => {
  const serialized = JSON.stringify(trip);
  expect(decodeJourney(serialized, 'explore')).toEqual(trip);
  expect(decodeJourney(serialized, 'different')).toBeUndefined();
  expect(decodeJourney('invalid', 'explore')).toBeUndefined();
  for (const bad of [{ rotation: [0, 0, 0, 0] }, { gear: 9 }, { velocity: [1, 2, Infinity] },
    { position: [0, 0] }, { boards: [null, null] }, { ruts: [[1, 2, -5]] }]) {
    expect(decodeJourney(JSON.stringify({ ...trip, truck: { ...trip.truck, ...bad } }), 'explore')).toBeUndefined();
  }
});

test('the journal reveals new ground, records turns, announces discoveries once and clears an arrived pin', () => {
  const journal = createJournal();
  for (let z = 0; z < 890; z++) journal.update({ x: -40, z }, []);
  expect(journal.data.trail.length).toBeLessThan(200);
  expect(journal.data.explored.length).toBeGreaterThan(10);
  expect(journal.update({ x: -40, z: 892 }, [spring])).toMatch(/Palm spring/);
  const resumed = createJournal(structuredClone(journal.data));
  expect(resumed.update(spring, [spring])).toBeUndefined();
  expect(resumed.data.discoveries).toEqual([spring]);
  resumed.data.pin = { x: 12, z: 90 };
  expect(resumed.update({ x: 13, z: 95 }, [])).toBe('Waypoint reached');
  expect(resumed.data.pin).toBeUndefined();
});
