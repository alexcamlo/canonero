import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadScan, sandGLSL, sandLighting, type SandMaps } from './sand';

export function rockShapes(model: THREE.Group) {
  function shape(name: string) {
    const mesh = model.getObjectByName(name);
    if (!(mesh instanceof THREE.Mesh)) throw new Error('Missing stone mesh ' + name);
    return mesh.geometry as THREE.BufferGeometry;
  }
  return ['slab', 'knuckle', 'wedge', 'block'].map((name) => ({
    near: shape(name + '_near'), far: shape(name + '_far'),
  }));
}

// A small, world-aligned occlusion map keeps the bases of stones in shadow
// even on the shaded side of a canyon. Only rebuild when the instances move.
export function rockContacts() {
  const size = 512, scale = 4; // texels per metre
  const pixels = new Uint8Array(size * size);
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  const grid = new THREE.Vector3(0, 0, scale / size);
  function clear(x: number, z: number) {
    grid.x = Math.round(x * scale) / scale;
    grid.y = Math.round(z * scale) / scale;
    pixels.fill(0);
    texture.needsUpdate = true;
  }
  function stamp(x: number, z: number, radius: number, normal: THREE.Vector3) {
    const u = (x - grid.x) * scale + (size - 1) / 2;
    const v = (z - grid.y) * scale + (size - 1) / 2;
    const r = radius * scale * 1.65;
    if (r < 1 || u < r || u >= size - r || v < r || v >= size - r) return;
    for (let j = Math.ceil(v - r); j <= v + r; j++) for (let i = Math.ceil(u - r); i <= u + r; i++) {
      // Include the change in elevation so an imprint cannot stretch up the wall.
      const dy = ((i - u) * normal.x + (j - v) * normal.z) / normal.y;
      const t = Math.max(0, 1 - ((i - u) ** 2 + (j - v) ** 2 + dy ** 2) / (r * r));
      const k = j * size + i;
      pixels[k] = Math.max(pixels[k], 255 * normal.y * t * t);
    }
  }
  return { clear, stamp, uniforms: { rockShade: { value: texture }, rockGrid: { value: grid } } };
}

export async function loadRocks() {
  const url = new URL('models/desert-rocks.glb', document.baseURI);
  const [shapes, stoneColor, stoneNormal] = await Promise.all([
    new GLTFLoader().loadAsync(url.href).then(({ scene }) => rockShapes(scene)).catch(() => {
      // Keep every obstacle visible and the drive playable if the model fails to load.
      return [{ near: new THREE.IcosahedronGeometry(1, 2), far: new THREE.IcosahedronGeometry(1) }];
    }),
    loadScan('rock_face_diff', [97, 70, 49, 255]),
    loadScan('rock_face_nor_gl', [127, 127, 255, 255]),
  ]);
  const contacts = rockContacts();
  return { shapes, contacts, maps: { stoneColor, stoneNormal, ...contacts.uniforms } };
}
export type RockKit = Awaited<ReturnType<typeof loadRocks>>;
export type GroundMaps = SandMaps & RockKit['maps'];

// Project a scan onto all three planes so steep walls and curved boulders
// get the same mineral detail without stretched UVs or visible chart seams.
export const stoneGLSL = `
  uniform sampler2D stoneColor, stoneNormal;
  vec3 stoneFace(vec2 uv) {
    vec2 tilt = texture2D(stoneNormal, uv).rg - vec2(.497, .499);
    float tone = texture2D(stoneColor, uv).g - .273;
    return vec3(tilt * 2., tone * 5.);
  }
  vec4 stoneSample(vec3 p, vec3 n) {
    vec3 w = n * n;
    w *= w;
    w /= dot(w, vec3(1.));
    vec3 x = stoneFace(p.zy) * w.x;
    vec3 y = stoneFace(vec2(p.x, -p.z)) * w.y;
    vec3 z = stoneFace(p.xy) * w.z;
    vec3 tilt = vec3(y.x + z.x, x.y + z.y, x.x - y.y);
    return vec4(tilt - n * dot(tilt, n), x.z + y.z + z.z);
  }
`;

export function rockMaterial(maps: GroundMaps, vertexColors: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.94, vertexColors });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, maps);
    shader.vertexShader = 'varying vec3 vWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      // Small gravel disappears gradually just beyond the foreground.
      if (length(instanceMatrix[1].xyz) < 0.05) {
        transformed *= 1. - smoothstep(22., 58., distance(cameraPosition, instanceMatrix[3].xyz));
      }
      vWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;`);
    shader.fragmentShader = 'varying vec3 vWorld;\n' + sandGLSL + stoneGLSL + sandLighting(shader.fragmentShader)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        float cover = 0.;
        vec3 up = (vec4(normal, 0.) * viewMatrix).xyz;
        vec4 stone = stoneSample(vWorld / 2.4, up);
        diffuseColor.rgb *= max(.28, 1. + stone.w);
        normal = normalize(mat3(viewMatrix) * (up + stone.xyz * .94));`);
  };
  return material;
}
