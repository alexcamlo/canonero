import * as THREE from 'three';
import { createSunlight } from './sunlight';
import type { Landscape } from './landscape';
import type { createTruck } from './truck';

// The two scans cover the same 1.8 m patch. The colour map is sampled as
// relative mineral variation so the seeded palette still sets the hue.
export async function loadSand() {
  const loader = new THREE.TextureLoader();
  async function map(name: string, neutral: number[]) {
    const url = new URL('textures/dense_sand_' + name + '_1k.jpg', document.baseURI);
    let texture: THREE.Texture;
    try {
      texture = await loader.loadAsync(url.href);
      texture.anisotropy = 4;
    } catch {
      // A missing texture must not prevent a saved drive from starting.
      texture = new THREE.DataTexture(new Uint8Array(neutral), 1, 1);
      texture.needsUpdate = true;
    }
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return { value: texture };
  }
  const [minerals, grains] = await Promise.all([
    map('diff', [147, 128, 99, 255]), map('nor_gl', [128, 126, 255, 255]),
  ]);
  return { minerals, grains };
}

export function createSand(scans: Awaited<ReturnType<typeof loadSand>>, height: Landscape['height']) {
  const sunlight = createSunlight(height);
  const vehiclePose = { value: new THREE.Vector4() };
  const patches = { value: Array.from({ length: 4 }, () => new THREE.Vector4()) };
  function update(truck: ReturnType<typeof createTruck>, heading: THREE.Vector3, sun: THREE.Vector3, storm: number) {
    sunlight.update(truck.mesh.position, sun, storm);
    const { x, z } = truck.mesh.position;
    vehiclePose.value.set(x, z, heading.x, heading.z);
    for (let i = 0; i < truck.tyres.length; i++) {
      const { point, load } = truck.tyres[i];
      patches.value[i].set(point.x, point.y, point.z, Math.min(1, load / 2500));
    }
  }
  return { update, uniforms: { ...scans, ...sunlight.uniforms, vehiclePose, patches } };
}
export type SandMaps = ReturnType<typeof createSand>['uniforms'];

export const exposureGLSL = `
  uniform sampler2D terrainLight;
  uniform vec3 lightGrid;
  uniform vec2 daylight;

  vec2 sandExposure(vec2 p) {
    if (daylight.x <= 0.) return vec2(0., .392);
    vec2 uv = (p - lightGrid.xy) * lightGrid.z;
    float reach = 1. - smoothstep(.33, .457, max(abs(uv.x), abs(uv.y)));
    return mix(vec2(0., .392), texture2D(terrainLight, uv + 0.5).rg, reach);
  }
`;

// Terrain and tyre impressions sample the same world coordinates. Two scales
// with different orientations keep the distinctive pits from forming a grid.
export const sandGLSL = `
  ${exposureGLSL}
  uniform sampler2D minerals, grains;
  uniform vec4 vehiclePose, patches[4];

  vec3 sandSample(vec2 p) {
    vec2 uv = p * vec2(0.55556, -0.55556);
    vec2 broad = mat2(0.16, 0.22, -0.22, 0.16) * uv;
    float sediment = texture2D(minerals, broad).g - 0.504;
    vec2 fine = uv + 0.09 * vec2(sediment, -sediment);
    vec2 slope = texture2D(grains, fine).rg - vec2(0.5, 0.494);
    float flecks = texture2D(minerals, fine).g - 0.504;
    return vec3(slope * vec2(1., -1.), 1. + 1.72 * flecks + 1.12 * sediment);
  }
`;

// Shade only the directional light. Headlamps can still light a sheltered
// slope at dusk. The sky fill stays cooler, with warm bounce in hollows.
export function sandLighting(fragment: string) {
  const sun = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    '$& directLight.color *= direct * (1. - shade);',
  );
  return fragment.replace('#include <lights_fragment_begin>', `
    vec2 exposure = sandExposure(vWorld.xz);
    float shade = exposure.x * daylight.x;
    float shelter = (exposure.y - 0.392) * cover * daylight.x;
    float amber = daylight.y * cover;
    vec3 direct = mix(vec3(1.), vec3(1.54, 1.03, .58), amber);
    ${sun}
  `).replace('#include <lights_fragment_end>', `
    #include <lights_fragment_end>
    vec3 skyFill = mix(vec3(1.), vec3(.33, .38, .48), cover * daylight.x);
    skyFill *= 1. - 0.42 * shelter;
    skyFill += vec3(.112, .039, .013) * max(0., shelter) * daylight.y;
    reflectedLight.indirectDiffuse *= skyFill * mix(vec3(1.), vec3(1.12, .78, .56), amber);
    reflectedLight.indirectSpecular *= 1. - cover * daylight.x * .58;
  `).replace('#include <opaque_fragment>', `
    // Local occlusion anchors each tyre without a full-screen shading pass.
    vec2 delta = vWorld.xz - vehiclePose.xy;
    if (dot(delta, delta) < 14.0) {
      float load = 0.0, contact = 0.0;
      for (int i = 0; i < 4; i++) {
        vec3 diff = vWorld - patches[i].xyz;
        contact += patches[i].w * exp(-dot(diff, diff) * 11.0);
        load += patches[i].w * 0.25;
      }
      vec2 offset = vec2(dot(delta, vehiclePose.zw), dot(delta, vec2(-vehiclePose.w, vehiclePose.z)));
      vec2 edge = max(abs(offset) - vec2(1.48, 0.47), 0.0);
      outgoingLight *= (1.0 - load * 0.53 * exp(-dot(edge, edge) * 1.92)) * (1.0 - min(0.84, contact * 0.88));
    }
    #include <opaque_fragment>
  `).replace('#include <fog_fragment>', `
    #include <fog_fragment>
    #ifdef USE_FOG
      // Hide the coarse mesh boundary even in the corners of a wide view.
      float farEdge = smoothstep(450., 600., length(vWorld - cameraPosition));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, farEdge);
    #endif
  `);
}

// Interference between neighbouring ripple fields makes crests split, fade
// and rejoin. Filter each frequency before it reaches sub-pixel spacing.
export const rippleGLSL = `
  float rippleSlope(float waves) {
    float span = fwidth(waves);
    float a = 6.2831853 * waves;
    return sin(a) * (1. - smoothstep(0.15, 0.44, span))
      + 0.32 * sin(2. * a + 0.48) * (1. - smoothstep(0.07, 0.22, span));
  }

  vec2 sandRipples(vec2 p, float up, float cover) {
    vec2 flow = p * vec2(0.77, 1.2);
    float bank = vnoise(p * vec2(0.13, 0.23) + 71.);
    float bend = vnoise(flow * 0.53) * 0.36 + vnoise(flow * 1.64) * 0.054;
    float warp = p.x + 0.72 * bank + bend + 0.014 * vnoise(flow * 4.7);
    float mixLine = smoothstep(0.19, 0.83, vnoise(flow * 0.85 + 7.3));
    float a = rippleSlope(warp * 6.48 + 0.36 * p.y);
    float b = rippleSlope(warp * 5.34 - 0.42 * p.y + bend * 1.7);
    // At grazing angles one pixel can straddle several wind bands even
    // when the local phase happens to be stationary.
    vec2 footprint = fwidth(p);
    float strength = cover * (1. - smoothstep(.042, .16, max(footprint.x, footprint.y)))
      * smoothstep(0.866, 0.977, up)
      * smoothstep(0.27, 0.78, bank + 0.26 * (mixLine - 0.5));
    return strength * (mix(vec2(a, 0.07 * a), vec2(b, -0.09 * b), mixLine) * 0.132
      + vec2(0.018, 0.004) * rippleSlope(warp * 1.81 + 0.14 * p.y));
  }
`;
