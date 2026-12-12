import type { createTruck } from './truck';
import type { Wind } from './weather';
import { prng } from './terrain';

type Motion = ReturnType<typeof createTruck>['motion'];
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function engineSpeed(motion: Motion, rpm: number, gear: number) {
  // The torque converter raises idle under load. Keep the rev drop between
  // ratios smaller than a full return to idle, and let slipping tyres flare.
  const cruising = Math.abs(motion.speed) * (gear === 1 ? 0.055 : 0.027);
  return clamp(0.2 + cruising + Math.max(0, rpm - 0.2) * 0.22 + 0.108 * motion.throttle + motion.spin * 0.34);
}

// Four cylinders, four strokes: 28 firing pulses per second at 840 rpm.
// Synthesize both the exhaust resonance and short injector transients locally.
function engineBuffer(ctx: AudioContext) {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const channel = b.getChannelData(0);
  const noise = prng('diesel');
  const tau = Math.PI * 2;
  for (let cylinder = 0; cylinder < 56; cylinder++) {
    const start = Math.round((cylinder / 28 + noise() * 0.00052) * ctx.sampleRate);
    const strength = [0.94, 0.84, 1, 0.88][cylinder % 4] * (0.92 + 0.08 * noise());
    for (let i = 0; i < 0.105 * ctx.sampleRate; i++) {
      const t = i / ctx.sampleRate;
      const thud = Math.sin(tau * (63 * t + 0.16 * (1 - Math.exp(-55 * t)))) * Math.exp(-28 * t);
      const ring = 0.41 * Math.sin(tau * 117 * t) * Math.exp(-45 * t) + 0.16 * Math.sin(tau * 229 * t) * Math.exp(-67 * t);
      const tap = (noise() - 0.5) * (0.43 * Math.exp(-425 * t) + 0.112 * Math.exp(-56 * t));
      channel[(start + i) % channel.length] += strength * (thud + ring + tap) * 0.62;
    }
  }
  return b;
}

function synth(ctx: AudioContext) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const grains = noise.getChannelData(0);
  for (let i = 0; i < grains.length; i++) grains[i] = Math.random() * 2 - 1;

  function voice(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, offset = 0) {
    const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), level = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    tone.type = type;
    tone.Q.value = q;
    tone.frequency.value = hz;
    level.gain.value = 0;
    source.connect(tone).connect(level).connect(out);
    source.start(0, offset);
    return { rate: source.playbackRate, gain: level.gain, frequency: tone.frequency };
  }
  const diesel = voice(engineBuffer(ctx), 'lowpass', 750, 0.2);
  const air = voice(noise, 'bandpass', 320, 0.74, 0.6);
  const road = voice(noise, 'bandpass', 1540, 0.86, 2.4);
  const creak = voice(noise, 'bandpass', 230, 15, 1.1);
  const spring = voice(noise, 'lowpass', 95, 1.8);
  const hit = voice(noise, 'bandpass', 4300, 1.8, 3.2);
  let impact = 0;
  let previousLoad = 0;
  return (motion: Motion, rpm: number, wind: Wind, softness: number, volume: number, cabin: boolean) => {
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, ramp = 0.09) => p.setTargetAtTime(v, t, ramp);
    const speed = clamp(Math.abs(motion.speed) / 22);
    const spray = (speed + motion.spin) * (0.19 + 0.81 * softness) * clamp(motion.load);
    const load = motion.throttle * (0.58 + 0.42 * clamp(motion.load)) + 0.25 * motion.spin;
    const windSpeed = clamp(Math.hypot(wind.x, wind.z) / 17 + speed * 0.85);
    set(out.gain, volume * 0.7, 0.048);
    set(diesel.rate, rpm / 0.2, 0.114);
    set(diesel.gain, 0.19 + 0.26 * load);
    set(diesel.frequency, (cabin ? 470 : 730) + load * (cabin ? 620 : 1570));
    set(air.gain, (0.026 + 0.47 * windSpeed * windSpeed) * (cabin ? 0.39 : 1), 0.25);
    set(air.frequency, 192 + windSpeed * 326);
    set(road.gain, (0.103 * speed + 0.15 * spray) * (cabin ? 0.5 : 1) * clamp(motion.load));
    set(road.rate, 0.74 + speed * 0.57);
    set(hit.gain, Math.random() > 0.83 ? 0.045 * (spray + wind.storm * 0.46) : 0, 0.009);
    const flex = Math.min(1, Math.abs(motion.load - previousLoad) * 2.4 + Math.abs(motion.roll) * 4);
    set(creak.frequency, 195 + 117 * flex);
    set(creak.gain, 0.234 * flex, 0.056);
    if (motion.impact > impact + 0.07) {
      spring.gain.cancelScheduledValues(t);
      spring.gain.setTargetAtTime(1.6 * motion.impact, t, 0.009);
      spring.gain.setTargetAtTime(0, t + 0.032, 0.05);
    }
    impact = motion.impact;
    previousLoad = motion.load;
  };
}

export function createSound() {
  let context: AudioContext | undefined;
  let play: ReturnType<typeof synth> | undefined;
  let volume = 0.52;
  function unlock() {
    if (!volume || typeof AudioContext === 'undefined') return;
    if (!context) {
      context = new AudioContext();
      play = synth(context);
    }
    if (context.state === 'suspended') void context.resume().catch(() => {});
  }
  addEventListener('keydown', unlock);
  addEventListener('pointerdown', unlock);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && context) void context.suspend().catch(() => {});
    else if (context) unlock();
  });
  return {
    setVolume(value: number) { volume = value; },
    update(truck: ReturnType<typeof createTruck>, rpm: number, wind: Wind, paused: boolean, inside: boolean) {
      if (!play) return;
      const soft = truck.tyres.reduce((sum, t) => sum + t.softness, 0) / 4;
      play(truck.motion, rpm, wind, soft, paused ? 0 : volume, inside);
    },
  };
}
