// TSL sand for the WebGPU preview: a scoped port of the terrain shading in
// chunks.ts and sand.ts (scan minerals and grain, wind ripples, sun warmth,
// terrain self-shadow, tyre and rock contact) and of the tyre tracks in tracks.ts. Salt crust seams, cliff stone,
// the salt-pan mirage and the far-edge fog fade stay WebGL-only.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraViewMatrix, clamp, dot, exp, float, floor, fract, Fn, fwidth, materialColor, materialOpacity, max, min,
  mix, normalize, normalWorldGeometry, positionWorld, sign, sin, smoothstep, step, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { GroundMaps } from './rocks';

type Float = THREE.Node<'float'>;
type Vec2 = THREE.Node<'vec2'>;
type Vec3 = THREE.Node<'vec3'>;

// Same hash and value noise as the GLSL terrain, so the patterns line up.
const hash = Fn(([p]: [Vec2]) => {
  const q = fract(p.mul(vec2(123.34, 456.21)));
  const r = q.add(dot(q, q.add(45.32)));
  return fract(r.x.mul(r.y));
}).setLayout({ name: 'sandHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

const vnoise = Fn(([p]: [Vec2]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(
    mix(hash(i), hash(i.add(vec2(1, 0))), u.x),
    mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
}).setLayout({ name: 'sandNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

// rippleGLSL: filter each frequency before it reaches sub-pixel spacing.
function rippleSlope(waves: Float) {
  const span = fwidth(waves);
  const a = waves.mul(6.2831853);
  return sin(a).mul(float(1).sub(smoothstep(0.15, 0.44, span)))
    .add(sin(a.mul(2).add(0.48)).mul(0.32).mul(float(1).sub(smoothstep(0.07, 0.22, span))));
}

function sandRipples(p: Vec2, up: Float, cover: Float) {
  const flow = p.mul(vec2(0.77, 1.2));
  const bank = vnoise(p.mul(vec2(0.13, 0.23)).add(71));
  const bend = vnoise(flow.mul(0.53)).mul(0.36).add(vnoise(flow.mul(1.64)).mul(0.054));
  const warp = p.x.add(bank.mul(0.72)).add(bend).add(vnoise(flow.mul(4.7)).mul(0.014));
  const mixLine = smoothstep(0.19, 0.83, vnoise(flow.mul(0.85).add(7.3)));
  const a = rippleSlope(warp.mul(6.48).add(p.y.mul(0.36)));
  const b = rippleSlope(warp.mul(5.34).sub(p.y.mul(0.42)).add(bend.mul(1.7)));
  const footprint = fwidth(p);
  const strength = cover.mul(float(1).sub(smoothstep(0.042, 0.16, max(footprint.x, footprint.y))))
    .mul(smoothstep(0.866, 0.977, up))
    .mul(smoothstep(0.27, 0.78, bank.add(mixLine.sub(0.5).mul(0.26))));
  return mix(vec2(a, a.mul(0.07)), vec2(b, b.mul(-0.09)), mixLine).mul(0.132)
    .add(vec2(0.018, 0.004).mul(rippleSlope(warp.mul(1.81).add(p.y.mul(0.14))))).mul(strength);
}

// sandGLSL: two scales with different orientations keep the scan pits off a grid.
function sandSample(maps: GroundMaps, p: Vec2) {
  const uv = p.mul(vec2(0.55556, -0.55556));
  const broad = vec2(uv.x.mul(0.16).sub(uv.y.mul(0.22)), uv.x.mul(0.22).add(uv.y.mul(0.16)));
  const sediment = texture(maps.minerals.value, broad).g.sub(0.504);
  const fine = uv.add(vec2(sediment, sediment.negate()).mul(0.09));
  const slope = texture(maps.grains.value, fine).rg.sub(vec2(0.5, 0.494));
  const flecks = texture(maps.minerals.value, fine).g.sub(0.504);
  return { slope: vec2(slope.x, slope.y.negate()), tone: flecks.mul(1.72).add(sediment.mul(1.12)).add(1) };
}

// sandLighting: warm, terrain-shaded sun on open sand, with a cooler sky fill.
class SandLighting extends THREE.PhysicalLightingModel {
  constructor(private sun: Vec3, private fill: Vec3, private glare: Float) {
    super();
  }
  // shortcut: tints every direct light (headlamps too), not only the sun; a per-light split needs a custom lights node.
  direct(input: Parameters<THREE.PhysicalLightingModel['direct']>[0], builder: THREE.NodeBuilder) {
    super.direct({ ...input, lightColor: (input.lightColor as Vec3).mul(this.sun) }, builder);
  }
  indirect(builder: THREE.NodeBuilder) {
    super.indirect(builder);
    const { reflectedLight } = builder.context as unknown as { reflectedLight: { indirectDiffuse: Vec3; indirectSpecular: Vec3 } };
    reflectedLight.indirectDiffuse.mulAssign(this.fill);
    reflectedLight.indirectSpecular.mulAssign(this.glare);
  }
}

// Tyre contact patches and the shade under the body, near the truck only.
function vehicleContact(maps: GroundMaps) {
  const pose = uniform(maps.vehiclePose.value);
  const delta = positionWorld.xz.sub(pose.xy);
  let load: Float = float(0), contact: Float = float(0);
  for (const patch of maps.patches.value) {
    const p = uniform(patch);
    const diff = positionWorld.sub(p.xyz);
    contact = contact.add(p.w.mul(exp(dot(diff, diff).mul(-11))));
    load = load.add(p.w.mul(0.25));
  }
  const offset = vec2(dot(delta, pose.zw), dot(delta, vec2(pose.w.negate(), pose.z)));
  const edge = max(abs(offset).sub(vec2(1.48, 0.47)), 0);
  return mix(1, float(1).sub(load.mul(0.53).mul(exp(dot(edge, edge).mul(-1.92))))
    .mul(float(1).sub(min(0.84, contact.mul(0.88)))), step(dot(delta, delta), 14));
}

// sandLighting + sandExposure: R terrain shade, G shelter from the surrounding slopes.
function sandLighting(maps: GroundMaps, st: Vec2, cover: Float) {
  const daylight = uniform(maps.daylight.value);
  const lightGrid = uniform(maps.lightGrid.value);
  const lightUv = st.sub(lightGrid.xy).mul(lightGrid.z);
  const reach = float(1).sub(smoothstep(0.33, 0.457, max(abs(lightUv.x), abs(lightUv.y))));
  const exposure = mix(vec2(0, 0.392), texture(maps.terrainLight.value, lightUv.add(0.5)).rg, reach);
  const shade = exposure.x.mul(daylight.x);
  const shelter = exposure.y.sub(0.392).mul(cover).mul(daylight.x);
  const amber = daylight.y.mul(cover);
  const sun = mix(vec3(1), vec3(1.54, 1.03, 0.58), amber).mul(float(1).sub(shade));
  const fill = mix(vec3(1), vec3(0.33, 0.38, 0.48), cover.mul(daylight.x)).mul(float(1).sub(shelter.mul(0.42)))
    .add(vec3(0.112, 0.039, 0.013).mul(max(0, shelter)).mul(daylight.y))
    .mul(mix(vec3(1), vec3(1.12, 0.78, 0.56), amber));
  const sheen = float(1).sub(cover.mul(daylight.x).mul(0.58));
  return () => new SandLighting(sun, fill, sheen);
}

// One node material for every terrain chunk. Vertex colours still set the hue.
export function terrainMaterial(source: THREE.MeshStandardMaterial, maps: GroundMaps) {
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: source.vertexColors, roughness: source.roughness, metalness: source.metalness, color: source.color,
  });
  const surface = attribute<'vec4'>('surfaceType', 'vec4');
  const st = positionWorld.xz;
  const cliff = smoothstep(0.014, 0.48, surface.z);
  const cover = float(1).sub(max(max(surface.x, surface.y), cliff));
  const scan = sandSample(maps, st);
  const coarse = mix(0.57, 0.19, surface.w);
  const stain = vnoise(st.mul(vec2(0.036, 0.064))).sub(0.5);
  const drift = vnoise(st.mul(vec2(0.39, 0.061)).add(stain.mul(2.8))).sub(0.5);
  const grit = vnoise(st.mul(2.8));
  const sand = mix(vec3(1), vec3(coarse.mul(scan.tone.sub(1)).add(drift.mul(0.055)).add(1)).add(vec3(0.068, 0.152, 0.225).mul(stain)), cover);
  const salt = float(1).add(surface.y.mul(grit.sub(0.5).mul(0.29).sub(smoothstep(0.74, 0.95, grit).mul(0.17))));

  // Rock footprints, from the stamped contact map around the truck.
  const rockGrid = uniform(maps.rockGrid.value);
  const rockUv = st.sub(rockGrid.xy).mul(rockGrid.z);
  const rock = float(1).sub(texture(maps.rockShade.value, rockUv.add(0.5)).r.mul(0.82)
    .mul(float(1).sub(smoothstep(0.34, 0.44, max(abs(rockUv.x), abs(rockUv.y))))));

  material.colorNode = materialColor.mul(sand).mul(salt).mul(rock).mul(vehicleContact(maps));

  const up = normalWorldGeometry;
  const relief = scan.slope.mul(cover.mul(coarse)).sub(sandRipples(st, up.y, cover));
  const normal = normalize(up.add(vec3(relief.x, 0, relief.y)));
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz;

  material.setupLightingModel = sandLighting(maps, st, cover);
  return material;
}

// Tyre impressions: a port of the track shader in tracks.ts (age fade, rut bed,
// staggered tread, shoulders), lit like the sand around them.
export function tracksMaterial(source: THREE.MeshStandardMaterial, maps: GroundMaps, clock: Float, fade: number) {
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: source.vertexColors, roughness: source.roughness, metalness: source.metalness, color: source.color,
    transparent: source.transparent, depthWrite: source.depthWrite, side: source.side, forceSinglePass: source.forceSinglePass,
    polygonOffset: source.polygonOffset, polygonOffsetFactor: source.polygonOffsetFactor, polygonOffsetUnits: source.polygonOffsetUnits,
  });
  const born = attribute<'float'>('born', 'float');
  const groove = attribute<'vec2'>('groove', 'vec2');
  const depth = attribute<'vec2'>('depth', 'vec2');
  const across = attribute<'vec3'>('across', 'vec3');
  const st = positionWorld.xz; // the contact strip is already in world space
  const cover = depth.y;
  const scan = sandSample(maps, st);
  const age = clamp(float(1).sub(clock.sub(born).div(fade)), 0, 1);
  const pressure = smoothstep(0.04, 0.88, depth.x);
  const detail = float(1).sub(smoothstep(0.055, 0.39, fwidth(groove.x)));
  const spill = sin(groove.y.mul(6.7).add(sin(groove.y.mul(8.7))).add(groove.x.mul(1.7)));
  const x = abs(groove.x).add(scan.tone.sub(1).mul(0.32).add(spill.mul(0.05)).mul(detail));
  const bed = float(1).sub(smoothstep(0.38, 0.68, x));
  const edge = float(1).sub(smoothstep(0.71, 0.98, x));
  material.opacityNode = materialOpacity.mul(age).mul(edge).mul(smoothstep(0, 0.26, groove.y))
    .mul(cover.mul(0.83).add(0.17)).mul(smoothstep(0.05, 0.29, depth.x).mul(0.53).add(0.47));

  // Tread filtered apart from the wider rut, so it fades first at distance.
  const phase = groove.y.mul(13.9);
  const footprint = float(1).sub(smoothstep(0.13, 0.52, fwidth(phase))).mul(detail);
  const lug = sin(phase.add(x.mul(0.87)).add(sign(groove.x).mul(0.22)).add(smoothstep(0.25, 0.31, x).mul(0.43)).mul(6.28318));
  const tread = footprint.mul(smoothstep(-0.4, 0.4, lug).sub(0.5)).mul(bed);
  const shoulder = smoothstep(0.57, 0.73, x).mul(float(1).sub(smoothstep(0.73, 0.94, x)));
  material.colorNode = materialColor
    .mul(shoulder.mul(0.45).add(0.31).mul(scan.tone.sub(1)).add(1))
    .mul(float(1).sub(bed.mul(pressure.mul(0.2).add(0.23))).sub(tread.mul(0.33)).add(shoulder.mul(0.11)))
    .mul(vehicleContact(maps));

  const wall = smoothstep(0.36, 0.58, x).mul(float(1).sub(smoothstep(0.58, 0.73, x)));
  const berm = smoothstep(0.71, 0.82, x).mul(float(1).sub(smoothstep(0.82, 0.98, x)));
  const slope = sign(groove.x).mul(wall.mul(0.66).sub(berm.mul(0.53))).mul(pressure.mul(0.81).add(0.19))
    .mul(spill.mul(0.24).add(1)).mul(detail);
  const normal = normalize(normalWorldGeometry.sub(normalize(across).mul(slope))
    .add(vec3(scan.slope.x, 0, scan.slope.y).mul(shoulder.mul(0.54).add(0.28))));
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz;
  material.setupLightingModel = sandLighting(maps, st, cover);
  return material;
}
