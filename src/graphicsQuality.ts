export const FULL_GRAPHICS_QUALITY = { resolution: 1, mirrorFps: 18 };

const levels = [
  FULL_GRAPHICS_QUALITY,
  { resolution: 0.85, mirrorFps: 15 },
  { resolution: 0.72, mirrorFps: 12 },
  { resolution: 0.6, mirrorFps: 9 },
];

const WINDOW_MS = 1000;
const DROP_ABOVE_MS = 25;
const RECOVER_BELOW_MS = 18.5;
const RECOVERY_WINDOWS = 4;

export function createGraphicsQuality() {
  let level = 0;
  let grace = WINDOW_MS;
  let time = 0;
  let frames = 0;
  let fastWindows = 0;

  function reset() {
    grace = WINDOW_MS;
    time = frames = fastWindows = 0;
  }

  function sample(frameMs: number) {
    if (frameMs <= 0) return;
    // Clip isolated stalls so they cannot dominate a window of steady frames.
    const duration = Math.min(frameMs, 50);
    if (grace > 0) {
      grace -= duration;
      return;
    }
    time += duration;
    frames++;
    if (time < WINDOW_MS) return;

    const average = time / frames;
    time = frames = 0;
    fastWindows = average < RECOVER_BELOW_MS ? fastWindows + 1 : 0;
    if (average > DROP_ABOVE_MS && level < levels.length - 1) {
      level++;
      reset();
    } else if (fastWindows >= RECOVERY_WINDOWS && level > 0) {
      level--;
      reset();
    }
  }

  return { current: () => levels[level], reset, sample };
}
