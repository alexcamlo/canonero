import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { createSkyEnvironment } from './environment';
import { createMirrors, type Truck } from './mirrors';

// t = time of day 0..1: 0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset.
export const DAY = {
  length: 1200, // s for a full cycle
  start: 0.3018, // morning golden hour: puts the sun where #17's fixed sun was, low behind-left of the start heading
  tilt: Math.PI / 6, // sun path tilted 30° off vertical, so noon is 60° up, not overhead
  yaw: 2.3404, // turns the sun path so the start sun matches #17's
};

// Looks keyed by sun elevation (sin), so dawn mirrors dusk; light is the moon below y = 0.
const KEYS = [
  { y: -0.5, light: 0x8ea6d8, lightIntensity: 0.7, hemiSky: 0x3c5078, hemiGround: 0x2a2630, hemiIntensity: 2.7, horizon: 0x101a2e, zenith: 0x03060f, stars: 1, lamps: 1 },
  { y: -0.12, light: 0x9aa8d0, lightIntensity: 0.25, hemiSky: 0x6c6c98, hemiGround: 0x4a3438, hemiIntensity: 2.1, horizon: 0x4a3c58, zenith: 0x16223e, stars: 0.4, lamps: 1 },
  { y: 0, light: 0xff9050, lightIntensity: 0, hemiSky: 0xffb890, hemiGround: 0x985a44, hemiIntensity: 1.95, horizon: 0xf0905c, zenith: 0x5a78a8, stars: 0, lamps: 0.6 },
  { y: 0.276, light: 0xffd0a0, lightIntensity: 3.2, hemiSky: 0xffd8b8, hemiGround: 0xc07848, hemiIntensity: 2.4, horizon: 0xf8c487, zenith: 0x8fb4de, stars: 0, lamps: 0 }, // #17's golden hour
  { y: 0.75, light: 0xfff2e0, lightIntensity: 3, hemiSky: 0xe0ecff, hemiGround: 0xc89468, hemiIntensity: 2.7, horizon: 0xdfe4e2, zenith: 0x4f88c8, stars: 0, lamps: 0 },
];

const UP = new THREE.Vector3(0, 1, 0);

export function skyAt(t: number) {
  const a = 2 * Math.PI * (t - 0.25);
  const sunDir = new THREE.Vector3(Math.cos(a), Math.sin(a) * Math.cos(DAY.tilt), Math.sin(a) * Math.sin(DAY.tilt)).applyAxisAngle(UP, DAY.yaw);
  const i = THREE.MathUtils.clamp(KEYS.filter((k) => k.y <= sunDir.y).length, 1, KEYS.length - 1);
  const [k0, k1] = [KEYS[i - 1], KEYS[i]];
  const f = THREE.MathUtils.clamp((sunDir.y - k0.y) / (k1.y - k0.y), 0, 1);
  const color = (key: 'light' | 'hemiSky' | 'hemiGround' | 'horizon' | 'zenith') => new THREE.Color(k0[key]).lerp(new THREE.Color(k1[key]), f);
  const lerp = (key: 'lightIntensity' | 'hemiIntensity' | 'stars' | 'lamps') => THREE.MathUtils.lerp(k0[key], k1[key], f);
  return {
    sunDir,
    lightDir: sunDir.y >= 0 ? sunDir.clone() : sunDir.clone().negate(), // the moon sits opposite the sun
    light: color('light'),
    lightIntensity: lerp('lightIntensity'),
    hemiSky: color('hemiSky'),
    hemiGround: color('hemiGround'),
    hemiIntensity: lerp('hemiIntensity'),
    horizon: color('horizon'), // also the fog colour, so terrain always melts into the sky
    zenith: color('zenith'),
    stars: lerp('stars'),
    lamps: lerp('lamps'), // headlight level, 0 by day
  };
}

// Desert air: dusty (high turbidity), few clouds. Haze is the fog colour, melting terrain into the sky's horizon.
export const ATMOSPHERE = { turbidity: 8, rayleigh: 1.5, mie: 0.006, mieG: 0.8, clouds: 0.15, skyGain: 0.45, fogDensity: 0.0032, exposure: 0.9 };

// Shared by both renderers; sky and environment baking remain renderer-specific.
export function createSceneLighting(renderer: Pick<THREE.WebGLRenderer, 'setPixelRatio' | 'setSize' | 'toneMapping' | 'toneMappingExposure'> & { shadowMap: { enabled: boolean } }, savedTime?: number) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = ATMOSPHERE.exposure;

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0, ATMOSPHERE.fogDensity); // aerial haze; ~99% opaque by the far chunk ring (~650 m)
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1000);

  const hemi = new THREE.HemisphereLight(); // night fill only: by day the sky's environment map lights everything
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(); // the moon too, at night: still the only shadow caster
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.042;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const param = Number(new URL(location.href).searchParams.get('time') ?? NaN);
  let t = Number.isFinite(param) ? ((param % 1) + 1) % 1 : savedTime ?? DAY.start;
  const airborne = new THREE.Color(0xe4ac76);
  function advance(dt: number, focus: THREE.Vector3, storm: number) {
    t = (t + dt / DAY.length) % 1;
    const s = skyAt(t);
    sun.color.copy(s.light);
    sun.intensity = s.lightIntensity * (1 - 0.72 * storm);
    hemi.color.copy(s.hemiSky);
    hemi.groundColor.copy(s.hemiGround);
    hemi.intensity = s.hemiIntensity * (1 - THREE.MathUtils.smoothstep(s.sunDir.y, -0.15, 0.05)) + 0.34 + 0.25 * storm;
    renderer.toneMappingExposure = ATMOSPHERE.exposure * (1 - 0.45 * THREE.MathUtils.smoothstep(s.sunDir.y, 0.25, 0.8));
    fog.density = ATMOSPHERE.fogDensity + storm * storm * 0.029;
    fog.color.copy(s.horizon).lerp(airborne, storm * (1 - s.lamps * 0.92));
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(s.lightDir, 100);
    return s;
  }
  return { scene, camera, fog, advance, time: () => t };
}

export function createScene(savedTime?: number) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const { scene, camera, fog, advance, time } = createSceneLighting(renderer, savedTime);
  document.body.appendChild(renderer.domElement);

  // Preetham sky, extended with stars, the moon, and a horizon haze band in the fog colour.
  const sky = new Sky();
  sky.scale.setScalar(900);
  const material = sky.material as THREE.ShaderMaterial;
  const uniforms = material.uniforms;
  Object.assign(uniforms, { storm: { value: 0 }, haze: { value: new THREE.Color() }, stars: { value: 0 }, skyGain: { value: ATMOSPHERE.skyGain }, moonDir: { value: new THREE.Vector3() } });
  uniforms.turbidity.value = ATMOSPHERE.turbidity;
  uniforms.rayleigh.value = ATMOSPHERE.rayleigh;
  uniforms.mieCoefficient.value = ATMOSPHERE.mie;
  uniforms.mieDirectionalG.value = ATMOSPHERE.mieG;
  uniforms.cloudCoverage.value = ATMOSPHERE.clouds;
  const tail = 'gl_FragColor = vec4( texColor, 1.0 );';
  if (!material.fragmentShader.includes(tail)) throw new Error('Sky shader changed: update the haze/star patch');
  material.fragmentShader = 'uniform vec3 haze, moonDir;\nuniform float stars, skyGain, storm;\n' + material.fragmentShader.replace(tail, `
    texColor *= skyGain;
    texColor += stars * mix(vec3(0.018, 0.034, 0.071), vec3(0.002, 0.004, 0.016), smoothstep(0.0, 0.86, direction.y));
    float star = step(0.9985, fract(sin(dot(floor(direction * 300.0), vec3(12.9898, 78.233, 45.164))) * 43758.5453));
    texColor += stars * (star * smoothstep(0.0, 0.2, direction.y) * 0.8 + smoothstep(0.99996, 0.99998, dot(direction, moonDir)) * vec3(0.8, 0.85, 0.95));
    ${tail}`).replace('#include <tonemapping_fragment>', `
    #include <tonemapping_fragment>
    // Terrain fog is applied after tone mapping. Keep the same colour on
    // both sides of the horizon even when the sun and exposure change.
    float visibility = smoothstep(0.0, 0.15, direction.y) * (1.0 - storm * (0.97 - 0.38 * max(0.0, direction.y)));
    gl_FragColor.rgb = mix(haze, gl_FragColor.rgb, visibility);`);
  scene.add(sky);

  // The sky (and a sand floor lit by the sun) as an environment map: diffuse sky light and reflections.
  // Baked once per day keyframe at startup and blended as time moves on (see environment.ts), never re-baked live.
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, material);
  envSky.scale.setScalar(900);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ fog: false }));
  floor.position.y = -2;
  envScene.add(envSky, floor);
  const sand = new THREE.Color(0.8, 0.6, 0.4).convertSRGBToLinear();
  const environment = createSkyEnvironment(renderer, envScene, (keyTime) => {
    const s = skyAt(keyTime);
    uniforms.showSunDisc.value = 0; // the sun's energy comes from the directional light
    floor.material.color.copy(s.light).multiplyScalar(s.lightIntensity * Math.max(s.lightDir.y, 0) / Math.PI).multiply(sand);
    uniforms.haze.value.copy(s.horizon); // clear-weather fog colour
    uniforms.storm.value = 0;
    uniforms.turbidity.value = ATMOSPHERE.turbidity;
    uniforms.sunPosition.value.copy(s.sunDir);
    uniforms.moonDir.value.copy(s.sunDir).negate();
    uniforms.stars.value = s.stars;
  }); // keeps envScene: a restored WebGL context re-bakes from it
  scene.environment = environment.texture;

  // Advance the clock and update the renderer-specific sky and environment.
  function update(dt: number, focus: THREE.Vector3, storm = 0) {
    const s = advance(dt, focus, storm);
    environment.update(time(), fog.color, storm * 0.75); // storm dust covers ~3/4 of the sky (see the haze patch); may re-pose the sky, so first
    uniforms.showSunDisc.value = 1;
    uniforms.haze.value.copy(fog.color);
    uniforms.storm.value = storm;
    uniforms.turbidity.value = ATMOSPHERE.turbidity + storm * 9;
    uniforms.sunPosition.value.copy(s.sunDir);
    uniforms.moonDir.value.copy(s.sunDir).negate();
    uniforms.stars.value = s.stars;
    uniforms.time.value += dt;
    sky.position.copy(camera.position);
    return Math.max(s.lamps, storm * 0.78);
  }

  update(0, new THREE.Vector3());

  const makeMirrors = (truck: Truck) => createMirrors(truck, scene, renderer);
  return { renderer, scene, camera, update, time, sunDirection: uniforms.sunPosition.value as THREE.Vector3, makeMirrors };
}
