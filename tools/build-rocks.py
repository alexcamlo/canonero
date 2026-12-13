"""Rebuild the instanced stone kit with Blender 5 in an empty background scene.

blender --background --factory-startup --python-exit-code 1 --python tools/build-rocks.py
"""

from math import exp, sqrt
from pathlib import Path

import bpy
from mathutils import Vector, noise


# Radius, blockiness, and the fault planes that split each parent rock.
PROFILES = {
    "slab": ((1.14, 0.94, 0.85), 4.1, [
        (0.12, -0.07, 1, 0.76), (-0.09, -1, 0.34, 0.76),
        (0.91, 0.3, 0.58, 0.87), (-0.85, 0.61, 0.44, 0.92)]),
    "wedge": ((1.08, 0.97, 1.16), 3.2, [
        (-0.67, -0.12, 1, 0.62), (0.9, 0.19, 0.22, 0.78),
        (-0.33, 1, 0.57, 0.81), (0.51, -0.77, 0.63, 0.79)]),
    "knuckle": ((0.95, 1.09, 1.03), 2.45, [
        (0.79, 0.6, 0.29, 0.78), (-0.73, 0.14, 0.8, 0.85),
        (0.35, -0.59, 0.71, 0.88)]),
    "block": ((0.99, 0.94, 1.08), 4.6, [
        (-0.26, 0.02, 1, 0.88), (0.77, 0.5, 0.32, 0.82),
        (-0.26, -0.96, 0.14, 0.84), (-0.89, 0.45, 0.44, 0.9),
        (0.88, -0.75, 0.29, 0.98)]),
}


def sculpt(name, index):
    radii, power, cuts = PROFILES[name]
    planes = [Vector(c[:3]).normalized() / c[3] for c in cuts]
    offset = Vector((11.3 * index, -4.4, 7.7 * index))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6, calc_uvs=False)
    obj = bpy.context.object
    mesh = obj.data
    tint = mesh.color_attributes.new(name="Weathering", type="BYTE_COLOR", domain="POINT")
    for v in mesh.vertices:
        ray = v.co.normalized()
        field = sum(abs(a / b) ** power for a, b in zip(ray, radii)) ** (1 / power)
        for plane in planes:
            # A rounded intersection leaves a worn edge along each fracture.
            d = plane.dot(ray)
            field = (field + d + sqrt((field - d) ** 2 + 0.003)) / 2
        p = ray / field
        q = p + offset
        grain = noise.noise(q * 2.3)
        bed = p.z + 0.13 * p.x + 0.07 * grain
        seam = exp(-((bed - 0.33 - index * 0.076) / 0.047) ** 2)
        split = abs(noise.noise(q * 1.55))
        chip = noise.noise(q * 7.3)
        wear = 0.095 * grain + 0.031 * chip + 0.012 * noise.noise(q * 18)
        wear -= 0.064 * seam * (0.72 + grain) + 0.058 * exp(-18 * split)
        v.co = p * (1 + wear)
        # Bake shadow in cracks and at the buried foot, leaving light direction to the game.
        value = 0.84 + 0.19 * grain + 0.09 * chip - 0.23 * seam - 0.26 * exp(-22 * split)
        value *= min(1, max(0.32, 0.52 + 0.87 * bed))
        tint.data[v.index].color = (value, value * (0.98 + chip * 0.08), value * (0.94 + grain * 0.12), 1)
    mesh.update()
    bpy.ops.object.shade_smooth()
    return obj


def simplify(obj, name, triangles):
    obj.name = obj.data.name = name
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new(name="Preserve silhouette", type="DECIMATE")
    modifier.ratio = triangles / len(obj.data.polygons)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


if not bpy.app.background:
    raise RuntimeError("Run as a background job in a new Blender process")
bpy.ops.wm.read_factory_settings(use_empty=True)
for i, profile in enumerate(PROFILES):
    near = sculpt(profile, i)
    simplify(near, profile + "_near", 1024)
    far = near.copy()
    far.data = near.data.copy()
    bpy.context.collection.objects.link(far)
    simplify(far, profile + "_far", 64)

output = Path(__file__).resolve().parents[1] / "public/models/desert-rocks.glb"
bpy.ops.export_scene.gltf(
    filepath=str(output), export_format="GLB", export_materials="NONE",
    export_vertex_color="ACTIVE", export_animations=False, export_yup=True,
)
