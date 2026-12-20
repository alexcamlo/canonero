import * as THREE from 'three';

// Environment lighting (diffuse sky light + reflections) without runtime PMREM bakes.
// PMREM filtering is linear, so a blend of prefiltered maps is the prefiltered blend: we bake a ring of
// keyframes across the day once (and again after a WebGL context restore), keep them in one array texture,
// and mix the two around the current time into one persistent CubeUV target only when the mix has visibly
// moved. scene.environment keeps that one texture for good, so materials never see a new env map.
const DAWN = [0.15, 0.23, 0.25, 0.26, 0.275, 0.3, 0.36]; // dense where the sun crosses the horizon, where light changes fastest
export const ENV = {
  times: [...DAWN, 0.5, ...DAWN.map((t) => 1 - t).reverse()], // dusk mirrors dawn; 0.85 → 0.15 is one flat night
  size: 64, // PMREM face size: 336×256 RGBA16F per key, ~0.66 MiB
  step: { w: 0.01, storm: 0.01, haze: 0.005 }, // re-blend once the mix has moved this far
};

// Both PMREM generators pack the extra roughness levels next to the 16 px faces.
export const cubeUVSize = (size: number) => ({ width: 3 * Math.max(size, 16 * 7), height: 4 * size });

export type Blend = { a: number; b: number; w: number };

// Which two keys bracket time t (0..1, wrapping) and how far between them we are.
export function keyBlend(t: number, times = ENV.times, out: Blend = { a: 0, b: 0, w: 0 }) {
  const x = t - Math.floor(t); // exact for in-range t, so a key time lands on its key
  let b = 0;
  while (b < times.length && times[b] <= x) b++;
  b %= times.length;
  const a = (b + times.length - 1) % times.length;
  out.a = a;
  out.b = b;
  out.w = ((x - times[a] + 1) % 1) / ((times[b] - times[a] + 1) % 1);
  return out;
}

export type Mix = Blend & { storm: number; haze: THREE.Color };

// Whether the environment last drawn from `last` differs visibly from `next`.
export function needsBlend(last: Mix, next: Mix, step = ENV.step) {
  if (last.a !== next.a || last.b !== next.b || Math.abs(next.w - last.w) >= step.w) return true;
  if (next.storm !== last.storm && (next.storm === 0 || Math.abs(next.storm - last.storm) >= step.storm)) return true;
  const h = Math.max(Math.abs(next.haze.r - last.haze.r), Math.abs(next.haze.g - last.haze.g), Math.abs(next.haze.b - last.haze.b));
  return h * next.storm >= step.haze; // haze only shows through storm dust
}

const quadPass = (uniforms: Record<string, THREE.IUniform>, body: string) => {
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: body,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  return quad;
};

// pose(t) sets up envScene (sky uniforms, sunlit floor) as it looks at time t, clear weather.
export function createSkyEnvironment(renderer: THREE.WebGLRenderer, envScene: THREE.Scene, pose: (t: number) => void) {
  const n = ENV.times.length;
  const { width, height } = cubeUVSize(ENV.size);
  const params = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };
  const cache = new THREE.WebGLArrayRenderTarget(width, height, n, params);
  const target = new THREE.WebGLRenderTarget(width, height, { ...params, colorSpace: THREE.LinearSRGBColorSpace });
  target.texture.mapping = THREE.CubeUVReflectionMapping; // same layout as the baked PMREMs
  target.texture.name = 'SkyEnvironment';

  const ivec = 'ivec2 p = ivec2(gl_FragCoord.xy); // same layout in and out: texel for texel\n';
  const copy = quadPass({ src: { value: null } }, `uniform sampler2D src;\nvoid main() { ${ivec} gl_FragColor = texelFetch(src, p, 0); }`);
  const u = { cache: { value: cache.texture }, a: { value: 0 }, b: { value: 0 }, w: { value: 0 }, haze: { value: new THREE.Color() }, storm: { value: 0 } };
  const blend = quadPass(u, `
    uniform sampler2DArray cache;
    uniform int a, b;
    uniform float w, storm;
    uniform vec3 haze;
    void main() {
      ${ivec}
      vec4 c = mix(texelFetch(cache, ivec3(p, a), 0), texelFetch(cache, ivec3(p, b), 0), w);
      gl_FragColor = vec4(mix(c.rgb, haze, storm), c.a); // a uniform environment prefilters to itself
    }`);
  const camera = new THREE.OrthographicCamera();

  function draw(quad: THREE.Mesh, into: THREE.WebGLRenderTarget, layer = 0) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(into, layer);
    renderer.render(quad, camera);
    renderer.setRenderTarget(previous);
  }

  // Bake every key into its cache layer. Each PMREM target is freed once copied, so only the cache stays.
  function bake() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    ENV.times.forEach((t, i) => {
      pose(t);
      const pmremTarget = pmrem.fromScene(envScene, 0, 0.1, 1000, { size: ENV.size });
      copy.material.uniforms.src.value = pmremTarget.texture;
      draw(copy, cache, i);
      pmremTarget.dispose();
    });
    copy.material.uniforms.src.value = null;
    pmrem.dispose();
  }

  // A restored context comes back with empty textures: three re-creates our targets lazily, we refill them.
  let stale = true;
  renderer.domElement.addEventListener('webglcontextrestored', () => (stale = true));
  const next: Mix = { a: 0, b: 0, w: 0, storm: 0, haze: new THREE.Color() };
  const last: Mix = { a: -1, b: -1, w: 0, storm: 0, haze: new THREE.Color() };

  // Storm: dust hides most of the sky, so pull the environment towards the haze colour by `storm` (0..1).
  // May re-pose envScene's shared sky material (first call, context restore): set its uniforms after this.
  function update(t: number, haze: THREE.Color, storm: number) {
    if (stale) {
      bake();
      stale = false;
      last.a = -1;
    }
    keyBlend(t, ENV.times, next);
    next.storm = storm;
    next.haze.copy(haze);
    if (!needsBlend(last, next)) return;
    u.a.value = last.a = next.a;
    u.b.value = last.b = next.b;
    u.w.value = last.w = next.w;
    u.storm.value = last.storm = storm;
    u.haze.value.copy(haze);
    last.haze.copy(haze);
    draw(blend, target);
  }

  return { texture: target.texture, update };
}
