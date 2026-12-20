import * as THREE from 'three';

// Reuse the body panels for their complex arches and roof, but omit small trim
// and wheel details. The cylinders follow the actual wheel and spare transforms.
export function addTruckShadows(body: THREE.Group, wheels: THREE.Group[]) {
  // The regular pass writes neither colour nor depth; Three's shadow pass uses
  // its own depth material. Keeping these as children also preserves visibility.
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  // The detailed floor used to block light entering through the glazing. Keep a
  // fitted lower-cabin volume so those rays cannot leave holes in the sand.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.6, 1.4), material);
  floor.name = 'floor-shadow';
  floor.position.set(-0.25, 1.04, 0);
  body.add(floor);
  const geometry = new THREE.CylinderGeometry(0.45, 0.45, 0.28, 12).rotateX(Math.PI / 2);
  const spare = body.getObjectByName('spare');
  if (!spare) throw new Error('Truck model is missing spare');
  for (const parent of [...wheels.map((wheel) => wheel.children[0]), spare]) {
    const proxy = new THREE.Mesh(geometry, material);
    proxy.name = 'tyre-shadow';
    parent.add(proxy);
  }
  configureTruckShadows(body);
  wheels.forEach(configureTruckShadows);
}

// Apply again after details are fitted: Parts.mesh casts by default, including
// interior and suspension details that do not contribute to the silhouette.
export function configureTruckShadows(root: THREE.Object3D) {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const bodyPanel = (node.parent?.name === 'body' || node.parent?.name === 'hood_scoop') &&
      node.material instanceof THREE.MeshStandardMaterial &&
      (node.material.name === 'body-paint' || node.material.name === 'black-trim');
    node.castShadow = bodyPanel || ['tyre-shadow', 'floor-shadow', 'expedition-equipment',
      'traction-board', 'spare-wheel-straps'].includes(node.name);
  });
}
