import * as THREE from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, PhysicalLightingModel, type NodeMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import type { GroundMaps } from './rocks';
import { adaptMaterials, previewKind } from './webgpu';

const patched = <T extends THREE.Material>(material: T) => Object.assign(material, { onBeforeCompile: () => {} });

function tracksGeometry() {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['born', 1], ['groove', 2], ['across', 3], ['depth', 2]] as const) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3), size));
  }
  return geometry;
}

function groundMaps() {
  const tex = () => ({ value: new THREE.Texture() });
  return {
    minerals: tex(), grains: tex(), terrainLight: tex(), rockShade: tex(),
    lightGrid: { value: new THREE.Vector3() }, daylight: { value: new THREE.Vector2() }, rockGrid: { value: new THREE.Vector3() },
    vehiclePose: { value: new THREE.Vector4() }, patches: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
  } as unknown as GroundMaps;
}

describe('WebGPU preview materials', () => {
  it('leaves stock and node materials alone', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    expect(previewKind(mesh, mesh.material)).toBe('stock');
    expect(previewKind(mesh, new MeshBasicNodeMaterial())).toBe('node');
    expect(previewKind(mesh, patched(new THREE.MeshStandardMaterial()))).toBe('stock');
  });

  it('hides GLSL point sprites and ports the camp glow with its uniforms', () => {
    const scene = new THREE.Scene();
    const dust = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial());
    const glow = { value: 0 };
    const halo = new THREE.Mesh(new THREE.CircleGeometry(), new THREE.ShaderMaterial({ uniforms: { glow } }));
    scene.add(dust, halo);
    adaptMaterials(scene, uniform(0), groundMaps());
    expect(dust.material.visible).toBe(false);
    expect((halo.material as unknown as NodeMaterial).isNodeMaterial).toBe(true);
    expect(halo.material.uniforms.glow).toBe(glow); // scenery's tick keeps writing here
  });

  it('adds the fade node to the horizon silhouette only', () => {
    const horizon = new THREE.Mesh(new THREE.BufferGeometry(), patched(new THREE.MeshBasicMaterial({ transparent: true })));
    const terrain = new THREE.Mesh(new THREE.BufferGeometry(), patched(new THREE.MeshStandardMaterial()));
    adaptMaterials(new THREE.Scene().add(horizon, terrain), uniform(0), groundMaps());
    expect(horizon.material).toHaveProperty('opacityNode');
    expect(terrain.material).not.toHaveProperty('opacityNode');
    expect(terrain.material.visible).toBe(true);
  });

  it('draws tyre tracks as faded, sand-lit impressions', () => {
    const source = patched(new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
    }));
    const tracks = new THREE.Mesh(tracksGeometry(), source);
    expect(previewKind(tracks, source)).toBe('tracks');
    adaptMaterials(new THREE.Scene().add(tracks), uniform(0), groundMaps());
    const material = tracks.material as unknown as MeshStandardNodeMaterial;
    expect(material).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(material).toMatchObject({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffsetFactor: -1 });
    expect(material.opacityNode && material.colorNode && material.normalNode).toBeTruthy();
    expect(material.setupLightingModel()).toBeInstanceOf(PhysicalLightingModel);
  });

  it('reuses one TSL sand material for newly streamed terrain chunks', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('surfaceType', new THREE.BufferAttribute(new Float32Array(4), 4));
    const source = patched(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    const a = new THREE.Mesh(geometry, source);
    const b = new THREE.Mesh(geometry, source);
    const done = new WeakMap<THREE.Material, THREE.Material>();
    const clock = uniform(0);
    expect(previewKind(a, source)).toBe('terrain');

    const maps = groundMaps();
    adaptMaterials(a, clock, maps, done);
    adaptMaterials(b, clock, maps, done);
    const sand = a.material as unknown as MeshStandardNodeMaterial;
    expect(sand).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(b.material).toBe(sand);
    expect(sand.vertexColors).toBe(true);
    expect(sand.colorNode).toBeTruthy();
    expect(sand.normalNode).toBeTruthy();
    expect(sand.setupLightingModel()).toBeInstanceOf(PhysicalLightingModel);
  });
});
