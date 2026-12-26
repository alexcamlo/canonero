import * as THREE from 'three';
import { Parts, type Point } from './geometry';
import { rally } from './rallyDrive';

const teal = 0x00848a, lime = 0xe7fb19, carbon = 0x22262b, black = 0x101216;
const alloy = 0x969da1, white = 0xf6f7ee;

function panel(parts: Parts, color: number, ...points: Point[]) {
  for (let i = 2; i < points.length; i++) parts.triangles([...points[0], ...points[i - 1], ...points[i]], color);
}

function finish(parts: Parts, name: string, metalness: number, roughness: number) {
  return parts.mesh(name, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness, roughness }));
}

function competitionWheel() {
  const rubber = new Parts(), rim = new Parts();
  // Revolve the shoulder and bead around the axle. Tread runs to 37 inches OD.
  const profile = [[0.213, -0.126], [0.29, -0.15], [0.385, -0.147], [0.433, -0.115],
    [0.449, -0.086], [0.449, 0.086], [0.433, 0.115], [0.385, 0.147], [0.29, 0.15], [0.213, 0.126]];
  rubber.add(new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 48).rotateX(Math.PI / 2), 0x202126);
  for (let i = 0; i < 44; i++) {
    const a = i * Math.PI / 22;
    for (const s of [-1, 1]) {
      rubber.add(new THREE.BoxGeometry(0.026, 0.047, 0.094).rotateX(s * 0.37)
        .translate(0.456, 0, s * 0.044).rotateZ(a + s * 0.019), 0x191b1d);
      rubber.add(new THREE.BoxGeometry(0.032, 0.044, 0.066).rotateY(s * 0.51)
        .translate(0.432, 0, s * 0.11).rotateZ(a), 0x1c1e22);
    }
  }
  rim.rod(0x48494c, [0, 0, -0.07], [0, 0, 0.015], 0.178, 0.178, 36);
  rim.rod(black, [0, 0, -0.1], [0, 0, 0.135], 0.073, 0.073, 16);
  rim.box(0xc82015, [0.05, 0.13, 0.05], [0.148, 0, 0.046]);
  for (const z of [-0.12, 0.124]) rim.add(new THREE.TorusGeometry(0.214, 0.013, 8, 48), carbon, 0, 0, z);
  rim.add(new THREE.CylinderGeometry(0.214, 0.214, 0.248, 48, 1, true).rotateX(Math.PI / 2), black);
  rim.add(new THREE.TorusGeometry(0.046, 0.005, 6, 24), alloy, 0, 0, 0.137);
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    rim.add(new THREE.BoxGeometry(0.158, 0.018, 0.033).rotateY(0.14).translate(0.134, 0, 0.111).rotateZ(a), 0x33363a);
    rim.add(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6).rotateX(1.57).translate(0.213, 0, 0.138).rotateZ(a), alloy);
    if (i % 2 === 0) rim.oval(alloy, [0.009, 0.009, 0.009], [0.065 * Math.cos(a), 0.065 * Math.sin(a), 0.137], 6);
  }
  const group = new THREE.Group();
  group.add(finish(rubber, '37-inch BFGoodrich', 0, 0.86), finish(rim, '17-inch Braid', 0.69, 0.34));
  return group;
}

// Stations run from nose to tail. Each row describes the crown, shoulder,
// outer edge and lower lip of a half-shell, measured from the ground in metres.
type Station = [x: number, crown: number, width: number, edge: number, lip: number];
function shell(parts: Parts, stations: Station[], stripe: number, accent = false) {
  for (const side of [-1, 1]) {
    let last: Point[] | undefined;
    for (const [x, h, w, edge, lip] of stations) {
      const row: Point[] = [[x, h, 0], [x, h, stripe * side], [x, h - 0.012, w * 0.47 * side],
        [x, h - 0.026, w * 0.81 * side], [x, edge, w * side], [x, lip, w * side], [x, lip, 0]];
      if (last) for (let i = 0; i < row.length - 1; i++) {
        const color = i === 0 && stripe > 0.01 ? white : accent && x > 1.35 && i >= 2 && i <= 4 ? lime : i === 5 ? carbon : teal;
        panel(parts, color, last[i], last[i + 1], row[i + 1], row[i]);
      }
      if (!last || x === stations.at(-1)![0]) panel(parts, accent && x < 0 ? lime : teal, ...row);
      last = row;
    }
  }
}

export function createDreadnought() {
  const body = new THREE.Group();
  body.name = 'AMR Dreadnought';
  body.position.y = -(rally.wheelRadius + rally.suspensionRest - rally.wheelY - 9.81 / (4 * rally.suspensionStiffness));
  const paint = new Parts(), trim = new Parts(), glass = new Parts(), cage = new Parts();
  const lamps = new Parts(), tail = new Parts(), mirrors = new Parts();
  shell(paint, [[2.132, 1.267, 1.105, 1.228, 1.197], [1.92, 1.312, 1.144, 1.258, 1.22],
    [1.48, 1.352, 1.145, 1.293, 1.218], [1.12, 1.384, 1.09, 1.301, 1.203],
    [0.74, 1.39, 0.906, 1.302, 1.19]], 0.169, true);
  shell(paint, [[0.49, 1.748, 0.688, 1.702, 1.685], [0.28, 1.796, 0.742, 1.753, 1.69],
    [-0.17, 1.81, 0.767, 1.76, 1.694], [-0.62, 1.788, 0.762, 1.744, 1.677],
    [-0.93, 1.711, 0.793, 1.666, 1.624]], 0.164);
  shell(paint, [[-0.64, 1.69, 0.794, 1.605, 1.28], [-1.03, 1.677, 1.027, 1.486, 1.24],
    [-1.38, 1.562, 1.11, 1.435, 1.195], [-1.84, 1.498, 1.094, 1.435, 1.208],
    [-2.073, 1.635, 1.042, 1.559, 1.276]], 0.001, true);
  // Rear kick-up, diffuser and high brake light.
  trim.box(carbon, [0.14, 0.083, 2.15], [-1.997, 1.24, 0]);
  trim.box(black, [0.02, 0.081, 1.97], [-2.076, 1.32, 0]);
  for (let i = -2; i <= 2; i++) tail.box(0xf21e14, [0.016, 0.024, 0.135], [-2.089, 1.366, i * 0.165]);
  for (let i = 0; i < 4; i++) trim.box(carbon, [0.108, 0.047, 1.19], [-0.983 - i * 0.21, 1.684 - i * 0.052, 0], 0.22);
  trim.box(black, [1.84, 0.24, 1.54], [0, 0.601, 0]);
  trim.box(carbon, [0.16, 0.75, 1.49], [-0.602, 1.083, 0]);
  trim.box(black, [0.92, 0.59, 1.12], [1.337, 0.903, 0]);
  trim.box(carbon, [0.44, 0.47, 1.52], [0.691, 1.013, 0]);
  trim.box(black, [0.12, 0.223, 1.735], [1.997, 1.016, 0]);
  paint.box(teal, [0.082, 0.181, 1.691], [2.043, 0.993, 0]);
  trim.box(alloy, [0.67, 0.038, 1.047], [1.755, 0.63, 0], 0.47);
  trim.box(black, [0.14, 0.28, 1.092], [1.92, 0.836, 0]);
  panel(glass, 0x384957, [1.014, 1.368, -0.808], [1.014, 1.368, 0.808], [0.472, 1.704, 0.686], [0.472, 1.704, -0.686]);
  // Crossmembers support the inboard wishbone pivots and both differentials.
  for (const x of [-1.5, 1.5]) {
    cage.box(carbon, [0.633, 0.184, 0.596], [x, 0.506, 0]);
    cage.oval(0x45454a, [0.22, 0.15, 0.191], [x, 0.511, 0]);
    cage.box(alloy, [0.606, 0.023, 0.532], [x, 0.378, 0]);
    for (const s of [-1, 1]) {
      cage.rod(black, [x, 0.55, s * 0.248], [x, 1.189, s * 0.49], 0.045);
      cage.rod(carbon, [x, 0.498, s * 0.245], [x * 0.47, 0.563, s * 0.431], 0.052);
    }
  }
  trim.rod(black, [0.475, 1.699, -0.695], [0.475, 1.699, 0.695], 0.028);
  trim.rod(black, [1.01, 1.376, -0.816], [1.01, 1.376, 0.816], 0.017);
  const tyre = competitionWheel();
  for (const s of [-1, 1]) {
    const side = (x: number, y: number, z: number): Point => [x, y, z * s];
    // Tapered sills and carbon doors, cut away ahead of the side spares.
    panel(trim, carbon, side(0.962, 0.476, 0.755), side(0.924, 1.229, 0.892),
      side(-0.449, 1.274, 0.882), side(-0.467, 0.473, 0.769));
    trim.box(black, [1.383, 0.097, 0.026], side(0.232, 0.679, 0.818));
    paint.box(lime, [1.375, 0.018, 0.024], side(0.232, 0.74, 0.831));
    trim.rod(black, side(0.646, 0.508, 0.776), side(0.646, 1.295, 0.915), 0.008);
    trim.box(0x515359, [0.165, 0.026, 0.022], side(-0.026, 1.115, 0.88));
    panel(paint, teal, side(1.01, 1.19, 0.901), side(1.013, 1.38, 0.814), side(0.55, 1.297, 0.871),
      side(-0.25, 1.299, 0.881), side(-0.45, 1.399, 0.857), side(-0.45, 1.239, 0.892));
    panel(glass, 0x263645, side(1.011, 1.375, 0.815), side(0.47, 1.7, 0.697), side(-0.624, 1.699, 0.753),
      side(-0.428, 1.352, 0.881), side(-0.24, 1.285, 0.881), side(0.592, 1.282, 0.877));
    trim.rod(black, side(1.02, 1.361, 0.807), side(0.47, 1.71, 0.694), 0.039);
    trim.rod(carbon, side(-0.433, 1.26, 0.875), side(-0.625, 1.714, 0.743), 0.066);
    trim.rod(black, side(0.654, 1.286, 0.87), side(0.518, 1.668, 0.716), 0.024);
    trim.rod(black, side(0.62, 1.298, 0.86), side(0.62, 1.42, 0.965), 0.019);
    trim.oval(carbon, [0.063, 0.099, 0.062], side(0.62, 1.47, 0.963));
    mirrors.box(0xcfe3ea, [0.008, 0.143, 0.092], side(0.578, 1.47, 0.963));
    const spare = tyre.clone();
    spare.position.set(...side(-0.764, 0.941, 0.742));
    spare.rotation.y = s * 0.56 + (s < 0 ? Math.PI : 0);
    body.add(spare);
    panel(trim, carbon, side(-0.836, 1.33, 1.032), side(-1.419, 1.253, 1.102),
      side(-0.952, 0.847, 1.046), side(-0.832, 0.827, 1.026));
    cage.rod(lime, side(-1.414, 1.245, 1.104), side(-0.918, 0.836, 1.05), 0.015);
    cage.rod(alloy, side(-0.46, 0.981, 0.892), side(-0.88, 0.911, 1.039), 0.008);
    for (let i = 0; i < 7; i++) {
      const x = 1.11 + 0.051 * i;
      for (let j = 0; j < 8; j++) {
        const z = 0.526 + j * 0.059;
        const h = (u: number, v: number) => 1.396 - (u - 1.1) * 0.079 - v * 0.044;
        panel(paint, lime, side(x, h(x, z), z), side(x + 0.049, h(x + 0.049, z), z),
          side(x + 0.049, h(x + 0.049, z + 0.049), z + 0.049));
      }
    }
    const mount = new THREE.Group();
    mount.name = 'driving_light_' + (s < 0 ? 'left' : 'right');
    mount.position.set(...side(2.106, 1.073, 0.36));
    body.add(mount);
    trim.box(black, [0.133, 0.192, 0.19], side(2.064, 1.069, 0.36));
    for (const y of [1.042, 1.097]) for (const z of [0.333, 0.387]) lamps.box(white, [0.01, 0.042, 0.042], side(2.132, y, z));
    lamps.box(0x94eaff, [0.035, 0.026, 0.124], side(2.059, 1.138, 0.752));
    trim.rod(black, side(2.075, 0.994, 0.648), side(2.099, 0.994, 0.648), 0.072);
    cage.add(new THREE.TorusGeometry(0.042, 0.011, 6, 14).rotateY(Math.PI / 2), 0xdf2010, ...side(1.984, 0.708, 0.321));
    for (let i = 0; i < 11; i++) tail.box(0xff2918, [0.018, 0.03, 0.036], side(-2.089, 1.319, 0.498 + i * 0.044));
    cage.rod(lime, side(-1.847, 0.574, 0.32), side(-1.774, 1.252, 0.555), 0.032);
    cage.rod(lime, side(-1.847, 0.574, 0.32), side(-1.782, 1.154, -0.321), 0.021);
    cage.rod(carbon, side(-1.394, 0.746, 0.196), side(-1.941, 0.831, 0.196), 0.081);
    cage.rod(alloy, side(-1.904, 0.826, 0.196), side(-1.95, 0.835, 0.196), 0.074);
    cage.rod(black, side(-1.943, 0.835, 0.196), side(-1.956, 0.835, 0.196), 0.063);
    // Bucket seats, harnesses and cage.
    trim.box(black, [0.166, 0.672, 0.456], side(-0.393, 1.066, 0.375), 0.152);
    trim.oval(carbon, [0.116, 0.165, 0.158], side(-0.457, 1.485, 0.375));
    for (const dz of [-0.098, 0.098]) trim.box(0x52555a, [0.03, 0.495, 0.064], side(-0.292, 1.148, 0.375 + dz), 0.16);
    cage.rod(black, side(-0.548, 0.787, 0.638), side(-0.518, 1.715, 0.649), 0.032);
    cage.rod(black, side(-0.518, 1.715, 0.649), side(0.467, 1.702, 0.641), 0.027);
  }
  cage.rod(lime, [-1.848, 0.571, -0.359], [-1.848, 0.571, 0.359], 0.034);
  cage.rod(lime, [-1.774, 1.156, -0.53], [-1.774, 1.156, 0.53], 0.024);
  cage.rod(black, [-0.542, 1.758, 0], [-0.586, 2.038, 0], 0.009, 0.003);
  const lens = finish(glass, 'glass', 0.23, 0.12);
  Object.assign(lens.material, { transparent: true, opacity: 0.52, depthWrite: false });
  lens.castShadow = false;
  body.add(finish(paint, 'AMR racing green', 0.35, 0.29), finish(trim, 'carbon', 0.11, 0.56),
    finish(cage, 'spaceframe', 0.49, 0.39), lens, finish(lamps, 'headlamp', 0.16, 0.18),
    finish(tail, 'tail-lamp', 0.15, 0.24), finish(mirrors, 'mirror-glass', 0.86, 0.09));
  const wheels = Array.from({ length: 4 }, (_, i) => {
    const wheel = new THREE.Group();
    const copy = tyre.clone();
    if (!(i % 2)) copy.rotation.y = Math.PI;
    wheel.add(copy);
    wheel.position.set(i < 2 ? rally.wheelX : -rally.wheelX, rally.wheelY, i % 2 ? rally.wheelZ : -rally.wheelZ);
    return wheel;
  });
  return { body, wheels };
}

type Truck = ReturnType<typeof import('./truck').createTruck>;

function suspension(truck: Truck) {
  const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
  const links = truck.wheels.map(({ position }) => {
    const s = Math.sign(position.z);
    const arms = new Parts(), shocks = new Parts();
    for (const d of [-1, 1]) {
      for (const h of [-0.081, 0.081]) {
        arms.rod(carbon, [d * 0.265, h, 0], [0, h, s * 0.56], h > 0 ? 0.022 : 0.036);
      }
      shocks.rod(alloy, [d * 0.061, 0, 0], [d * 0.061, 1, 0], 0.018);
      shocks.rod(0x513b33, [d * 0.061, 0.31, 0], [d * 0.061, 1, 0], 0.038);
      for (let i = 0; i < 10; i++) shocks.add(new THREE.TorusGeometry(0.048, 0.008, 5, 12).rotateX(1.571),
        alloy, d * 0.061, 0.18 + i * 0.074, 0);
    }
    arms.rod(alloy, [0, 0, 0], [0, 0, s * 0.69], 0.027);
    const arm = finish(arms, 'wishbones', 0.52, 0.52), shock = finish(shocks, 'twin dampers', 0.54, 0.36);
    arm.position.set(position.x, -0.432, s * 0.288);
    truck.mesh.add(arm, shock);
    return () => {
      const dy = position.y - arm.position.y;
      arm.rotation.x = -s * Math.atan2(dy, 0.56);
      arm.scale.z = Math.hypot(dy, 0.56) / 0.56;
      shock.position.set(position.x, position.y, s * 0.79);
      axis.set(0, 0.236 - position.y, -s * 0.315);
      shock.scale.y = axis.length();
      shock.quaternion.setFromUnitVectors(up, axis.normalize());
    };
  });
  return () => links.forEach(update => update());
}

function markings(body: THREE.Group) {
  function decal(text: string, w: number, h: number, at: Point, angle: number, color = '#fff') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const c = canvas.getContext('2d')!;
    c.font = 'italic bold 78px sans-serif';
    c.fillStyle = color;
    c.scale(504 / c.measureText(text).width, 1);
    c.fillText(text, 0, 78);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, alphaTest: 0.36 }));
    label.position.set(...at);
    label.rotation.y = angle;
    body.add(label);
  }
  decal('A S T O N  M A R T I N', 0.87, 0.053, [-2.091, 1.314, 0], -Math.PI / 2);
  decal('A M R', 0.273, 0.071, [2.089, 1.043, 0], Math.PI / 2, '#ecff16');
  decal('prodrive', 0.41, 0.069, [2.089, 0.964, 0], Math.PI / 2);
  for (const s of [-1, 1]) {
    const side = s > 0 ? 0 : Math.PI;
    decal('prodrive', 0.476, 0.068, [-0.041, 0.679, s * 0.834], side);
    decal('AMR', 0.422, 0.118, [-1.652, 1.352, s * 1.11], side, '#edff15');
    decal('prodrive', 0.254, 0.049, [-2.071, 1.237, s * 0.842], -Math.PI / 2);
  }
}

export function detailDreadnought(truck: Truck) {
  const body = truck.visualBody;
  const glass = body.getObjectByName('glass') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const tail = body.getObjectByName('tail-lamp') as typeof glass;
  const updateLinks = suspension(truck);
  markings(body);
  // Raised sidewall lettering follows each wheel, including both spares.
  const sidewall = document.createElement('canvas');
  sidewall.width = sidewall.height = 512;
  const ink = sidewall.getContext('2d')!;
  ink.translate(256, 256);
  ink.font = 'italic bold 31px sans-serif';
  ink.textAlign = 'center';
  ink.strokeStyle = '#eee';
  ink.lineWidth = 2;
  ink.rotate(-0.67);
  for (const letter of 'BFGoodrich') {
    ink.fillStyle = 'BF'.includes(letter) ? '#d63120' : '#25529d';
    ink.strokeText(letter, 0, -166);
    ink.fillText(letter, 0, -166);
    ink.rotate(0.135);
  }
  const lettering = new THREE.CanvasTexture(sidewall);
  lettering.colorSpace = THREE.SRGBColorSpace;
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94),
    new THREE.MeshStandardMaterial({ map: lettering, alphaTest: 0.35 }));
  badge.position.z = 0.152;
  const rims: THREE.Object3D[] = [];
  truck.mesh.traverse(o => { if (o.name === '17-inch Braid') rims.push(o); });
  rims.forEach(rim => rim.add(badge.clone()));
  const dashboard = new Parts(), wheel = new Parts();
  dashboard.box(carbon, [0.287, 0.246, 1.449], [0.583, 1.209, 0]);
  dashboard.box(black, [0.875, 0.383, 0.313], [0.096, 0.964, 0]);
  dashboard.box(black, [0.11, 0.177, 0.358], [0.441, 1.287, -0.36]);
  dashboard.rod(alloy, [0.206, 1.055, 0], [0.151, 1.287, 0], 0.015);
  dashboard.oval(black, [0.033, 0.051, 0.033], [0.15, 1.284, 0]);
  for (let i = 0; i < 12; i++) dashboard.box([lime, 0xfb3721, 0x4ab4c3][i % 3],
    [0.024, 0.023, 0.023], [0.427, 1.172 + 0.04 * (i % 3), -0.075 + Math.floor(i / 3) * 0.05]);
  wheel.add(new THREE.TorusGeometry(0.158, 0.018, 10, 48).rotateY(Math.PI / 2), black);
  wheel.box(carbon, [0.046, 0.068, 0.304], [0, 0, 0]);
  wheel.box(carbon, [0.049, 0.148, 0.059], [0, -0.073, 0]);
  wheel.box(lime, [0.038, 0.039, 0.018], [0, 0.158, 0]);
  const steering = wheel.mesh('steering-wheel');
  steering.rotation.order = 'ZXY';
  steering.position.set(0.254, 1.179, -0.36);
  steering.rotation.z = -0.26;
  body.add(steering, dashboard.mesh('cockpit'));
  const screen = document.createElement('canvas');
  screen.width = 512;
  screen.height = 208;
  const ctx = screen.getContext('2d')!;
  const map = new THREE.CanvasTexture(screen);
  map.colorSpace = THREE.SRGBColorSpace;
  const display = new THREE.Mesh(new THREE.PlaneGeometry(0.316, 0.134), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  display.rotation.y = -Math.PI / 2;
  display.position.set(0.382, 1.287, -0.36);
  body.add(display);
  let previous = '';
  return (light: number, inside: boolean, gear: number, rpm: number) => {
    updateLinks();
    steering.rotation.x = -truck.motion.steer * 4.3;
    glass.material.opacity = inside ? 0.055 : 0.52;
    tail.material.emissive.setRGB(truck.motion.braking ? 3 : 0.42 * light, 0, 0);
    const speed = Math.round(Math.abs(truck.motion.speed) * 3.6);
    const rev = Math.round(rpm * 60) * 100;
    const selected = truck.motion.reversing ? 'R' : String(gear);
    const key = [selected, speed, rev].join('/');
    if (previous === key || (!inside && previous)) return;
    previous = key;
    ctx.fillStyle = '#06141a';
    ctx.fillRect(0, 0, 512, 208);
    ctx.fillStyle = '#38ded0';
    ctx.fillRect(14, 14, 484 * rpm, 17);
    ctx.font = 'bold 160px monospace';
    ctx.fillText(selected, 18, 184);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 56px monospace';
    ctx.fillText(speed + ' km/h', 168, 109);
    ctx.fillText(rev + ' rpm', 168, 174);
    map.needsUpdate = true;
  };
}
