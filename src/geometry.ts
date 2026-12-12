import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Point = [number, number, number];
const up = new THREE.Vector3(0, 1, 0);

// Combine the differently coloured parts of a rigid object into one draw call.
// All dimensions are metres, matching the imported truck and the physics world.
export class Parts {
  private pieces: THREE.BufferGeometry[] = [];
  private faces: number[] = [];
  private tints: number[] = [];

  triangles(vertices: number[], color: number) {
    const c = new THREE.Color(color);
    this.faces.push(...vertices);
    for (let i = 0; i < vertices.length; i += 3) this.tints.push(c.r, c.g, c.b);
  }

  add(shape: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.pieces.push(g.translate(x, y, z));
  }

  box(color: number, size: Point, center: Point, angle = 0) {
    this.add(new THREE.BoxGeometry(...size).rotateZ(angle), color, ...center);
  }

  oval(color: number, radii: Point, center: Point, segments = 10) {
    this.add(new THREE.SphereGeometry(1, segments, Math.ceil(segments * 0.6)).scale(...radii), color, ...center);
  }

  rod(color: number, a: Point, b: Point, radius: number, endRadius = radius, sides = 8) {
    const start = new THREE.Vector3(...a);
    const line = new THREE.Vector3(...b).sub(start);
    const g = new THREE.CylinderGeometry(endRadius, radius, line.length(), sides);
    start.addScaledVector(line, 0.5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, line.normalize()));
    this.add(g, color, start.x, start.y, start.z);
  }

  mesh(name: string, material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 })) {
    if (this.faces.length) {
      const sheet = new THREE.BufferGeometry();
      sheet.setAttribute('position', new THREE.Float32BufferAttribute(this.faces, 3));
      sheet.setAttribute('color', new THREE.Float32BufferAttribute(this.tints, 3));
      sheet.computeVertexNormals();
      this.pieces.push(sheet);
      this.faces = [];
      this.tints = [];
    }
    const combined = mergeGeometries(this.pieces);
    for (const piece of this.pieces) piece.dispose();
    this.pieces = [];
    const result = new THREE.Mesh(combined, material);
    result.name = name;
    result.castShadow = result.receiveShadow = true;
    return result;
  }
}
