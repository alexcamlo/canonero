import { detailDreadnought } from './dreadnought';
import * as THREE from 'three';
import { createCabin } from './cabin';
import { fitEquipment } from './equipment';
import { Parts } from './geometry';
import type { createTruck } from './truck';
import { detailTyres } from './tyres';
import { undercarriage } from './undercarriage';
import { configureTruckShadows } from './truckShadows';

function finish(material: THREE.MeshStandardMaterial, dust: { value: number }, rearWindow = false) {
  material.customProgramCacheKey = () => rearWindow ? 'rear-dust' : 'champagne';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dust = dust;
    shader.vertexShader = 'varying vec3 vPanel;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vPanel = position;
    `);
    shader.fragmentShader = `
      varying vec3 vPanel;
      uniform float dust;
      float fleck(vec3 v) {
        v = fract(v * 0.1031);
        v += dot(v, v.zxy + 31.32);
        return fract((v.x + v.y) * v.z);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = vPanel;
      float grain = fleck(floor(p * 390.0));
      float splatter = fleck(floor(p * 54.0)) * 0.19 + grain * 0.15;
      float dustMask;
      ${rearWindow ? `
        float swept = 1.0 - smoothstep(0.398, 0.44, length(vec2(p.z + 0.05, p.y - 1.42)));
        float streaks = pow(abs(sin(p.z * 106.0 + 1.42 * sin(p.z * 28.0))), 8.0);
        dustMask = smoothstep(2.0, 2.2, -p.x) * (0.11 + 0.4 * splatter + 0.067 * streaks +
          0.25 * smoothstep(0.34, 0.61, abs(p.z)) + 0.12 * smoothstep(1.71, 1.9, p.y)) * (1.0 - 0.74 * swept);
        diffuseColor.a = min(0.93, diffuseColor.a + dustMask * dust * 0.3);
      ` : `
        float arch = length(vec2(abs(p.x) - 1.4, p.y - 0.48));
        float flank = smoothstep(0.76, 0.91, abs(p.z));
        float lip = (1.0 - smoothstep(0.5, 0.62, arch)) * flank;
        float dustLine = 0.84 + 0.28 * lip + 0.1 * sin(7.0 * p.x) + splatter;
        dustMask = (1.0 - smoothstep(0.42, dustLine, p.y)) * (0.61 + splatter);
        diffuseColor.rgb *= 1.0 - lip * 0.22;
        // Put the small metallic variation behind a pixel footprint cutoff.
        diffuseColor.rgb *= 1.0 + (grain - 0.5) * 0.14 * (1.0 - smoothstep(0.001, 0.005, length(fwidth(p))));
        float belt = 1.0 - smoothstep(0.002, 0.012, abs(p.y - 1.346));
        diffuseColor.rgb *= 1.0 - belt * 0.53 * smoothstep(0.785, 0.844, abs(p.z)) * (1.0 - lip);
      `}
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.57, 0.33, 0.145), dustMask * dust);
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.91, dustMask * dust);
    `);
  };
}

// A small additive halo at each bulb. Directional falloff keeps the effect off
// the bonnet and out of the cabin. The terrain and body still occlude it.
function halos(body: THREE.Group) {
  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  for (const sign of [-1, 1]) {
    positions.push(2.203, 1.114, sign * 0.649, 2.368, 1.02, sign * 0.48,
      -2.422, 1.095, sign * 0.775, -2.418, 1.3, sign * 0.762);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const lights = { value: new THREE.Vector4() };
  const material = new THREE.ShaderMaterial({
    uniforms: { lights }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform vec4 lights;
      varying vec4 glow;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        bool front = position.x > 0.0;
        bool tail = !front && position.y < 1.2;
        vec3 axis = normalize(mat3(modelViewMatrix) * vec3(front ? 1. : -1., 0., 0.));
        float facing = smoothstep(0.21, 0.94, dot(axis, -normalize(mv.xyz)));
        float intensity = front ? lights.x : tail ? lights.y : lights.z;
        gl_PointSize = clamp(lights.w * (front ? 0.61 : 0.35) * projectionMatrix[1][1] / max(0.1, -mv.z), 1.0, 165.0);
        glow = vec4(tail ? vec3(1.,.04,.01) : vec3(1.,.92,.76), facing * intensity);
      }`,
    fragmentShader: `
      varying vec4 glow;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(glow.rgb, glow.a * max(0.0, exp(-5.3*d) - 0.005));
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = 2;
  body.add(points);
  return lights.value;
}

function lamps(body: THREE.Group) {
  const buckets = new Parts();
  const bulbs = new Parts();
  const reverse = new Parts();
  for (const sign of [-1, 1]) {
    for (const [x, z, radius] of [[2.124, 0.624, 0.086], [2.068, 0.761, 0.069], [2.225, 0.648, 0.051]]) {
      const y = radius < 0.06 ? 0.716 : 1.107;
      buckets.rod(0x85888b, [x - 0.089, y, z * sign], [x, y, z * sign], radius * 0.59, radius, 24);
      buckets.add(new THREE.TorusGeometry(radius, 0.006, 6, 24).rotateY(1.57), 0xd7d5ce, x, y, z * sign);
      bulbs.oval(0xffefd0, [0.026, radius * 0.36, radius * 0.36], [x + 0.006, y, z * sign]);
    }
    reverse.oval(0xd0cec2, [0.028, 0.053, 0.036], [-2.349, 1.291, 0.752 * sign]);
    buckets.rod(0x989890, [-2.296, 1.291, 0.754 * sign], [-2.338, 1.291, 0.754 * sign], 0.034, 0.052, 20);
  }
  const lamp = bulbs.mesh('halogen-bulbs');
  const backup = reverse.mesh('reversing-bulbs');
  body.add(lamp, backup, buckets.mesh('reflectors', new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.81, roughness: 0.24 })));
  return { lamp, backup };
}

export function detailTruck(truck: ReturnType<typeof createTruck>, scene: THREE.Scene) {
  if (truck.racing) {
    const update = detailDreadnought(truck);
    const boards = fitEquipment(truck, scene);
    return (light: number, inside: boolean, gear: number, rpm: number) => {
      boards();
      update(light, inside, gear, rpm);
    };
  }
  const dust = { value: truck.motion.dirt };
  const body = truck.visualBody;
  const paint = new THREE.MeshPhysicalMaterial({
    name: 'body-paint', color: 0xb8aa8d, metalness: 0.36, roughness: 0.46, clearcoat: 0.25, clearcoatRoughness: 0.31,
  });
  finish(paint, dust);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  body.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    const m = node.material;
    materials.set(m.name, m);
    node.receiveShadow = true;
    if (m.name === 'body-paint') node.material = paint;
    if (m.name === 'glass' || m.name === 'tinted-glass') {
      const rear = m.name === 'tinted-glass';
      m.transparent = true;
      m.opacity = rear ? 0.65 : 0.28;
      m.roughness = 0.14;
      m.metalness = 0.12;
      m.depthWrite = false;
      node.castShadow = false;
      if (rear) finish(m, dust, true);
    }
    if (m.name === 'headlamp' || m.name === 'rear-clear-lens') {
      m.transparent = true;
      m.opacity = 0.43;
      m.roughness = 0.19;
      m.depthWrite = false;
      node.castShadow = false;
    }
    if (m.name === 'tail-lamp' || m.name === 'amber') m.roughness = 0.25;
  });
  const { lamp, backup } = lamps(body);
  const updateCabin = createCabin(truck);
  const updateKit = fitEquipment(truck, scene);
  const updateTyres = detailTyres(truck, dust);
  const updateAxles = undercarriage(truck);
  configureTruckShadows(truck.mesh);
  const glow = halos(body);
  const tail = materials.get('tail-lamp')!;
  const clear = materials.get('rear-clear-lens')!;
  const glass = materials.get('glass')!;
  const reverseLight = new THREE.SpotLight(0xfff4db, 0, 9, 0.87, 0.72, 1.5);
  reverseLight.position.set(-2.87, 0.38, 0);
  reverseLight.target.position.set(-6, -1.05, 0);
  truck.sprung.add(reverseLight, reverseLight.target);

  return (light: number, inside: boolean, gear: number, rpm: number, pixels: number) => {
    const { braking, reversing, dirt } = truck.motion;
    dust.value = dirt;
    glass.opacity = inside ? 0.066 : 0.34;
    glow.set(light * 1.52, braking ? 1.2 : 0.38 * light, reversing ? 1.3 : 0, pixels);
    materials.get('headlamp')!.opacity = 0.43 + 0.34 * light;
    tail.emissive.setRGB((braking ? 3.2 : 0.26 * light), braking ? 0.032 : 0, 0.004 * light);
    clear.emissive.setScalar(reversing ? 1.3 : 0);
    reverseLight.intensity = reversing ? 13 : 0;
    backup.material.emissive.setScalar(reversing ? 5 : 0);
    lamp.material.emissive.setRGB(6 * light, 5.3 * light, 4 * light);
    updateCabin(inside, light, gear, rpm);
    updateKit();
    updateTyres();
    updateAxles();
  };
}
