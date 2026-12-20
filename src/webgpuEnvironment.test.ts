import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { cubeUVSize, ENV } from './environment';
import { createWebGPUSkyEnvironment } from './webgpuEnvironment';

// Just enough renderer for PMREMGenerator and QuadMesh: records what is drawn into which target.
function fakeRenderer() {
  let current: THREE.RenderTarget | null = null;
  const draws: { object: THREE.Object3D; target: THREE.RenderTarget | null }[] = [];
  const renderer = {
    isWebGLRenderer: false,
    autoClear: true,
    hasInitialized: () => true,
    getRenderTarget: () => current,
    setRenderTarget: (target: THREE.RenderTarget | null) => void (current = target),
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearColor: (color: THREE.Color) => color.set(0),
    clear: () => {},
    render: (object: THREE.Object3D) => void draws.push({ object, target: current }),
  };
  return { renderer: renderer as unknown as THREE.Renderer, draws };
}

const blends = (draws: ReturnType<typeof fakeRenderer>['draws']) => draws.filter((d) => d.object instanceof THREE.QuadMesh);

describe('WebGPU sky environment', () => {
  it('bakes every shared key once at startup into small depthless CubeUV targets', () => {
    const { renderer, draws } = fakeRenderer();
    const posed: number[] = [];
    const env = createWebGPUSkyEnvironment(renderer, new THREE.Scene(), (t) => posed.push(t));
    expect(posed).toEqual(ENV.times);
    const keys = new Set(draws.map((d) => d.target).filter((t) => t && t.texture !== env.texture && t.texture.name.startsWith('SkyEnvironment.key')));
    expect(keys.size).toBe(ENV.times.length);
    for (const key of keys) expect(key!.depthBuffer).toBe(false);
    const texture = env.texture;
    expect(texture.mapping).toBe(THREE.CubeUVReflectionMapping);
    expect(texture.colorSpace).toBe(THREE.LinearSRGBColorSpace);
    expect(texture.isRenderTargetTexture).toBe(true); // PMREMNode keeps the PMREM vertical flip
    expect(texture.image).toMatchObject(cubeUVSize(ENV.size));
    expect(ENV.size).toBeLessThanOrEqual(64);
  });

  it('redraws the one blended target only when the mix moved visibly, never re-baking', () => {
    const { renderer, draws } = fakeRenderer();
    const env = createWebGPUSkyEnvironment(renderer, new THREE.Scene(), () => {});
    const texture = env.texture;
    draws.length = 0;
    const haze = new THREE.Color(0.5, 0.4, 0.3);

    expect(env.update(0.29855, haze, 0)).toBe(true); // first frame
    expect(env.update(0.29855 + 1e-5, haze, 0)).toBe(false);
    expect(env.update(0.3, haze, 0)).toBe(true); // crossing the 0.3 key: a blend, not a bake
    expect(env.update(0.738, haze, 0)).toBe(true);
    expect(env.update(0.7401, haze, 0)).toBe(true); // crossing 0.74
    expect(env.update(0.7401, haze, 0.3)).toBe(true); // storm rises
    expect(env.update(0.7401, haze, 0.3 + ENV.step.storm / 2)).toBe(false);
    expect(env.update(0.7401, haze, 0)).toBe(true); // storm clears fully, nothing left in the next interval
    expect(draws.length).toBe(blends(draws).length); // only the blend pass, no PMREM work
    expect(blends(draws).every((d) => d.target?.texture === texture)).toBe(true);
    expect(env.texture).toBe(texture);
    expect(renderer.getRenderTarget()).toBe(null); // restored
  });
});
