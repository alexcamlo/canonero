import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { groundAt } from './chunks';
import { acacia, camel, camp, palm, reeds, wreck } from './landmarkModels';
import { SPRING_RADIUS, type Landscape, type Position } from './landscape';
import { rockMaterial, type GroundMaps, type RockKit } from './rocks';
import { createSurvey, distance, type Site } from './sites';
import { prng } from './terrain';
import type { Wind } from './weather';

// A pale, distant silhouette behind the fogged edge of the streamed heightfield.
function mountains(seed: string, scene: THREE.Scene) {
  const noise = createNoise2D(prng(seed + '/horizon'));
  const material = new THREE.MeshBasicMaterial({ fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying float elevation;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      elevation = position.y;
    `);
    shader.fragmentShader = 'varying float elevation;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      diffuseColor.a *= smoothstep(-16.0, 62.0, elevation);
    `);
  };
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= 800; i++) {
    const a = i * Math.PI / 400;
    const c = Math.cos(a), s = Math.sin(a);
    const n = (f: number) => noise(c * f, s * f);
    const h = Math.max(0, 0.4 + n(3)) * (62 + 20 * n(13) + 10 * n(32) + 4 * n(89));
    positions.push(c * 815, -44, s * 815, c * 815, h, s * 815);
    if (i > 0) indices.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  const ring = new THREE.Mesh(geo, material);
  ring.renderOrder = -10;
  ring.frustumCulled = false;
  scene.add(ring);
  return (center: THREE.Vector3, storm: number) => {
    ring.position.copy(center);
    material.color.copy((scene.fog as THREE.FogExp2).color).multiplyScalar(0.39);
    material.opacity = 0.38 * (1 - storm);
  };
}

function addSite(world: RAPIER.World, scene: THREE.Scene, land: Landscape, seed: string, site: Site) {
  const group = new THREE.Group();
  const random = prng(seed + '/' + site.id);
  const { x, y, z, kind } = site;
  group.position.set(x, y, z);
  const colliders: RAPIER.Collider[] = [];
  function solid(dx: number, dz: number, radius: number, height: number) {
    colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(height * 0.5, radius)
      .setTranslation(x + dx, land.height(x + dx, z + dz) + height * 0.5, z + dz)));
  }
  let tick: (wind: Wind, light: number, center: Position) => void = () => {};
  if (kind === 'acacia') {
    group.add(acacia(random));
    solid(0, 0, 0.28, 2.2);
  } else if (kind === 'wreck') {
    const model = wreck(random);
    model.rotation.z = Math.atan2(land.height(x + 2, z) - land.height(x - 2, z), 4);
    group.add(model);
    for (let i = -1; i < 2; i++) solid(i * 1.33, 0, 0.84, i ? 0.61 : 1.3);
  } else if (kind === 'oasis') {
    const pool = new THREE.Mesh(new THREE.CircleGeometry(SPRING_RADIUS, 56).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x246362, roughness: 0.18, metalness: 0.16, transparent: true, opacity: 0.84 }));
    const wave = { value: 0 };
    const wake = Array.from({ length: 12 }, () => new THREE.Vector3(0, 0, -10));
    let last = 0;
    pool.material.onBeforeCompile = (shader) => {
      shader.uniforms.wave = wave;
      shader.uniforms.wake = { value: wake };
      shader.vertexShader = 'varying vec2 spring;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        spring = position.xz;
      `);
      shader.fragmentShader = `
        uniform float wave;
        uniform vec3 wake[12];
        varying vec2 spring;
        float waterHash(vec2 p) {
          p = fract(p * vec2(.1031, .11369));
          p += dot(p, p.yx + 19.19);
          return fract(p.x * p.y);
        }
        float turbulence(vec2 p) {
          vec2 uv = fract(p);
          uv = uv * uv * (3. - 2. * uv);
          vec2 i = floor(p);
          return 2. * mix(mix(waterHash(i), waterHash(i + vec2(1., 0.)), uv.x),
            mix(waterHash(i + vec2(0., 1.)), waterHash(i + 1.), uv.x), uv.y) - 1.;
        }
      ` + shader.fragmentShader
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          diffuseColor.a *= 1.0 - 0.57 * smoothstep(4.0, 8.5, length(spring));
          vec2 surface = spring * vec2(1.5, 1.);
          vec2 swell = vec2(turbulence(surface * vec2(3.1, 1.6) - wave * 0.48),
            turbulence(surface * vec2(1.7, 4.1) + wave * 0.61));
          float chop = turbulence(surface * 9. - wave * 1.25 + 0.7 * swell);
          float flecks = turbulence(surface * 31. + 2.4 * chop + wave * 2.1);
          vec2 ripple = 0.038 * swell + 0.018 * vec2(chop, flecks);
          float foam = 0.;
          for (int i = 0; i < 12; i++) {
            float age = wave - wake[i].z;
            if (age >= 1.8) continue;
            vec2 delta = surface + 0.14 * swell - wake[i].xy;
            float d = length(delta);
            float phase = d - 0.92 - age * 1.64 + 0.06 * chop;
            float energy = exp(-phase * phase * 5.5) * (1. - age / 1.8);
            foam += energy * max(0., 0.11 + 0.115 * chop + 0.13 * flecks);
            ripple += delta / max(0.01, d) * sin(phase * 11.) * energy * 0.14;
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.61, 0.86, 0.92), min(0.82, foam));
        `).replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          normal = normalize(normal + mat3(viewMatrix) * vec3(ripple.x, 0.0, ripple.y));
        `);
    };
    pool.position.y = -y;
    pool.scale.x = 1.5;
    pool.receiveShadow = true;
    group.add(pool, reeds(random, (dx, dz) => land.height(x + dx, z + dz) - y));
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + random() * 0.65;
      const r = 9.4 + random() * 7.5;
      const dx = Math.cos(a) * r * 1.5, dz = Math.sin(a) * r;
      const tree = palm(random);
      tree.rotation.y = a;
      tree.position.set(dx, land.height(x + dx, z + dz) - y, dz);
      group.add(tree);
      solid(dx, dz, 0.21, 4);
    }
    tick = ({ time }, _light, center) => {
      wave.value = time;
      const dx = center.x - x, dz = center.z - z;
      if (Math.hypot(dx / 1.5, dz) >= SPRING_RADIUS || land.height(center.x, center.z) >= 0) return;
      const prev = wake[last];
      if (time - prev.z < 0.115 || Math.hypot(dx - prev.x, dz - prev.y) < 0.48) return;
      last = (last + 1) % wake.length;
      wake[last].set(dx, dz, time);
    };
  } else if (kind === 'camp') {
    group.add(camp(random));
    for (const sign of [-1, 1]) solid(sign * 2.6, 0, 0.09, 2.38);
    const fire = new THREE.Mesh(new THREE.SphereGeometry(0.34, 9, 6), new THREE.MeshBasicMaterial({ color: 0xff7623 }));
    fire.position.set(4.28, 0.23, 0);
    group.add(fire);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(3, 32).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { glow: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 v; void main(){v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);}',
        fragmentShader: 'varying vec2 v; uniform float glow; void main(){gl_FragColor = vec4(1.,.34,.04,glow*pow(max(0.,1.0-2.0*length(v-.5)),2.0));}',
      }));
    halo.position.set(4.28, 0.08, 0);
    group.add(halo);
    tick = ({ time, storm }, light) => {
      const flicker = 0.93 + 0.19 * Math.sin(17 * time) + 0.14 * Math.sin(9 * time);
      fire.scale.set(1, flicker, 1);
      fire.material.color.setRGB(3.2 * flicker, 0.57 * flicker, 0.03);
      halo.material.uniforms.glow.value = light * flicker * (1 - storm);
      fire.visible = light > 0.22;
    };
  } else if (kind === 'caravan') {
    const first = camel();
    const herd = [first, first.clone(), first.clone(), first.clone()];
    herd.forEach((m, i) => { group.add(m); m.scale.setScalar(i === 2 ? 0.74 : 0.97); });
    tick = ({ time }) => {
      for (let i = 0; i < herd.length; i++) {
        const animal = herd[i];
        const a = time * 0.047 - i * 0.254;
        const dx = 19 * Math.cos(a), dz = 9 * Math.sin(a);
        animal.position.set(dx, land.height(x + dx, z + dz) - y, dz);
        animal.rotation.y = Math.atan2(-9 * Math.cos(a), -19 * Math.sin(a));
        const gait = Math.sin(a * 78 + i);
        animal.children[0].position.y = 0.026 * Math.abs(gait);
        for (let k = 1; k < 3; k++) {
          const leg = animal.children[k];
          leg.rotation.z = (k === 1 ? 1 : -1) * gait * 0.12;
          leg.position.y = 1.404 + Math.max(0, (k === 1 ? 1 : -1) * Math.cos(a * 78 + i)) * 0.09;
        }
      }
    };
  }
  scene.add(group);
  return {
    tick,
    remove() {
      scene.remove(group);
      const disposed = new Set<THREE.BufferGeometry>();
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || disposed.has(node.geometry)) return;
        if (node instanceof THREE.InstancedMesh) node.dispose();
        disposed.add(node.geometry);
        node.geometry.dispose();
        node.material.dispose();
      });
      for (const c of colliders) world.removeCollider(c, false);
    },
  };
}

function rockField(seed: string, world: RAPIER.World, scene: THREE.Scene, land: Landscape, { shapes, contacts }: RockKit, maps: GroundMaps) {
  const material = rockMaterial(maps, shapes[0].near.hasAttribute('color'));
  const perCell = 52, fragments = 32, obstacleRadius = 0.48;
  // 81 cells in the streaming disc. Cycle through shapes within each cell
  // so even the densest possible field fits, without drawing new random numbers.
  function batch(geometry: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(geometry, material, 81 * Math.ceil((perCell + fragments) / shapes.length));
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }
  const near = shapes.map((shape) => batch(shape.near));
  const far = shapes.map((shape) => batch(shape.far));
  const batches = [...near, ...far];
  type Stone = { matrix: THREE.Matrix4; color: THREE.Color; radius: number; base?: Position & { normal: THREE.Vector3 } };
  const cells = new Map<string, { stones: Stone[]; colliders: RAPIER.Collider[] }>();
  const dummy = new THREE.Object3D();
  const normal = new THREE.Vector3();
  const sandstone = new THREE.Color(0xc16e46);

  function alignToBank(tilt: number) {
    dummy.rotation.set(0, Math.atan2(normal.x, normal.z), 0);
    dummy.rotateX(Math.acos(normal.y) * tilt);
  }

  // Small broken pieces soften the join with the ground. Keep them on
  // their own stream so adding detail never moves a collision obstacle.
  function addFragments(stones: Stone[], id: string) {
    const chips = prng(seed + '/chips/' + id);
    const boulders = stones.filter((s) => s.radius > obstacleRadius);
    const budget = Math.floor(fragments / Math.max(1, boulders.length));
    for (const { base, radius, color } of boulders) {
      if (!base) continue;
      const bank = base.normal.y < 0.6;
      const count = Math.min(budget, bank ? 3 : 3 + Math.floor(chips() * 5));
      // Fractures follow the ledge on a steep face. Loose chips scatter on flatter ground.
      const angle = bank ? Math.atan2(-base.normal.x, base.normal.z) + (chips() < 0.5 ? Math.PI : 0) : chips() * 6.28;
      for (let n = 0; n < count; n++) {
        const a = angle + (chips() - 0.5) * (bank ? 0.46 : 4.7);
        const d = radius * (bank ? 0.77 + 0.31 * n : 0.85 + 0.91 * chips() ** 2);
        const x = base.x + d * Math.cos(a), z = base.z + d * Math.sin(a);
        const r = bank ? Math.min(0.46, radius * (0.51 - n * 0.09)) : 0.04 + Math.min(0.32, radius * 0.37) * chips() ** 2;
        dummy.position.set(x, groundAt(land.height, x, z, normal) - 0.17 * r, z);
        dummy.scale.set(1.14 * r, 0.61 * r, 0.85 * r);
        if (bank) alignToBank(1);
        else dummy.rotation.set(0.46 * chips(), a, 0.29 * chips());
        dummy.updateMatrix();
        stones.push({ matrix: dummy.matrix.clone(), color: color.clone().multiplyScalar(0.77 + chips() * 0.44),
          radius: r, base: { x, z, normal: normal.clone() } });
      }
    }
  }

  const size = 58;
  let lastX = Infinity, lastZ = Infinity;
  return (center: Position) => {
    const a = Math.round(center.x / size), b = Math.round(center.z / size);
    if ((lastX - center.x) ** 2 + (lastZ - center.z) ** 2 < 6 ** 2) return;
    lastX = center.x; lastZ = center.z;
    const active = new Set<string>();
    for (let i = a - 5; i <= a + 5; i++) for (let j = b - 5; j <= b + 5; j++) {
      if ((i - a) ** 2 + (j - b) ** 2 > 25) continue;
      const id = i + ',' + j;
      active.add(id);
      if (cells.has(id)) continue;
      const rng = prng(seed + '/stone/' + id);
      const chunk = { stones: [] as Stone[], colliders: [] as RAPIER.Collider[] };
      cells.set(id, chunk);
      for (let k = 0; k < perCell; k++) {
        const x = size * (i + rng() - 0.5), z = size * (j + rng() - 0.5);
        const { kind, weight, wall, dx, dz } = land.sample(x, z);
        const density = kind === 3 ? weight : kind === 1 ? weight * (0.25 + 0.62 * wall) : 0;
        if (rng() > density || (kind === 3 && Math.hypot(dx / 1.5, dz) < 8)) continue;
        const r = 0.067 + Math.pow(rng(), 4.9) * (1.07 + 2.5 * wall);
        const y = groundAt(land.height, x, z, normal);
        const steep = 1 - THREE.MathUtils.smoothstep(normal.y, 0.36, 0.84);
        // Keep the exposed face at roughly the height of its collision sphere.
        dummy.position.set(x, y - 0.24 * r, z).addScaledVector(normal, -0.1 * steep * r);
        dummy.scale.set((1.05 + 0.22 * steep) * r, r * (0.74 + 0.26 * steep), r);
        dummy.rotation.set(0.26 * rng(), rng() * 6.28, rng() * 0.6);
        if (steep > 0.5) alignToBank(0.89);
        dummy.updateMatrix();
        const color = new THREE.Color(kind === 1 ? 0xb17a55 : 0x8e7056).multiplyScalar(0.62 + rng() * 0.83);
        if (steep > 0.5 && r <= obstacleRadius) continue;
        color.lerp(sandstone, steep);
        chunk.stones.push({ matrix: dummy.matrix.clone(), color, radius: r, base: { x, z, normal: normal.clone() } });
        if (r > obstacleRadius) {
          const obstacle = RAPIER.ColliderDesc.ball(r * 0.89).setTranslation(x, land.height(x, z) - 0.34 * r, z);
          chunk.colliders.push(world.createCollider(obstacle));
        }
      }
      const parents = chunk.stones.length;
      addFragments(chunk.stones, id);
      // Wind exposes small pockets of gravel on packed sand. Use spare
      // instances and a separate seed so the driveable obstacles stay put.
      const gravel = prng(seed + '/gravel/' + id);
      const x0 = size * (i + gravel() - 0.5), z0 = size * (j + gravel() - 0.5);
      if (land.sandCover(x0, z0) < 0.98 || land.softness(x0, z0) > 0.09) continue;
      const count = Math.min(perCell - parents, 9 + Math.floor(16 * gravel()));
      for (let k = 0; k < count; k++) {
        const x = x0 + (gravel() - 0.5) * 9 * gravel(), z = z0 + (gravel() - 0.5) * 4.5;
        if (land.sandCover(x, z) < 0.98 || land.softness(x, z) > 0.15) continue;
        const r = 0.022 + 0.081 * gravel() ** 2;
        dummy.position.set(x, groundAt(land.height, x, z) - r * 0.12, z);
        dummy.scale.set(r * 1.21, r * 0.46, r * 0.9);
        dummy.rotation.set(0.35 * gravel(), gravel() * 6.28, 0.24 * gravel());
        dummy.updateMatrix();
        const color = new THREE.Color(0xb68b60).multiplyScalar(0.37 + 0.85 * gravel());
        chunk.stones.push({ matrix: dummy.matrix.clone(), color, radius: r });
      }
    }
    contacts.clear(center.x, center.z);
    for (const mesh of batches) mesh.count = 0;
    for (const [id, chunk] of cells) {
      if (!active.has(id)) {
        for (const c of chunk.colliders) world.removeCollider(c, false);
        cells.delete(id);
        continue;
      }
      for (let i = 0; i < chunk.stones.length; i++) {
        const { matrix, color, radius, base } = chunk.stones[i];
        const m = matrix.elements;
        const d2 = (m[12] - center.x) ** 2 + (m[14] - center.z) ** 2;
        if (radius <= obstacleRadius && d2 > (58 + 320 * radius) ** 2) continue;
        if (base) contacts.stamp(base.x, base.z, radius, base.normal);
        const level = d2 < Math.min(88, 10 + 35 * radius) ** 2 ? near : far;
        const mesh = level[i % shapes.length];
        mesh.setMatrixAt(mesh.count, matrix);
        mesh.setColorAt(mesh.count++, color);
      }
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  };
}

export function createScenery(seed: string, world: RAPIER.World, scene: THREE.Scene, land: Landscape, origin: Position, kit: RockKit, maps: GroundMaps) {
  const survey = createSurvey(seed, land, origin);
  const horizon = mountains(seed, scene);
  const rocks = rockField(seed, world, scene, land, kit, maps);
  const anchor = { x: Infinity, z: Infinity };
  let local: Site[] = [];
  const models = new Map<string, ReturnType<typeof addSite>>();
  function update(center: THREE.Vector3, wind: Wind, lamps: number) {
    horizon(center, wind.storm);
    rocks(center);
    if (distance(anchor, center) > 66) {
      anchor.x = center.x; anchor.z = center.z;
      local = survey(center, 560);
      for (const [id, model] of models) {
        if (local.some((s) => s.id === id)) continue;
        model.remove();
        models.delete(id);
      }
      for (const site of local) {
        if (site.kind !== 'summit' && !models.has(site.id)) models.set(site.id, addSite(world, scene, land, seed, site));
      }
    }
    for (const model of models.values()) model.tick(wind, lamps, center);
    return local;
  }
  return { update, survey };
}
