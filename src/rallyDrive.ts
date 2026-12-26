// Prodrive AMR Dreadnought technical specification, December 2026.
// 2010 kg FIA T1+ petrol minimum plus estimated crew and partial fuel.
export const rally = {
  mass: 2300, halfExtents: { x: 1.94, y: 0.47, z: 0.89 }, centerOfMassY: -0.23,
  wheelX: 1.5, wheelZ: 0.995, wheelRadius: 37 * 0.0254 / 2, wheelY: -0.17,
  // Rapier's ray ends at rest length. Allow 350 mm bump from full droop,
  // with ~120 mm static sag (g / (4 * stiffness)).
  suspensionRest: 0.42, suspensionTravel: 0.35, suspensionStiffness: 20.5,
  suspensionCompression: 2.45, suspensionRelaxation: 3.25, maxSuspensionForce: 57000,
  steerRate: 2.1, maxSteer: 0.52, steerFalloff: 13, brakeForce: 92,
  frictionSlip: 0.82, sideFrictionStiffness: 0.96, sandPressure: 0.53, sinkDepth: 0.17,
};

// Estimated overall reductions (including final drive), automatic actuation of
// the sequential box. Downshift thresholds leave room for the preceding ratio.
const ratios = [18.8, 13.3, 10.1, 8.15, 6.72, 5.55];
const revs = 60 / (2 * Math.PI * rally.wheelRadius);
export function rallyDrive(speed: number, gear: number) {
  const shaft = Math.abs(speed) * revs;
  if (speed < 0) gear = 1;
  else if (gear < 6 && shaft * ratios[gear - 1] > 5500) gear++;
  else if (gear > 1 && shaft * ratios[gear - 2] < 4800) gear--;
  const ratio = ratios[gear - 1];
  const rpm = Math.max(1050, shaft * ratio);
  // Clutch slip at launch. Interpolate towards the published 539 Nm peak,
  // then enforce the 265 kW shaft power ceiling and a soft speed limiter.
  const torque = Math.min(350 + 189 * Math.min(1, (rpm - 1050) / 3200), 265000 * 30 / (Math.PI * rpm));
  const limiter = Math.max(0, Math.min(1, (170 - speed * 3.6) / 4, (6000 - rpm) / 350));
  return { gear, rpm: Math.min(1, rpm / 6000), force: torque * ratio * 0.9 * limiter / (4 * rally.wheelRadius) };
}
