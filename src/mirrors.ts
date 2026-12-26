import * as THREE from 'three';
import type { createTruck } from './truck';

export type Truck = ReturnType<typeof createTruck>;

export function addRearMirror(truck: Truck, image: THREE.Texture) {
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.211, 0.059).rotateY(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: image, color: 0xe7ebeb, fog: false }));
  mirror.name = 'rear-view';
  mirror.position.set(0.357, truck.racing ? 1.636 : 1.782, 0);
  const uv = mirror.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 0.96 - uv.getX(i) * 0.92);
  truck.visualBody.add(mirror);
  return mirror;
}

// One wide camera supplies all three mirrors. The side glass samples the edges.
export function createRearPass(truck: Truck, draw: (view: THREE.PerspectiveCamera, first: boolean) => void) {
  const view = new THREE.PerspectiveCamera(36, 3.2, 0.14, 1000);
  const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.109, Math.PI / 2, 0, 'YXZ'));
  let next = 0;
  let first = true;
  return (inside: boolean, now: number, fps: number) => {
    if (!inside) { next = 0; return; }
    if (now < next) return;
    next = now + 1000 / fps;
    const body = truck.visualBody;
    body.localToWorld(view.position.set(-2.914, 1.705, 0));
    truck.sprung.getWorldQuaternion(view.quaternion).multiply(back);
    const visible = body.visible;
    try {
      body.visible = false;
      draw(view, first);
      first = false;
    } finally {
      body.visible = visible;
    }
  };
}

export function createMirrors(truck: Truck, scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(384, 120, { type: THREE.HalfFloatType });
  const mirror = addRearMirror(truck, target.texture);
  const active = { value: false };
  truck.visualBody.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.material.name !== 'mirror-glass') return;
    const material = node.material as THREE.MeshStandardMaterial;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { rear: { value: target.texture }, driving: active });
      shader.vertexShader = 'varying vec3 vMirror;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vMirror = position;
      `);
      shader.fragmentShader = 'varying vec3 vMirror; uniform bool driving; uniform sampler2D rear;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (driving) {
          float u = (vMirror.z < 0.0 ? 0.83 : 0.17) - (vMirror.z - sign(vMirror.z) * 0.954) * 1.62;
          float v = (vMirror.y - 1.468) * 4.65 + 0.48;
          outgoingLight = texture2D(rear, clamp(vec2(u, v), 0.001, 0.999)).rgb * 0.9;
        }
        #include <opaque_fragment>
      `);
    };
  });

  const rear = createRearPass(truck, (view, first) => {
    const previous = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    try {
      // A drive can resume directly in the cabin, before the main camera has
      // allocated the depth texture needed by shadow samplers.
      renderer.shadowMap.autoUpdate = first && shadows;
      renderer.setRenderTarget(target);
      renderer.render(scene, view);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = shadows;
    }
  });
  return (inside: boolean, now: number, fps: number) => {
    active.value = mirror.visible = inside;
    rear(inside, now, fps);
  };
}
