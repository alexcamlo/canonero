import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import type { createTruck } from './truck';
import { createWebGPUMirrors } from './webgpuMirrors';

it('refreshes all three mirrors on cabin entry and restores render state even if drawing fails', () => {
  const stock = new THREE.MeshStandardMaterial({ name: 'mirror-glass' });
  const left = new THREE.Mesh(new THREE.PlaneGeometry(), stock);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(), stock);
  const visualBody = new THREE.Group().add(left, right);
  const sprung = new THREE.Group().add(visualBody);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  const scene = new THREE.Scene().add(sprung, sun);
  const previous = new THREE.RenderTarget(1, 1);
  let bound = previous;
  const setRenderTarget = vi.fn((target: THREE.RenderTarget, _face = 0, _mip = 0) => { bound = target; });
  const render = vi.fn(() => {
    expect(visualBody.visible).toBe(false);
    expect(bound.width).toBe(384);
    expect(bound.height).toBe(120);
    expect(left.material).toHaveProperty('colorNode');
    expect(right.material).toHaveProperty('colorNode');
    expect(sun.shadow.autoUpdate).toBe(true);
  });
  const renderer = { getRenderTarget: () => bound, getActiveCubeFace: () => 1,
    getActiveMipmapLevel: () => 2, setRenderTarget, render };
  const mirrors = createWebGPUMirrors({ visualBody, sprung } as ReturnType<typeof createTruck>,
    scene, renderer as unknown as WebGPURenderer);
  const center = visualBody.getObjectByName('rear-view') as THREE.Mesh<THREE.PlaneGeometry>;
  const { position, uv } = center.geometry.attributes;
  for (let vertex = 0; vertex < position.count; vertex++) {
    expect(uv.getY(vertex)).toBe(position.getY(vertex) > 0 ? 0 : 1);
  }

  mirrors(true, 0, 20);
  expect(center.visible).toBe(true);
  mirrors(true, 25, 20);
  expect(render).toHaveBeenCalledTimes(1);
  mirrors(false, 26, 20);
  expect(center.visible).toBe(false);
  expect(left.material).toBe(stock);
  expect(right.material).toBe(stock);
  expect(render).toHaveBeenCalledTimes(1);

  sun.shadow.needsUpdate = true;
  render.mockImplementationOnce(() => {
    expect(sun.shadow.autoUpdate).toBe(false);
    expect(sun.shadow.needsUpdate).toBe(false);
    throw new Error('render failed');
  });
  expect(() => mirrors(true, 27, 20)).toThrow('render failed');
  expect(render).toHaveBeenCalledTimes(2);
  expect(visualBody.visible).toBe(true);
  expect(setRenderTarget).toHaveBeenLastCalledWith(previous, 1, 2);
  expect(sun.shadow.autoUpdate).toBe(true);
  expect(sun.shadow.needsUpdate).toBe(true);
});
