import * as THREE from 'three';
import { Parts, type Point } from './geometry';
import { prng } from './terrain';

type Random = () => number;
const bark = 0x59422e;
const dark = 0x28251f;
const cloth = 0x813a26;

// A strip with separately shaded faces for both sides of cloth and leaves.
function strip(parts: Parts, color: number, pairs: [Point, Point][]) {
  const vertices: number[] = [];
  for (let i = 1; i < pairs.length; i++) {
    const [a, b] = pairs[i - 1], [c, d] = pairs[i];
    vertices.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...b, ...a, ...d, ...b, ...c);
  }
  parts.triangles(vertices, color);
}

// The same cutout supplies all the leaf sprays in the desert.
let leafTexture: THREE.CanvasTexture | undefined;
function leafSpray() {
  if (leafTexture) return leafTexture;
  const image = document.createElement('canvas');
  image.width = image.height = 256;
  const ctx = image.getContext('2d')!;
  const rng = prng('acacia');
  for (let i = 0; i < 62; i++) {
    const a = i * 2.4, r = (0.22 + 0.77 * Math.sqrt(rng())) * 111;
    const x = 128 + r * Math.cos(a), y = 128 + r * Math.sin(a);
    ctx.strokeStyle = '#584329';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(x, y); ctx.stroke();
    for (let j = 0; j < 52; j++) {
      const b = rng() * 6.28, length = Math.sqrt(rng()) * (15 + 19 * rng());
      const shade = Math.round(132 + rng() * 122);
      ctx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + (shade - 25) + ')';
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(b) * length, y + Math.sin(b) * length, 2.2 + 3.8 * rng(), 1.2 + rng() * 2, b, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  leafTexture = new THREE.CanvasTexture(image);
  leafTexture.colorSpace = THREE.SRGBColorSpace;
  return leafTexture;
}

export function acacia(random: Random) {
  const tree = new Parts();
  const canopy = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ map: leafSpray(), alphaTest: 0.39, side: THREE.DoubleSide, roughness: 0.95 }), 450);
  canopy.count = 0;
  canopy.castShadow = canopy.receiveShadow = true;
  const leaf = new THREE.Object3D();
  tree.rod(bark, [0, -0.53, 0], [0.18, 0.87, 0.104], 0.303, 0.212, 12);
  tree.rod(bark, [0.17, 0.827, 0.102], [0.26, 1.68, 0.1], 0.218, 0.178, 12);
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4;
    const c = Math.cos(a), s = Math.sin(a);
    const fork: Point = [c * (0.62 + random()), 2.15 + random() * 0.68, s * (0.71 + random())];
    tree.rod(bark, [0.23, 1.25 + 0.4 * random(), 0.1], fork, 0.106, 0.067);
    for (let k = -1; k <= 1; k++) {
      const r = 1.47 + random() * 2.6;
      const x = c * r + k * s * 0.7, z = s * r - k * c * 0.7;
      const h = 4.2 + 0.58 * random() - 0.33 * r;
      const end: Point = [x, h, z];
      const elbow: Point = [(fork[0] + x) / 2, h - 0.65 + 0.41 * random(), (fork[2] + z) / 2];
      tree.rod(bark, fork, elbow, 0.061, 0.039, 6);
      tree.rod(bark, elbow, end, 0.042, 0.019, 6);
      for (let t = 0; t < 5; t++) {
        const dx = (random() - 0.5) * 1.7, dz = (random() - 0.5) * 1.7;
        tree.rod(0x513921, end, [x + dx, h + 0.33, z + dz], 0.024, 0.009, 5);
        const green = [0x7e943c, 0x8e9636, 0xa39d46, 0x97a43e][Math.floor(random() * 4)];
        const y = h + 0.37 + random() * 0.22;
        for (let u = 0; u < 3; u++) {
          leaf.position.set(x + dx, y, z + dz);
          leaf.rotation.set(-1.35 + u * 0.66, a + u * 1.93, random() * 0.37 - 0.18, 'YXZ');
          leaf.scale.set(1.34 + random() * 0.78, u === 0 ? 1.27 : 0.55 + random() * 0.4, 1);
          leaf.updateMatrix();
          canopy.setMatrixAt(canopy.count, leaf.matrix);
          canopy.setColorAt(canopy.count++, new THREE.Color(green));
        }
      }
    }
  }
  const trunk = tree.mesh('umbrella-acacia');
  trunk.add(canopy);
  return trunk;
}

export function reeds(random: Random, height: (x: number, z: number) => number) {
  const clumps = new Parts();
  for (let i = 0; i < 145; i++) {
    const a = random() * Math.PI * 2;
    const r = 7.8 + random() ** 2 * 7.2;
    const x = 1.5 * r * Math.cos(a), z = r * Math.sin(a);
    const y = height(x, z) - 0.085;
    if (i % 6 === 0) {
      clumps.add(new THREE.DodecahedronGeometry(1).scale(0.19 + random() * 0.6, random() * 0.48, 0.43), 0x7b684d, x, y, z);
      continue;
    }
    const h = random() * 0.69 + 0.29;
    for (let k = 0; k < 10; k++) {
      const a = k * 2.4, dx = Math.cos(a), dz = Math.sin(a);
      const tip = y + h * (0.32 + 0.75 * random());
      const w = random() * 0.27;
      strip(clumps, [0x928539, 0x7b8136, 0x536527, 0xa59a51][Math.floor(random() * 4)], [
        [[x + dx * w, y, z + dz * w], [x + dx * w + dz * 0.074, y, z + dz * w - dx * 0.074]],
        [[x + dx * w * 2.1, tip, z + dz * w * 2.1], [x + dx * w * 2.04 + dz * 0.012, tip, z + dz * w * 2.04 - dx * 0.012]],
      ]);
    }
  }
  return clumps.mesh('reeds-and-stones');
}

export function palm(random: Random) {
  const tree = new Parts();
  const h = 4.9 + random() * 3.5;
  for (let i = 0; i < 15; i++) {
    const trunk = (t: number): Point => [0.72 * t * t, t * (h + 0.35) - 0.35, 0.32 * t];
    tree.rod(i % 2 ? 0x775133 : 0x674832, trunk(i / 15), trunk((i + 1) / 15), 0.216 - i * 0.003, 0.185 - i * 0.003, 10);
  }
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4, c = Math.cos(a), s = Math.sin(a);
    const length = 2.5 + random() * 1.4;
    const rise = 0.6 + 2.9 * i / 20;
    const leaf = (t: number, w: number): Point => [
      0.72 + c * t * length + s * w, h + rise * t - 2.64 * t * t - Math.abs(w) * 0.46, 0.32 + s * t * length - c * w,
    ];
    const color = i < 4 ? 0x907835 : i % 2 ? 0x4c6229 : 0x627735;
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      const width = Math.sin(Math.PI * (0.04 + t * 0.95)) * (0.33 + random() * 0.12);
      for (const sign of [-1, 1]) strip(tree, color, [
        [leaf(t, 0), leaf(t + 0.13, width * sign)], [leaf(t + 0.1, 0), leaf(t + 0.205, width * sign * 0.85)],
      ]);
    }
  }
  return tree.mesh('date-palm');
}

export function camp(random: Random) {
  const kit = new Parts();
  for (const sign of [-1, 1]) {
    const post: Point = [sign * 2.6, 2.44, 0];
    kit.rod(bark, [sign * 2.6, -0.42, 0], post, 0.056, 0.04);
    for (const side of [-1, 1]) {
      const corner: Point = [sign * 2.65, 1.09, side * 2.58];
      const peg: Point = [sign * 3.29, -0.13, side * 3.52];
      kit.rod(bark, [corner[0], -0.4, corner[2]], corner, 0.04);
      kit.rod(0xb49b77, corner, peg, 0.012);
      kit.rod(bark, peg, [peg[0], 0.21, peg[2]], 0.03);
    }
    const edge = (x: number, z: number): Point => [x * 2.66, 2.37 - (1 - x * x) * 0.39 - 1.28 * z - 0.16 * Math.sin(z * Math.PI), sign * z * 2.58];
    for (let k = 0; k < 12; k++) {
      const u = k / 12;
      const fabric: [Point, Point][] = [];
      for (let j = -5; j <= 5; j++) fabric.push([edge(j / 5, u), edge(j / 5, u + 1 / 12)]);
      strip(kit, k === 3 || k === 10 ? 0xa1845d : k % 2 ? 0x49332b : 0x51382b, fabric);
    }
    strip(kit, 0x5d4231, [[edge(-1, 1), [-2.7, -0.34, sign * 2.66]], [edge(1, 1), [2.7, -0.34, sign * 2.66]]]);
  }
  kit.box(cloth, [3.4, 0.043, 2.72], [1.32, 0.04, 0.06]);
  for (let i = 0; i < 5; i++) {
    kit.box(0x7d5633, [0.52, 0.42, 0.54], [1.83 + random(), 0.17, 1.91 + i * 0.18]);
    kit.rod(0x392c1f, [1.54, 0.31, -1.35], [2.24, 0.31, -1.35], 0.28);
  }
  for (let i = 0; i < 13; i++) kit.add(new THREE.DodecahedronGeometry(0.116 + random() * 0.061),
    0x574839, 4.28 + 0.59 * Math.cos(i * 0.484), 0.073, 0.59 * Math.sin(i * 0.484));
  for (let i = 0; i < 5; i++) kit.rod(dark, [3.86, 0.09, -0.41 + i * 0.18], [4.67, 0.13, 0.41 - i * 0.18], 0.061);
  return kit.mesh('woven-shelter');
}

export function wreck(random: Random) {
  const car = new Parts();
  const rust = 0x894327, patina = 0x966043;
  car.box(rust, [4.3, 0.53, 1.68], [0, 0.353, 0], -0.066);
  car.box(patina, [1.97, 0.091, 1.56], [-0.23, 1.31, 0], -0.08);
  car.box(dark, [1.86, 0.319, 1.45], [-0.26, 0.643, 0]);
  for (const s of [-1, 1]) {
    car.rod(rust, [-1.6, 0.65, s * 0.8], [-1.19, 1.36, s * 0.73], 0.078);
    car.rod(rust, [0.97, 0.55, s * 0.8], [0.735, 1.244, s * 0.72], 0.052);
    car.rod(patina, [-0.37, 0.59, s * 0.8], [-0.444, 1.321, s * 0.75], 0.047);
    for (const x of [-1.32, 1.31]) {
      car.add(new THREE.TorusGeometry(0.294, 0.103, 8, 24), dark, x, 0.136, s * 0.812);
      car.rod(0x544e41, [x, 0.136, s * 0.71], [x, 0.136, s * 0.9], 0.214, 0.202, 18);
    }
    for (let j = 0; j < 17; j++) car.oval(j % 3 ? 0x644331 : 0xb4784f, [random() * 0.24, 0.068 * random(), 0.012],
      [random() * 3.81 - 1.9, 0.17 + random() * 0.3, s * 0.84], 7);
  }
  return car.mesh('sunken-saloon');
}

// Dromedaries share one mesh per moving limb pair, with a slow, lateral pacing gait.
export function camel() {
  const coat = 0xb8824e;
  const body = new Parts();
  body.oval(coat, [0.959, 0.476, 0.34], [0, 1.479, 0], 16);
  body.oval(0xa87242, [0.522, 0.504, 0.287], [-0.069, 1.814, 0], 14);
  body.rod(coat, [0.574, 1.491, 0], [1.006, 1.537, 0], 0.289, 0.19);
  body.rod(coat, [0.968, 1.48, 0], [1.318, 2.254, 0], 0.194, 0.111);
  body.oval(coat, [0.217, 0.16, 0.132], [1.384, 2.287, 0]);
  body.oval(0x9b6946, [0.159, 0.106, 0.131], [1.565, 2.239, 0]);
  body.rod(coat, [-0.819, 1.694, 0], [-1.067, 0.989, 0], 0.042, 0.029);
  body.oval(0x543d2b, [0.042, 0.117, 0.051], [-1.069, 0.952, 0]);
  for (const s of [-1, 1]) {
    body.oval(dark, [0.023, 0.024, 0.014], [1.433, 2.333, s * 0.125]);
    body.rod(coat, [1.285, 2.35, s * 0.073], [1.19, 2.451, s * 0.105], 0.05, 0.017);
    body.box(cloth, [0.647, 0.486, 0.144], [-0.144, 1.562, s * 0.343]);
    body.box(0xd7b67a, [0.678, 0.047, 0.147], [-0.144, 1.415, s * 0.343]);
  }
  const group = new THREE.Group();
  group.add(body.mesh('dromedary'));
  for (const s of [-1, 1]) {
    const legs = new Parts();
    for (const end of [-1, 1]) {
      const x = end * 0.593;
      const knee: Point = [x - 0.119, -0.658, 0];
      legs.rod(coat, [x, 0, 0], knee, 0.145, 0.068);
      legs.rod(0xa57344, knee, [x, -1.346, 0], 0.071, 0.046);
      legs.oval(0x694934, [0.125, 0.06, 0.08], [x + 0.04, -1.348, 0]);
    }
    const pair = legs.mesh('legs');
    pair.position.set(0, 1.404, s * 0.172);
    group.add(pair);
  }
  return group;
}
