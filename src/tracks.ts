import * as THREE from 'three';
import type { Landscape } from './landscape';
import { sandGLSL, sandLighting, type SandMaps } from './sand';
import type { createTruck } from './truck';

// Wheel, time, world contact, lateral angle, sinkage. A negative angle offset
// flags a fresh strip after a jump so it never joins a previous touchdown.
export type TrackSample = [number, number, number, number, number, number, number];

export const TRACKS = {
  segmentsPerWheel: 1024,
  spacing: 0.3, // m
  width: 0.46, // m, footprint plus displaced shoulders
  lift: 0.015, // m above the contact plane
  fade: 240, // seconds before wind softens the shoulders
};

export function createTracks(
  scene: THREE.Scene,
  truck: ReturnType<typeof createTruck>,
  land: Pick<Landscape, 'height' | 'softness' | 'groundColor' | 'sandCover'>,
  sand: SandMaps,
) {
  const { height, softness, groundColor } = land;
  const wheelCount = truck.vehicle.numWheels();
  const count = wheelCount * TRACKS.segmentsPerWheel * 6;
  const geometry = new THREE.BufferGeometry();
  function attribute(name: string, size: number) {
    const a = new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  }
  const position = attribute('position', 3);
  const normal = attribute('normal', 3);
  const color = attribute('color', 3);
  const born = attribute('born', 1);
  born.array.fill(-1e9);
  const groove = attribute('groove', 2); // across (-1..1), along (m)
  const across = attribute('across', 3);
  const depth = attribute('depth', 2); // indentation, sand cover
  const attributes = [position, normal, color, born, groove, across, depth];
  const uTime = { value: 0 };

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sand, { uTime });
    const varying = `
      varying float vBorn, vDepth, vCover;
      varying vec2 vGroove;
      varying vec3 vAcross, vWorld;
    `;
    shader.vertexShader = `
      attribute float born;
      attribute vec2 depth;
      attribute vec2 groove;
      attribute vec3 across;
      ${varying}
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vBorn = born;
      vDepth = depth.x;
      vCover = depth.y;
      vWorld = position; // the contact strip is already in world space
      vGroove = groove;
      vAcross = normalMatrix * across;
    `);
    shader.fragmentShader = `uniform float uTime;\n${varying}${sandGLSL}` + sandLighting(shader.fragmentShader)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float age = clamp(1.0 - (uTime - vBorn) / ${TRACKS.fade.toFixed(1)}, 0.0, 1.0);
        float cover = vCover;
        vec3 scan = sandSample(vWorld.xz);
        float pressure = smoothstep(0.04, 0.88, vDepth);
        float detail = 1. - smoothstep(.055, .39, fwidth(vGroove.x));
        float spill = sin(6.7 * vGroove.y + sin(vGroove.y * 8.7) + 1.7 * vGroove.x);
        float scatter = .32 * (scan.z - 1.) + .05 * spill;
        float x = abs(vGroove.x) + scatter * detail;
        float bed = 1. - smoothstep(.38, .68, x);
        float edge = 1. - smoothstep(.71, .98, x);
        diffuseColor.a *= age * edge * smoothstep(0., .26, vGroove.y) * (.17 + .83 * cover) * (.47 + .53 * smoothstep(.05, .29, vDepth));

        // Stagger the shoulder lugs and centre blocks. Filter the tread
        // independently of the wider rut so it fades first at distance.
        float phase = vGroove.y * 13.9;
        float footprint = (1. - smoothstep(.13, .52, fwidth(phase))) * detail;
        float lug = sin(6.28318 * (phase + x * .87 + .22 * sign(vGroove.x) + .43 * smoothstep(.25, .31, x)));
        float tread = footprint * (smoothstep(-.4, .4, lug) - .5) * bed;
        float shoulder = smoothstep(.57, .73, x) * (1. - smoothstep(.73, .94, x));
        diffuseColor.rgb *= (1. + (.31 + .45 * shoulder) * (scan.z - 1.))
          * (1. - bed * (.23 + .20 * pressure) - tread * .33 + shoulder * .11);
      `)
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        float wall = smoothstep(.36, .58, x) * (1. - smoothstep(.58, .73, x));
        float berm = smoothstep(.71, .82, x) * (1. - smoothstep(.82, .98, x));
        float slope = sign(vGroove.x) * (.66 * wall - .53 * berm) * (.19 + .81 * pressure)
          * (1. + .24 * spill) * detail;
        vec3 grain = mat3(viewMatrix) * vec3(scan.x, 0., scan.y);
        normal = normalize(vNormal - normalize(vAcross) * slope + grain * (.28 + .54 * shoulder));
      `);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // ring slots can be far apart, so one bounds check cannot cull them safely
  scene.add(mesh);

  const footprint = () => ({
    point: new THREE.Vector3(), side: new THREE.Vector3(), normal: new THREE.Vector3(),
    color: new THREE.Color(), depth: 0, cover: 0, width: 0, along: 0,
  });
  const last = Array.from({ length: wheelCount }, footprint);
  const current = footprint();
  const touching = Array.from({ length: wheelCount }, () => false);
  const next = new Uint16Array(wheelCount);
  const point = new THREE.Vector3();
  const side = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const rgb: [number, number, number] = [0, 0, 0];

  function write(vertex: number, p: typeof current, sign: number, time: number) {
    position.setXYZ(vertex, p.point.x + p.side.x * p.width * sign, p.point.y + p.side.y * p.width * sign + TRACKS.lift, p.point.z + p.side.z * p.width * sign);
    normal.setXYZ(vertex, p.normal.x, p.normal.y, p.normal.z);
    color.setXYZ(vertex, p.color.r, p.color.g, p.color.b);
    born.setX(vertex, time);
    groove.setXY(vertex, sign, p.along);
    across.setXYZ(vertex, p.side.x, p.side.y, p.side.z);
    depth.setXY(vertex, p.depth, p.cover);
  }

  const history = new Array<TrackSample>(2048);
  let cursor = 0;
  function stamp(i: number, time: number, sink: number, surface?: { x: number; y: number; z: number } | null) {
    const previous = last[i];
    const distance = point.distanceTo(previous.point);
    if (distance > 6) touching[i] = false; // flip or reset
    if (touching[i] && distance < TRACKS.spacing) return;
    const soft = softness(point.x, point.z);
    current.point.copy(point);
    current.normal.set(height(point.x - 2, point.z) - height(point.x + 2, point.z), 4, height(point.x, point.z - 2) - height(point.x, point.z + 2)).normalize();
    const contactNormal = surface ?? current.normal;
    current.side.copy(side);
    current.side.y = -(contactNormal.x * side.x + contactNormal.z * side.z) / Math.max(0.4, contactNormal.y);
    groundColor(point.x, point.z, soft, rgb);
    current.color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    current.cover = land.sandCover(point.x, point.z);
    current.depth = 0.08 + soft * (0.55 + 0.65 * sink) * (0.9 + 0.1 * Math.sin(point.x * 2.3 + Math.sin(point.z * 1.7)));
    current.width = TRACKS.width / 2 * (1 + 0.025 * Math.sin(point.x * 3.7 + point.z * 2.3) + 0.015 * Math.sin(point.x * 8.1 - point.z));
    current.along = touching[i] ? previous.along + distance : 0;

    if (touching[i]) {
      const slot = (i * TRACKS.segmentsPerWheel + next[i]) * 6;
      write(slot, previous, -1, time);
      write(slot + 1, previous, 1, time);
      write(slot + 2, current, -1, time);
      write(slot + 3, previous, 1, time);
      write(slot + 4, current, 1, time);
      write(slot + 5, current, -1, time);
      for (const a of attributes) {
        a.addUpdateRange(slot * a.itemSize, 6 * a.itemSize);
        a.needsUpdate = true;
      }
      next[i] = (next[i] + 1) % TRACKS.segmentsPerWheel;
    }
    previous.point.copy(current.point);
    previous.side.copy(current.side);
    previous.normal.copy(current.normal);
    previous.color.copy(current.color);
    previous.depth = current.depth;
    previous.cover = current.cover;
    previous.width = current.width;
    previous.along = current.along;
    const angle = Math.atan2(side.z, side.x) - (touching[i] ? 0 : 10);
    history[cursor] = [i, time, point.x, point.y, point.z, angle, sink];
    cursor = (cursor + 1) % history.length;
    touching[i] = true;
  }

  function restore(samples: TrackSample[]) {
    for (const [i, time, x, y, z, angle, sink] of samples) {
      point.set(x, y, z);
      const start = angle < -5;
      if (start) touching[i] = false;
      const a = angle + (start ? 10 : 0);
      side.set(Math.cos(a), 0, Math.sin(a));
      stamp(i, time, sink);
    }
  }

  function snapshot() {
    return history.slice(cursor).concat(history.slice(0, cursor))
      .filter((p) => p && uTime.value - p[1] < TRACKS.fade)
      .map((p) => p.map((v) => Math.round(v * 1000) / 1000) as TrackSample);
  }

  function update(time: number, sinkage: readonly number[]) {
    uTime.value = time;
    rotation.copy(truck.body.rotation());
    side.set(0, 0, 1).applyQuaternion(rotation).setY(0).normalize();

    for (let i = 0; i < wheelCount; i++) {
      const contact = truck.vehicle.wheelIsInContact(i) && truck.vehicle.wheelContactPoint(i);
      if (!contact) {
        touching[i] = false;
        continue;
      }
      point.copy(contact);
      stamp(i, time, sinkage[i], truck.vehicle.wheelContactNormal(i));
    }
  }

  return { update, restore, snapshot };
}
