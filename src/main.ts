import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCameraRig } from './camera';
import { createChunks, groundAt } from './chunks';
import { detailTruck } from './details';
import { createDust } from './dust';
import { createExpedition } from './expedition';
import { createGraphicsQuality, FULL_GRAPHICS_QUALITY } from './graphicsQuality';
import { createJournal, latestSeed, loadJourney, saveJourney } from './journey';
import { createHud } from './hud';
import { readInput, releaseInput } from './input';
import { loadRocks } from './rocks';
import { createScene } from './scene';
import { createSand, loadSand } from './sand';
import { createLandscape, LAND } from './landscape';
import { createScenery } from './scenery';
import { createSound, engineSpeed } from './sound';
import { createWeather } from './weather';
import { findFlatSpot, seedFromUrl } from './terrain';
import { createTouchControls } from './touch';
import { createTracks } from './tracks';
import { createTruck, switchTruck } from './truck';

const STEP = 1 / 60;

await RAPIER.init();
const seed = seedFromUrl(latestSeed());
const landscape = createLandscape(seed);
const saved = loadJourney(seed, (x, z) => groundAt(landscape.duneOffset, x, z));
const { height, softness, spawn } = landscape;
const vehicle = saved?.truck.vehicle ?? 'canonero';
const [model, scans, rocks] = await Promise.all([
  vehicle === 'dreadnought' ? null : new GLTFLoader().loadAsync(new URL('models/prado-j90.glb', document.baseURI).href).then(g => g.scene), loadSand(), loadRocks(),
]).catch((error) => {
  document.body.textContent = 'Could not load the truck model. Reload to try again.';
  throw error;
});
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = STEP;

const sand = createSand(scans, height);
const ground = { ...sand.uniforms, ...rocks.maps };
// ?renderer=webgpu opts into the WebGPU preview (see webgpu.ts). Without WebGPU, keep the WebGL game.
const preview = new URLSearchParams(location.search).get('renderer') === 'webgpu' && 'gpu' in navigator && navigator.gpu
  ? await import('./webgpu').then((m) => m.createWebGPUScene(ground, saved?.clock, saved?.elapsed)).catch((error) => {
    console.warn('WebGPU preview unavailable, using WebGL', error);
    return undefined;
  })
  : undefined;
const { renderer, scene, camera, update, time, sunDirection, makeMirrors } = preview ?? createScene(saved?.clock);
renderer.domElement.dataset.renderer = preview ? 'webgpu' : 'webgl';
const quality = matchMedia('(pointer: coarse)').matches ? createGraphicsQuality() : undefined;
const start = saved ? new THREE.Vector3().fromArray(saved.truck.position) : new THREE.Vector3(spawn.x, height(spawn.x, spawn.z) + 1.5, spawn.z);
const chunks = createChunks(world, scene, landscape, ground);
chunks.update(start, Infinity);

const truck = createTruck(world, scene, start, softness, model, saved?.truck);
// Settle a new vehicle onto its springs before showing the first frame.
// A resumed drive may be airborne or mid-turn and must keep its momentum.
if (!saved) {
  const idle = { throttle: 0, brake: 0, steer: 0 };
  for (let i = 0; i < 72; i++) {
    truck.update(idle, STEP);
    world.step();
  }
}
truck.render(1);
const details = detailTruck(truck, scene);
const mirrors = makeMirrors(truck);
const rig = createCameraRig(camera, truck, height, saved?.view);
const weather = createWeather(seed, saved?.elapsed);
const scenery = createScenery(seed, world, scene, landscape, spawn, rocks, ground);
const dust = createDust(scene, truck, landscape, sunDirection, sand.uniforms);
const tracks = createTracks(scene, truck, landscape, sand.uniforms);
if (saved) tracks.restore(saved.tracks);
const journal = createJournal(saved?.journal);
createTouchControls();
const sound = createSound();
const fwd = new THREE.Vector3();
let switching = false;
const ui = createExpedition({
  vehicle,
  switchVehicle() {
    switching = true;
    if (save()) location.reload();
    else switching = false;
    return switching;
  },
  seed, land: landscape, journal: journal.data, rig, truck, save, survey: scenery.survey,
  volume: sound.setVolume,
  reset() {
    const p = truck.body.translation();
    const spot = findFlatSpot(height, softness, p.x, p.z);
    truck.reset(spot.x, spot.z, height(spot.x, spot.z));
  },
});
const hud = createHud(ui.useBoards);
if (saved) ui.notify('Drive resumed · ' + LAND[landscape.region(start.x, start.z)]);
else ui.notify(matchMedia('(pointer: coarse)').matches ? 'Drag to drive · pause for photos and recovery' : 'WASD to drive · M map · P photo · Esc controls');

let lastSave = weather.wind.time;
function save() {
  lastSave = weather.wind.time;
  const snapshot = truck.snapshot();
  return saveJourney({
    version: 2, seed, clock: time(), elapsed: lastSave, view: rig.view(),
    truck: switching ? switchTruck(snapshot) : snapshot, journal: journal.data, tracks: tracks.snapshot(),
  });
}

let acc = 0;
let last = performance.now();
document.addEventListener('visibilitychange', () => {
  last = performance.now();
  quality?.reset();
  if (document.hidden) {
    releaseInput();
    save();
  }
});
addEventListener('pagehide', save);

let storageWarned = false;
let paused = false;
let resized = false;
addEventListener('resize', () => { resized = true; });
renderer.setAnimationLoop((now) => {
  const elapsed = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.25);
  last = now;
  if (document.hidden) return;
  const input = readInput(elapsed);
  ui.controller(input.pad, elapsed);
  const photo = ui.mode() === 'photo';
  const stopped = ui.mode() !== 'drive';
  if (stopped || resized) quality?.reset();
  else quality?.sample(elapsed * 1000);
  // A static menu needs no GPU work after the first paused frame.
  if (stopped && paused && !photo && !resized) return;
  paused = stopped && !photo;
  resized = false;
  const graphics = (!photo && quality?.current()) || FULL_GRAPHICS_QUALITY;
  if (quality) {
    const maxPixelRatio = Math.min(devicePixelRatio, 1.5);
    const pixelRatio = Math.max(Math.min(1, maxPixelRatio), maxPixelRatio * graphics.resolution);
    if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
  }
  const dt = stopped ? 0 : elapsed;
  acc += dt;
  while (acc >= STEP) {
    truck.update(input, STEP);
    world.step();
    acc -= STEP;
  }

  truck.render(acc / STEP);
  fwd.set(1, 0, 0).applyQuaternion(truck.mesh.quaternion);
  const state = truck.state();
  const wind = weather.update(dt);
  const center = truck.mesh.position;
  if (!stopped) {
    hud.update(state, fwd.x, fwd.z, dt);
    tracks.update(wind.time, state.sinkage);
  }
  if (!stopped || photo) chunks.update(center);
  rig.update(dt, photo);
  const level = update(dt, center, wind.storm);
  sand.update(truck, fwd, sunDirection, wind.storm);
  chunks.atmosphere(wind.time, Math.max(0, -Math.cos(time() * Math.PI * 2)) * (1 - wind.storm));
  const sites = scenery.update(center, wind, level);
  dust.update(dt, wind, level, renderer.domElement.height);
  truck.headlights(level);
  const rpm = truck.racing ? state.rpm : engineSpeed(truck.motion, state.rpm, state.gear);
  const inside = rig.view() === 'driver' && !photo;
  details(level, inside, state.gear, rpm, renderer.domElement.height);
  sound.update(truck, rpm, wind, stopped, inside);
  if (!stopped) {
    const discovery = journal.update(center, sites);
    if (discovery) ui.notify(discovery);
    ui.navigate(sites, Math.atan2(fwd.z, fwd.x));
    if (wind.time - lastSave >= 12 && !save() && !storageWarned) {
      storageWarned = true;
      ui.notify('Storage unavailable · this drive cannot be saved');
    }
  }
  mirrors(inside, now, graphics.mirrorFps);
  renderer.render(scene, camera);
  ui.afterRender(renderer.domElement);
});
