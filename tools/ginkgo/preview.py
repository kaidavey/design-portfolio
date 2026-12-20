"""
Renders a quick Cycles preview of the grown tree, to judge its shape without
the site. Leaves are drawn as flat fan shapes.

    python tools/ginkgo/preview.py tools/ginkgo/out/ginkgo.blend out.png [--season autumn|summer]
"""

import math
import sys

import bpy
from mathutils import Vector


def fan(base, along, right, size, steps=7):
    """A ginkgo leaf outline: a petiole, then a fan with a notch at the top."""
    pts = [base + along * size * 0.38]
    for i in range(steps + 1):
        a = math.radians(-65 + 130 * i / steps)
        r = size * 0.62 * (0.82 if i == steps // 2 or i == steps // 2 + 1 else 1)
        pts.append(base + along * size * 0.38 + (along * math.cos(a) + right * math.sin(a)) * r)
    return pts


def material(name, color, rough=0.6, translucent=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    if translucent:
        bsdf.inputs["Subsurface Weight"].default_value = 0.0
        bsdf.inputs["Transmission Weight"].default_value = translucent
    return m


def main(argv):
    blend, out = argv[0], argv[1]
    season = argv[argv.index("--season") + 1] if "--season" in argv else "autumn"
    bpy.ops.wm.open_mainfile(filepath=blend)
    anchors = bpy.data.objects["LeafAnchors"].data
    verts, faces = [], []
    for poly in anchors.polygons:
        a, b, c = (anchors.vertices[i].co for i in poly.vertices)
        along, right, size = (b - a).normalized(), (c - a).normalized(), (b - a).length
        pts = fan(a, along, right, size)
        start = len(verts)
        verts += pts
        faces.append(tuple(range(start, start + len(pts))))
    mesh = bpy.data.meshes.new("Leaves")
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    leaves = bpy.data.objects.new("Leaves", mesh)
    bpy.context.collection.objects.link(leaves)
    color = (0.85, 0.55, 0.02) if season == "autumn" else (0.18, 0.38, 0.06)
    leaves.data.materials.append(material("Leaf", color, 0.5, 0.25))
    bpy.data.objects["Bark"].data.materials.append(material("Bark", (0.09, 0.08, 0.07), 0.9))
    bpy.data.objects["LeafAnchors"].hide_render = True
    ground = bpy.data.objects["GroundAO"]
    ground.data.materials.append(material("Ground", (0.12, 0.13, 0.08), 0.95))
    ground.scale = (3, 3, 1)

    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 4
    sun.angle = math.radians(1.5)
    sun_obj = bpy.data.objects.new("Sun", sun)
    sun_obj.rotation_euler = (math.radians(55), 0, math.radians(-40))
    bpy.context.collection.objects.link(sun_obj)

    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.35, 0.5, 0.75, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
    bpy.context.scene.world = world

    cam = bpy.data.cameras.new("Cam")
    cam.lens = 28
    cam_obj = bpy.data.objects.new("Cam", cam)
    cam_obj.location = (0, -17, 1.6)
    cam_obj.rotation_euler = (math.radians(95), 0, 0)
    bpy.context.collection.objects.link(cam_obj)

    scene = bpy.context.scene
    scene.camera = cam_obj
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.render.resolution_x, scene.render.resolution_y = 720, 720
    scene.view_settings.view_transform = "AgX"
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv)
