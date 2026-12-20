// Opt-in WebGPU preview (?renderer=webgpu). Loaded only by a dynamic import, so
// the default WebGL game never fetches this module or three/webgpu.
//
// The game's custom GLSL (ShaderMaterial, onBeforeCompile patches) cannot run on
// WebGPU. Bounded compromises, applied only to objects in this renderer's scene:
// - Terrain and tyre tracks get scoped TSL ports of the sand shading (webgpuTerrain.ts).
// - Stock PBR for the other patched materials: rocks, paint, tyres and water
//   keep their colours, vertex colours and lighting, without stone texture,
//   dust coats or water waves.
// - Small node ports where stock would look wrong: the horizon silhouette's
//   fade and the camp fire's glow.
// - Hidden: GLSL point sprites (driving dust and lamp halos).
// - The sky environment blends the shared environment.ts keyframes, baked once
//   at startup (webgpuEnvironment.ts), like the WebGL path.
import * as THREE from 'three/webgpu';
import {
  cameraPosition, dot, float, floor, fract, materialOpacity, max, mix,
  normalize, positionLocal, positionWorld, pow, sin, smoothstep, step, uniform, uv, vec3, vec4,
} from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { Truck } from './mirrors';
import type { GroundMaps } from './rocks';
import { ATMOSPHERE, createSceneLighting, skyAt } from './scene';
import { TRACKS } from './tracks';
import { createWebGPUSkyEnvironment } from './webgpuEnvironment';
import { createWebGPUMirrors } from './webgpuMirrors';
import { terrainMaterial, tracksMaterial } from './webgpuTerrain';

type Clock = THREE.UniformNode<'float', number>;

const stockCompile = THREE.Material.prototype.onBeforeCompile;

// What the preview does with one material. Exported for tests.
export function previewKind(object: THREE.Object3D, material: THREE.Material) {
  if ((material as THREE.NodeMaterial).isNodeMaterial) return 'node';
  if ((material as THREE.ShaderMaterial).isShaderMaterial) {
    const glow = (material as THREE.ShaderMaterial).uniforms.glow;
    return (object as THREE.Mesh).isMesh && glow ? 'glow' : 'hide';
  }
  if (material.onBeforeCompile === stockCompile) return 'stock';
  const geometry = (object as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  if (geometry?.hasAttribute('surfaceType')) return 'terrain';
  if (geometry?.hasAttribute('born') && geometry.hasAttribute('groove')) return 'tracks';
  if ((material as THREE.MeshBasicMaterial).isMeshBasicMaterial) return 'horizon';
  return 'stock';
}

// Camp fire halo. Keeps the original uniforms, so scenery's tick still drives it.
function glowMaterial(source: THREE.ShaderMaterial) {
  const glow = uniform(0).onObjectUpdate(() => source.uniforms.glow.value as number);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  material.colorNode = vec3(1, 0.34, 0.04);
  material.opacityNode = glow.mul(pow(max(0, float(1).sub(uv().sub(0.5).length().mul(2))), 2));
  return Object.assign(material, { uniforms: source.uniforms });
}

// Node slots added here are read only by WebGPURenderer, which copies them into
// its own node material. These instances never reach a WebGL renderer.
// `done` maps each source material to what the preview draws instead (often itself).
export function adaptMaterials(root: THREE.Object3D, clock: Clock, ground: GroundMaps, done = new WeakMap<THREE.Material, THREE.Material>()) {
  function adapt(object: THREE.Object3D, material: THREE.Material) {
    let result = done.get(material);
    if (result) return result;
    result = material;
    const kind = previewKind(object, material);
    if (kind === 'hide') material.visible = false;
    else if (kind === 'horizon') Object.assign(material, { opacityNode: materialOpacity.mul(smoothstep(-16, 62, positionLocal.y)) });
    else if (kind === 'glow') result = glowMaterial(material as THREE.ShaderMaterial);
    else if (kind === 'terrain' || kind === 'tracks') {
      const source = material as THREE.MeshStandardMaterial;
      result = kind === 'terrain' ? terrainMaterial(source, ground) : tracksMaterial(source, ground, clock, TRACKS.fade);
    }
    done.set(material, result);
    done.set(result, result);
    return result;
  }
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    const material = mesh.material;
    if (!material) return;
    if (!Array.isArray(material)) mesh.material = adapt(object, material);
    else for (let i = 0; i < material.length; i++) material[i] = adapt(object, material[i]);
  });
}

// The Preetham sky of scene.ts with its haze band, stars and moon, in TSL.
function createSky() {
  const sky = new SkyMesh();
  sky.scale.setScalar(900);
  sky.turbidity.value = ATMOSPHERE.turbidity;
  sky.rayleigh.value = ATMOSPHERE.rayleigh;
  sky.mieCoefficient.value = ATMOSPHERE.mie;
  sky.mieDirectionalG.value = ATMOSPHERE.mieG;
  sky.cloudCoverage.value = ATMOSPHERE.clouds;
  const haze = uniform(new THREE.Color());
  const stars = uniform(0);
  const storm = uniform(0);
  const moonDir = uniform(new THREE.Vector3());
  const direction = normalize(positionWorld.sub(cameraPosition));
  const star = step(0.9985, fract(sin(dot(floor(direction.mul(300)), vec3(12.9898, 78.233, 45.164))).mul(43758.5453)));
  const color = (sky.material.colorNode as THREE.Node<'vec4'>).rgb.mul(ATMOSPHERE.skyGain)
    .add(stars.mul(mix(vec3(0.018, 0.034, 0.071), vec3(0.002, 0.004, 0.016), smoothstep(0, 0.86, direction.y))))
    .add(stars.mul(vec3(star.mul(smoothstep(0, 0.2, direction.y)).mul(0.8))
      .add(vec3(0.8, 0.85, 0.95).mul(smoothstep(0.99996, 0.99998, dot(direction, moonDir))))));
  const visibility = smoothstep(0, 0.15, direction.y).mul(float(1).sub(storm.mul(float(0.97).sub(max(0, direction.y).mul(0.38)))));
  sky.material.colorNode = vec4(mix(haze, color, visibility), 1);
  return { sky, haze, stars, storm, moonDir };
}

// Same contract as createScene in scene.ts. Rejects, leaving no canvas behind,
// when WebGPU is unavailable, so the caller can fall back to WebGL.
// `elapsed` is the weather clock the tracks use for their fade (saved.elapsed).
export async function createWebGPUScene(ground: GroundMaps, savedTime?: number, elapsed = 0) {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu || !(await gpu.requestAdapter())) throw new Error('No WebGPU adapter');
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  try {
    await renderer.init();
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  // three falls back to its own WebGL2 backend; the game's WebGL path is better.
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) {
    renderer.dispose();
    throw new Error('WebGPU device unavailable');
  }
  const { scene, camera, fog, advance, time } = createSceneLighting(renderer, savedTime);

  const { sky, haze, stars, storm: skyStorm, moonDir } = createSky();
  scene.add(sky);

  // Environment: the sky (sharing its material) plus a sunlit sand floor, as in scene.ts.
  // Baked once per day keyframe here and blended as time moves on, never re-baked live.
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, sky.material);
  envSky.scale.setScalar(900);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ fog: false }));
  floor.position.y = -2;
  floor.renderOrder = 1; // the key targets have no depth buffer: draw the floor over the sky
  envScene.add(envSky, floor);
  const sand = new THREE.Color(0.8, 0.6, 0.4).convertSRGBToLinear();
  const environment = createWebGPUSkyEnvironment(renderer, envScene, (keyTime) => {
    const s = skyAt(keyTime);
    sky.showSunDisc.value = 0; // the sun's energy comes from the directional light
    floor.material.color.copy(s.light).multiplyScalar(s.lightIntensity * Math.max(s.lightDir.y, 0) / Math.PI).multiply(sand);
    haze.value.copy(s.horizon); // clear-weather fog colour
    skyStorm.value = 0;
    sky.turbidity.value = ATMOSPHERE.turbidity;
    sky.sunPosition.value.copy(s.sunDir);
    moonDir.value.copy(s.sunDir).negate();
    stars.value = s.stars;
  });
  sky.showSunDisc.value = 1;
  scene.environment = environment.texture;

  // Adapt the whole scene once, then only subtrees added to the scene since the
  // last frame (streamed chunks, scenery, tracks). Children added later to an
  // object already in the scene are not seen.
  const clock = uniform(elapsed);
  const done = new WeakMap<THREE.Material, THREE.Material>();
  let added: THREE.Object3D[] | undefined;
  scene.addEventListener('childadded', ({ child }) => added?.push(child));
  scene.onBeforeRender = () => {
    if (!added) {
      adaptMaterials(scene, clock, ground, done);
      added = [];
    } else if (added.length) {
      for (const child of added) adaptMaterials(child, clock, ground, done);
      added.length = 0;
    }
  };

  function update(dt: number, focus: THREE.Vector3, storm = 0) {
    clock.value += dt;
    const s = advance(dt, focus, storm);
    environment.update(time(), fog.color, storm * 0.75); // storm dust covers ~3/4 of the sky, as in scene.ts
    haze.value.copy(fog.color);
    skyStorm.value = storm;
    sky.turbidity.value = ATMOSPHERE.turbidity + storm * 9;
    sky.sunPosition.value.copy(s.sunDir);
    moonDir.value.copy(s.sunDir).negate();
    stars.value = s.stars;
    sky.position.copy(camera.position);
    return Math.max(s.lamps, storm * 0.78);
  }

  update(0, new THREE.Vector3());
  document.body.appendChild(renderer.domElement);

  const makeMirrors = (truck: Truck) => createWebGPUMirrors(truck, scene, renderer);
  return { renderer, scene, camera, update, time, sunDirection: sky.sunPosition.value, makeMirrors };
}
