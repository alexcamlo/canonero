import * as THREE from 'three';
import { Parts } from './geometry';
import type { createTruck } from './truck';

function makeTread() {
  const blocks = new Parts();
  const charcoal = 0x242322;
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18;
    // Alternating chevrons, sipes and square shoulder lugs that wrap onto the sidewall.
    for (const side of [-1, 1]) {
      const t = a + side * 0.021;
      blocks.add(new THREE.BoxGeometry(0.019, 0.048, 0.101).rotateX(side * 0.32)
        .translate(0.434, 0, side * 0.048).rotateZ(t), charcoal);
      blocks.add(new THREE.BoxGeometry(0.033, 0.049, 0.048).rotateY(side * 0.47)
        .translate(0.411, 0, side * 0.103).rotateZ(t + side * 0.024), charcoal);
    }
    const bar = new THREE.BoxGeometry(i % 3 === 0 ? 0.041 : 0.026, 0.009, 0.007);
    blocks.add(bar.translate(0.334, 0, -0.138).rotateZ(a), 0x33302b);
  }
  for (const radius of [0.27, 0.298, 0.363]) {
    blocks.add(new THREE.TorusGeometry(radius, 0.003, 5, 48), 0x302e2a, 0, 0, radius === 0.363 ? -0.135 : -0.138);
  }
  return blocks.mesh('all-terrain-tread').geometry;
}

export function detailTyres(truck: ReturnType<typeof createTruck>, dust: { value: number }) {
  const tread = makeTread();
  const normal = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const wheels = [...truck.wheels.map((wheel) => wheel.children[0]), truck.visualBody.getObjectByName('spare')!];
  const surfaces = wheels.map((wheel) => {
    const ground = { value: new THREE.Vector4(0, 1, 0, 0) };
    const rubber = wheel.children.find((o) => o instanceof THREE.Mesh && o.material.name === 'rubber') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const blocks = new THREE.Mesh(tread, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    blocks.name = 'all-terrain-tread';
    blocks.castShadow = blocks.receiveShadow = true;
    wheel.add(blocks);
    rubber.material = rubber.material.clone();
    for (const part of [rubber, blocks]) {
      const material = part.material as THREE.MeshStandardMaterial;
      material.customProgramCacheKey = () => 'loaded-rubber';
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, { ground, dust });
        shader.vertexShader = 'uniform vec4 ground; varying vec3 vRubber;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vRubber = position;
          float sidewall = smoothstep(0.25, 0.42, length(position.xy));
          // The tyre has an unloaded crown. Flatten only the loaded contact patch,
          // in wheel coordinates so the bulge stays on the ground as the rim rotates.
          transformed.xy *= 1.0 + 0.069 * sidewall;
          float bottom = -dot(transformed, ground.xyz);
          float squeeze = smoothstep(0.29, 0.464, bottom) * ground.w;
          transformed.z *= 1.0 + 0.104 * squeeze;
          transformed += ground.xyz * max(0.0, bottom - 0.456) * ground.w;
        `);
        shader.fragmentShader = 'uniform float dust; varying vec3 vRubber;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          float radius = length(vRubber.xy);
          float grit = fract(sin(dot(floor(vRubber * 180.0), vec3(24.1, 17.4, 38.3))) * 2438.1);
          float groove = smoothstep(0.37, 0.425, radius) * (1.0 - smoothstep(0.43, 0.44, radius));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.51, 0.29, 0.13), dust * (0.07 + groove * 0.62) * (0.65 + grit * 0.35));
        `);
      };
    }
    return ground.value;
  });

  return () => {
    truck.tyres.forEach((tyre, i) => {
      const wheel = wheels[i];
      wheel.getWorldQuaternion(inverse).invert();
      normal.copy(tyre.normal).applyQuaternion(inverse);
      surfaces[i].set(normal.x, normal.y, normal.z, Math.min(1, tyre.load / 4100));
    });
  };
}
