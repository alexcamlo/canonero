import * as THREE from 'three/webgpu';
import { ivec2, mix, screenCoordinate, texture, uniform, vec4 } from 'three/tsl';
import { cubeUVSize, ENV, keyBlend, needsBlend, type Mix } from './environment';

// WebGPU twin of createSkyEnvironment (environment.ts): every ENV.times key is PMREM-baked once at
// startup, then the two keys around the current time are mixed into one persistent CubeUV target,
// redrawn by one cheap full-target pass only when needsBlend says the mix moved visibly.
// No PMREM after startup, no per-frame allocation, and scene.environment never changes texture.

function cubeUVTarget(size: number, name: string) {
  const { width, height } = cubeUVSize(size);
  const target = new THREE.RenderTarget(width, height, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    depthBuffer: false, // keys are baked with the floor drawn over the sky by renderOrder, not depth
  });
  target.texture.mapping = THREE.CubeUVReflectionMapping;
  target.texture.name = name;
  target.scissorTest = true; // PMREMGenerator writes each LOD through viewport + scissor
  return target;
}

// pose(t) sets up envScene (sky uniforms, sunlit floor drawn after the sky) as it looks at time t, clear weather.
export function createWebGPUSkyEnvironment(renderer: THREE.Renderer, envScene: THREE.Scene, pose: (t: number) => void) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cache = ENV.times.map((t, i) => {
    pose(t);
    const target = cubeUVTarget(ENV.size, `SkyEnvironment.key${i}`);
    pmrem.fromScene(envScene, 0, 0.1, 1000, { size: ENV.size, renderTarget: target });
    return target;
  });
  pmrem.dispose(); // frees the ping-pong target and filter materials; the keys stay

  const target = cubeUVTarget(ENV.size, 'SkyEnvironment');
  target.scissorTest = false;
  // Same layout in and out, texel for texel: a CubeUV image keeps PMREMGenerator's vertical
  // orientation (PMREMNode flips render-target textures on sampling) and its LOD tiling.
  const a = texture(cache[0].texture);
  const b = texture(cache[0].texture);
  const w = uniform(0);
  const storm = uniform(0);
  const haze = uniform(new THREE.Color());
  const p = ivec2(screenCoordinate.xy);
  const c = mix(a.load(p), b.load(p), w);
  const material = new THREE.NodeMaterial();
  Object.assign(material, { depthTest: false, depthWrite: false, blending: THREE.NoBlending, name: 'SkyEnvironment.blend' });
  material.fragmentNode = vec4(mix(c.rgb, haze, storm), c.a); // a uniform environment prefilters to itself
  const quad = new THREE.QuadMesh(material);

  const next: Mix = { a: 0, b: 0, w: 0, storm: 0, haze: new THREE.Color() };
  const last: Mix = { a: -1, b: -1, w: 0, storm: 0, haze: new THREE.Color() };

  // Storm: dust hides most of the sky, so pull the environment towards the haze colour by `storm` (0..1).
  function update(t: number, hazeColor: THREE.Color, stormLevel: number) {
    keyBlend(t, ENV.times, next);
    next.storm = stormLevel;
    next.haze.copy(hazeColor);
    if (!needsBlend(last, next)) return false;
    last.a = next.a;
    last.b = next.b;
    a.value = cache[last.a].texture;
    b.value = cache[last.b].texture;
    w.value = last.w = next.w;
    storm.value = last.storm = stormLevel;
    haze.value.copy(hazeColor);
    last.haze.copy(hazeColor);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.setRenderTarget(previous);
    return true;
  }

  return { texture: target.texture, update };
}
