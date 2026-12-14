import type { createTruck } from './truck';
import type { Wind } from './weather';
import { GEARBOX } from './gearbox';
import { prng } from './terrain';

type Motion = ReturnType<typeof createTruck>['motion'];
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Normalized to the 4,200 rpm scale on the cabin tachometer.
const idleRpm = 750;
const idle = idleRpm / 4200;

export function engineSpeed(motion: Pick<Motion, 'speed' | 'throttle' | 'spin'>, rpm: number, gear: number) {
  // The torque converter raises idle under load. Keep the rev drop between
  // ratios smaller than a full return to idle, and let slipping tyres flare.
  const cruising = Math.abs(motion.speed) * (gear === 1 ? 0.04 : 0.019);
  return clamp(idle + cruising + Math.max(0, rpm - GEARBOX.idleRpm) * 0.18 + 0.1 * motion.throttle + motion.spin * 0.25);
}

// A four-stroke inline four fires twice per revolution. An even number of
// revolutions brings the firing order back around at the loop point.
export function dieselLoop(sampleRate: number) {
  const duration = 4;
  const firings = idleRpm / 30 * duration;
  const exhaust = new Float32Array(sampleRate * duration);
  const clatter = new Float32Array(exhaust.length);
  const noise = prng('diesel');
  const cylinders = [1, 0.65, 0.91, 0.74];
  const strokes = Array.from({ length: firings }, (_, n) => {
    const timing = n + 0.053 * Math.sin(n * Math.PI / 10) + 0.068 * (noise() - 0.5);
    const start = Math.round(timing * exhaust.length / firings);
    const strength = cylinders[n % cylinders.length] * (0.88 + 0.24 * noise());
    return { start, strength };
  });

  // Compute the shape once for all cylinders on the first user gesture.
  for (let i = 0; i < 0.06 * sampleRate; i++) {
    const t = i / sampleRate;
    // Short blowdown, then a smaller reflected pressure wave in the pipe.
    const pulse = (1 - Math.exp(-2200 * t)) * Math.exp(-250 * t);
    const echo = Math.max(0, t - 0.006);
    const reflection = 0.25 * (1 - Math.exp(-900 * echo)) * Math.exp(-160 * echo);
    // A sharp injector knock and a longer, ragged combustion tail.
    const knock = 0.46 * Math.exp(-1900 * t);
    const rattle = Math.exp(-370 * t) + 0.36 * Math.exp(-70 * t);
    for (const { start, strength } of strokes) {
      const j = (start + i + exhaust.length) % exhaust.length;
      const hiss = noise() * 2 - 1;
      exhaust[j] += strength * (pulse * (1 + 0.45 * hiss) - reflection);
      clatter[j] += strength * (knock + hiss * rattle);
    }
  }
  return { exhaust, clatter };
}

function synth(ctx: AudioContext) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const grains = noise.getChannelData(0);
  for (let i = 0; i < grains.length; i++) grains[i] = Math.random() * 2 - 1;

  function loop(buffer: AudioBuffer, offset = 0) {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start(0, offset);
    return source;
  }
  function voice(source: AudioBufferSourceNode, type: BiquadFilterType, hz: number, q: number) {
    const tone = ctx.createBiquadFilter(), level = ctx.createGain();
    tone.type = type;
    tone.Q.value = q;
    tone.frequency.value = hz;
    level.gain.value = 0;
    source.connect(tone).connect(level).connect(out);
    return { rate: source.playbackRate, gain: level.gain, frequency: tone.frequency };
  }
  // Only the firing cadence follows the revs. Keep the exhaust and engine
  // block resonances in Hz so the bass stays put as the truck accelerates.
  const { exhaust, clatter } = dieselLoop(ctx.sampleRate);
  const pipe = ctx.createBuffer(1, exhaust.length, ctx.sampleRate);
  const block = ctx.createBuffer(1, clatter.length, ctx.sampleRate);
  pipe.getChannelData(0).set(exhaust);
  block.getChannelData(0).set(clatter);
  const pulses = loop(pipe);
  const rumble = voice(pulses, 'bandpass', 84, 0.95);
  const growl = voice(pulses, 'bandpass', 265, 1.15);
  const knock = voice(loop(block, 0.011), 'bandpass', 800, 1.2); // injection leads the exhaust
  const air = voice(loop(noise, 0.6), 'bandpass', 320, 0.74);
  const road = voice(loop(noise, 2.4), 'bandpass', 1540, 0.86);
  const creak = voice(loop(noise, 1.1), 'bandpass', 230, 15);
  const spring = voice(loop(noise), 'lowpass', 95, 1.8);
  const hit = voice(loop(noise, 3.2), 'bandpass', 4300, 1.8);
  let impact = 0;
  let previousLoad = 0;
  return (motion: Motion, rpm: number, wind: Wind, softness: number, volume: number, cabin: boolean) => {
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, ramp = 0.09) => p.setTargetAtTime(v, t, ramp);
    const speed = clamp(Math.abs(motion.speed) / 22);
    const spray = (speed + motion.spin) * (0.19 + 0.81 * softness) * clamp(motion.load);
    const load = clamp(motion.throttle * (0.58 + 0.42 * clamp(motion.load)) + 0.25 * motion.spin);
    const windSpeed = clamp(Math.hypot(wind.x, wind.z) / 17 + speed * 0.85);
    set(out.gain, volume * 0.7, 0.048);
    const rate = rpm / idle;
    set(pulses.playbackRate, rate, 0.13);
    set(knock.rate, rate, 0.13);
    set(rumble.gain, 1.1 + 1.12 * load);
    set(growl.gain, (0.64 + 0.54 * load) * (cabin ? 0.67 : 1));
    set(knock.gain, (0.67 + 0.63 * load) * (cabin ? 0.32 : 1));
    set(knock.frequency, 800 + 320 * load);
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
