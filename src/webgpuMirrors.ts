import * as THREE from 'three';
import { positionLocal, texture, vec2 } from 'three/tsl';
import { MeshBasicNodeMaterial, type WebGPURenderer } from 'three/webgpu';
import { addRearMirror, createRearPass, type Truck } from './mirrors';

export function createWebGPUMirrors(truck: Truck, scene: THREE.Scene, renderer: WebGPURenderer) {
  const target = new THREE.RenderTarget(384, 120, { type: THREE.HalfFloatType });
  const mirror = addRearMirror(truck, target.texture);
  // WebGPU render targets have a top-left origin. The mirror UVs start at the bottom.
  const uv = mirror.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const glass: { mesh: THREE.Mesh; stock: THREE.Material; driving: THREE.Material }[] = [];
  truck.visualBody.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material) || node.material.name !== 'mirror-glass') return;
    const stock = node.material;
    const driving = new MeshBasicNodeMaterial({ fog: false, side: stock.side });
    const { y, z } = positionLocal;
    const negative = z.lessThan(0);
    const u = negative.select(0.83, 0.17).sub(z.sub(negative.select(-0.954, 0.954)).mul(1.62));
    const v = y.sub(1.468).mul(4.65).add(0.48);
    driving.colorNode = texture(target.texture, vec2(u, v.oneMinus()).clamp(0.001, 0.999)).rgb.mul(0.9);
    glass.push({ mesh: node, stock, driving });
  });

  // The sun is the only shadow caster. On cabin resume the first rear pass can
  // initialize its map. Subsequent rear passes reuse the main camera's map.
  const sun = scene.children.find((child): child is THREE.DirectionalLight =>
    child instanceof THREE.DirectionalLight && child.castShadow);
  const rear = createRearPass(truck, (view, first) => {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const shadow = first ? undefined : sun?.shadow;
    const autoUpdate = shadow?.autoUpdate ?? false;
    const needsUpdate = shadow?.needsUpdate ?? false;
    try {
      if (shadow) shadow.autoUpdate = shadow.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, view);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      if (shadow) {
        shadow.autoUpdate = autoUpdate;
        shadow.needsUpdate = needsUpdate;
      }
    }
  });

  mirror.visible = false;
  return (inside: boolean, now: number, fps: number) => {
    if (mirror.visible !== inside) {
      mirror.visible = inside;
      for (const { mesh, stock, driving } of glass) mesh.material = inside ? driving : stock;
    }
    rear(inside, now, fps);
  };
}
