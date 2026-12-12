import * as THREE from 'three';
import type { createTruck } from './truck';
import type { Landscape } from './landscape';
import type { Wind } from './weather';

const COUNT = 920;
const CLOUD = 0, SPRAY = 1, DRIFT = 2, SPLASH = 3;

export function createDust(scene: THREE.Scene, truck: ReturnType<typeof createTruck>, land: Landscape) {
  const geo = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const sizes = new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', positions);
  geo.setAttribute('style', sizes);
  const uniforms = {
    pixels: { value: 1 }, color: { value: new THREE.Color() }, density: { value: 0 },
  };
  const shader = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec3 style;
      uniform float pixels, density;
      varying vec2 mote;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(-mv.z, 0.1);
        gl_PointSize = clamp(style.x * pixels * projectionMatrix[1][1] / d, 1.0, 190.0);
        mote = vec2(style.y * exp(-density * density * d * d) * smoothstep(0.5, 2.4, d), style.z);
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying vec2 mote;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float a = max(0.0, 1.0 - dot(p, p));
        vec3 tint = mote.y > 1.5 ? vec3(1.05, 2.15, 2.47) * color.r : color;
        gl_FragColor = vec4(tint, mote.x * a * mix(a, 1.0, min(1.0, mote.y)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, shader);
  points.frustumCulled = false;
  points.renderOrder = 3;
  scene.add(points);

  const pool = Array.from({ length: COUNT }, () => ({
    p: new THREE.Vector3(), v: new THREE.Vector3(), type: 0, life: 0, duration: 1, size: 0, alpha: 0,
  }));
  let next = 0;
  const rand = () => Math.random() - 0.5;
  function emit(type: number, x: number, y: number, z: number, life: number, size: number, alpha: number) {
    const m = pool[next];
    next = (next + 1) % COUNT;
    m.p.set(x, y, z);
    m.type = type;
    m.life = m.duration = life;
    m.size = size;
    m.alpha = alpha;
    return m.v;
  }

  const rates = [0, 0, 0, 0];
  const ridges: THREE.Vector3[] = [];
  let drift = 0, ridgeAge = 0, stormAge = 0;
  const sunlight = new THREE.Color(0xe5b883), moonlight = new THREE.Color(0x5c6076);
  function update(dt: number, wind: Wind, light: number, pixels: number) {
    const center = truck.mesh.position;
    truck.tyres.forEach((t, i) => {
      if (!t.load || t.supported) return;
      const speed = Math.abs(t.speed);
      const energy = Math.min(1.4, speed / 17 + 1.25 * t.spin + 0.17 * Math.abs(t.slip));
      if (energy < 0.022) return;
      const power = energy * (0.34 + 0.66 * t.softness);
      const d = t.direction, p = t.point;
      const depth = land.waterDepth(p.x, p.y, p.z);
      rates[i] += power * dt * (depth ? 345 : 82);
      const sign = truck.motion.reversing ? -1 : 1;
      while (rates[i] >= 1) {
        rates[i]--;
        if (depth) {
          // A tyre throws a fan of droplets outwards from the waterline.
          const force = energy * Math.min(1, depth * 5);
          const side = (i % 2 ? 1 : -1) * (0.34 + force * (1.4 + 2.7 * Math.random()));
          const along = t.speed * (0.35 + Math.random() * 0.55);
          const up = 0.72 + force * (1.1 + Math.random() * 4.1);
          emit(SPLASH, p.x + rand() * 0.36, 0.046, p.z + rand() * 0.36,
            2 * up / 9.81, 0.035 + Math.random() ** 2 * 0.176, 0.76)
            .set(d.x * along - d.z * side, up, d.z * along + d.x * side);
          continue;
        }
        const spray = Math.random() < 0.62;
        const x = p.x - d.x * sign * 0.23 + rand() * 0.2;
        const z = p.z - d.z * sign * 0.23 + rand() * 0.2;
        const kick = sign * (0.6 + power * (2 + 5 * Math.random()));
        if (spray) {
          emit(SPRAY, x, p.y + 0.065, z, 0.32 + Math.random() * 0.39, 0.013 + 0.037 * power, 0.88)
            .set(-d.x * kick + rand() * 2, 0.64 + power * Math.random() * 4.2, -d.z * kick + rand() * 2);
        } else {
          emit(CLOUD, x, p.y + 0.13, z, 1.3 + Math.random() * 2.8, 0.66 + Math.random() * 1.16, 0.15 + 0.22 * power)
            .set(-d.x * kick * 0.58 + rand() * 1.4, 0.22 + Math.random() * power, -d.z * kick * 0.58 + rand() * 1.4);
        }
      }
    });

    // Search upwind for convex ridges in small batches as we travel.
    ridgeAge -= dt;
    if (ridgeAge <= 0) {
      ridgeAge = 0.23;
      for (let i = 0; i < 10; i++) {
        const x = center.x + rand() * 175, z = center.z + rand() * 175;
        const y = land.height(x, z);
        if (y - land.height(x + 5, z) > 0.84 && y > land.height(x - 5, z) && land.region(x, z) !== 1) {
          if (ridges.length >= 16) ridges.shift();
          ridges.push(new THREE.Vector3(x, y, z));
        }
      }
    }
    drift += dt * (9 + 12 * wind.storm);
    while (drift >= 1) {
      drift--;
      if (!ridges.length) continue;
      const p = ridges[Math.floor(Math.random() * ridges.length)];
      if (p.distanceToSquared(center) > 16000) continue;
      emit(DRIFT, p.x, p.y + 0.23, p.z + rand() * 3, 3.2, 2.4, 0.22).set(wind.x, 0.32, wind.z + rand());
    }
    stormAge += dt * wind.storm * 125;
    while (stormAge >= 1) {
      stormAge--;
      emit(DRIFT, center.x - 16 + rand() * 45, center.y + rand() * 9 + 1.2, center.z + rand() * 64, 3, 3.6 + 4 * Math.random(), 0.26)
        .set(wind.x * 1.18, rand(), wind.z);
    }

    let count = 0;
    for (const m of pool) {
      m.life -= dt;
      if (m.life <= 0) continue;
      const spray = m.type === SPRAY || m.type === SPLASH;
      const age = 1 - m.life / m.duration;
      const coefficient = Math.min(1, dt * (spray ? 0.14 : 1.7));
      m.v.x += (wind.x - m.v.x) * coefficient;
      m.v.z += (wind.z - m.v.z) * coefficient;
      if (spray) m.v.y -= 9.81 * dt;
      m.p.addScaledVector(m.v, dt);
      const alpha = m.alpha * (1 - age) * (m.type === DRIFT ? Math.min(1, age * 6) : 1);
      positions.setXYZ(count, m.p.x, m.p.y, m.p.z);
      sizes.setXYZ(count++, m.size * (spray ? 1 : 0.26 + 1.85 * age), alpha, m.type === SPLASH ? 2 : spray ? 1 : 0);
    }
    geo.setDrawRange(0, count);
    positions.needsUpdate = sizes.needsUpdate = true;
    uniforms.pixels.value = pixels * 0.5;
    uniforms.density.value = (scene.fog as THREE.FogExp2).density;
    uniforms.color.value.copy(sunlight).lerp(moonlight, light * (1 - wind.storm * 0.57));
  }

  return { update };
}
