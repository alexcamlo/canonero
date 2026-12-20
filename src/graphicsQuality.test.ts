import { describe, expect, it } from 'vitest';
import { createGraphicsQuality, FULL_GRAPHICS_QUALITY } from './graphicsQuality';

type Quality = ReturnType<typeof createGraphicsQuality>;

function play(quality: Quality, frameMs: number, durationMs: number) {
  for (let elapsed = 0; elapsed < durationMs; elapsed += frameMs) {
    quality.sample(frameMs);
  }
}

describe('mobile graphics quality', () => {
  it('lowers resolution and mirror cadence in steps under sustained load', () => {
    const quality = createGraphicsQuality();
    play(quality, 35, 1000);
    expect(quality.current()).toEqual(FULL_GRAPHICS_QUALITY);
    play(quality, 35, 1100);
    expect(quality.current()).toEqual({ resolution: 0.85, mirrorFps: 15 });
    play(quality, 35, 1000);
    expect(quality.current()).toEqual({ resolution: 0.85, mirrorFps: 15 });
    play(quality, 35, 5000);
    expect(quality.current()).toEqual({ resolution: 0.6, mirrorFps: 9 });
  });

  it('ignores isolated stalls and keeps its tier in the hysteresis band', () => {
    const quality = createGraphicsQuality();
    for (let window = 0; window < 8; window++) {
      play(quality, 16, 500);
      quality.sample(2000);
      play(quality, 16, 500);
    }
    expect(quality.current()).toEqual(FULL_GRAPHICS_QUALITY);

    play(quality, 35, 2100);
    play(quality, 22, 8000);
    expect(quality.current()).toEqual({ resolution: 0.85, mirrorFps: 15 });
  });

  it('requires consecutive fast windows and recovers one step at a time', () => {
    const quality = createGraphicsQuality();
    play(quality, 35, 4200);
    expect(quality.current()).toEqual({ resolution: 0.72, mirrorFps: 12 });
    play(quality, 16, 3700);
    play(quality, 22, 2100);
    play(quality, 16, 2900);
    expect(quality.current()).toEqual({ resolution: 0.72, mirrorFps: 12 });
    play(quality, 16, 1500);
    expect(quality.current()).toEqual({ resolution: 0.85, mirrorFps: 15 });
    play(quality, 16, 5100);
    expect(quality.current()).toEqual(FULL_GRAPHICS_QUALITY);
  });

  it('discards pending samples on resume or resize and preserves the current tier', () => {
    const quality = createGraphicsQuality();
    play(quality, 35, 2100);
    play(quality, 35, 1500);
    quality.reset();
    quality.sample(5000);
    play(quality, 35, 1100);
    expect(quality.current()).toEqual({ resolution: 0.85, mirrorFps: 15 });
    play(quality, 35, 1000);
    expect(quality.current()).toEqual({ resolution: 0.72, mirrorFps: 12 });
  });
});
