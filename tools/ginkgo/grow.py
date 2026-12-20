"""
Grows a ginkgo in Blender and exports it for the hero (public/tree/ginkgo.glb).

Run headless (no Blender install needed, see tools/ginkgo/README.md):

    python tools/ginkgo/grow.py            # writes the .glb and a .blend
    python tools/ginkgo/grow.py --seed 7   # another tree

The .blend is for hand edits: open it in Blender, sculpt or delete branches,
then export the same three objects (Bark, LeafAnchors, GroundAO) with
tools/ginkgo/export.py. The runtime only relies on those object names and
the attributes described below, so a hand-made tree works too.

What it models (ginkgo biloba, a mature open-grown tree ~11 m):
  * a straight central leader with a root flare;
  * long shoots: irregular, ascending primary branches, longer low down;
  * short shoots ("spurs") along older wood, each with a cluster of 3-7 fan
    leaves on long petioles, which is where almost all ginkgo leaves grow.

Exported objects (Blender is Z-up; the glTF exporter converts to Y-up):
  * Bark: tubes for trunk and branches. COLOR_0 = (sky visibility,
    sway weight, branch phase, 1).
  * LeafAnchors: one triangle per leaf. Vertex 0 is the petiole base, 0->1
    runs along the leaf (petiole to tip, its length is the leaf's size), 0->2
    points to the leaf's right. COLOR_0 = (sky visibility, sway weight,
    branch phase, random).
  * GroundAO: a grid under the tree. COLOR_0.r = sky visibility, the soft
    darkening under the canopy that shadow maps don't give.
"""

import argparse
import math
import random
import sys
from dataclasses import dataclass, field
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
UP = Vector((0, 0, 1))


@dataclass
class Shape:
    """Botanical proportions. Metres and degrees."""

    height: float = 11.0
    trunk_radius: float = 0.23
    crown_start: float = 2.4  # lowest primary branch
    primaries: int = 30
    primary_length: tuple = (4.6, 2.0)  # at the bottom, at the top of the crown
    primary_angle: tuple = (76.0, 32.0)  # from vertical, bottom to top
    upturn: float = 0.07  # how strongly long shoots bend upward, per step
    secondary_spacing: tuple = (0.22, 0.45)
    secondary_angle: tuple = (35.0, 65.0)
    tertiary_spacing: tuple = (0.16, 0.32)
    spur_spacing: tuple = (0.05, 0.09)
    leaves_per_spur: tuple = (4, 8)
    leaf_size: tuple = (0.10, 0.14)  # petiole + blade length
    step: float = 0.2


@dataclass
class ToyShape(Shape):
    """
    The hero's style: a short, chunky trunk forking into three stems that
    spread evenly, leaves gathered in airy rosettes with sky between them,
    each leaf oversized so its fan shape reads at a glance. Simplified, but
    still unmistakably a ginkgo.
    """

    trunk_height: float = 2.6
    trunk_radius: float = 0.27
    stems: int = 3
    stem_length: tuple = (5.0, 6.0)
    stem_tilt: tuple = (30.0, 42.0)  # from vertical
    secondaries_per_stem: tuple = (6, 8)
    secondary_length: tuple = (1.8, 3.2)
    tertiaries: tuple = (3, 5)
    spur_spacing: tuple = (0.19, 0.27)
    leaves_per_spur: tuple = (5, 7)
    leaf_size: tuple = (0.3, 0.38)
    step: float = 0.15
    upturn: float = 0.05


@dataclass
class Branch:
    points: list  # Vector
    radii: list
    order: int
    sway: list  # per point
    phase: float
    children: list = field(default_factory=list)

    @property
    def length(self):
        return sum((b - a).length for a, b in zip(self.points, self.points[1:]))


def lerp(a, b, t):
    return a + (b - a) * t


def perpendicular(v):
    other = Vector((1, 0, 0)) if abs(v.x) < 0.9 else Vector((0, 1, 0))
    return v.cross(other).normalized()


def rotate(v, axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 3, axis) @ v


class Grower:
    def __init__(self, seed, shape):
        self.rng = random.Random(seed)
        self.shape = shape

    def uniform(self, pair):
        return self.rng.uniform(*pair)

    def jitter(self, amount):
        r = self.rng
        return Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))) * amount

    def walk(self, start, direction, length, radius, tip_radius, order, upturn, sway0, phase):
        """A shoot as a polyline that bends toward the light and wanders a little."""
        s = self.shape
        steps = max(2, round(length / s.step))
        step = length / steps
        points, radii, sway = [start.copy()], [radius], [sway0]
        d = direction.normalized()
        p = start.copy()
        for i in range(1, steps + 1):
            t = i / steps
            # Long, heavy limbs sag a little near the base before the tips turn up.
            sag = -0.035 * (1 - t) * min(1.0, length / 3.0)
            d = (d + UP * (upturn * t + sag) + self.jitter(0.07)).normalized()
            p = p + d * step
            points.append(p.copy())
            radii.append(lerp(radius, tip_radius, t ** 0.85))
            sway.append(min(1.0, sway0 + (1 - sway0) * (i * step) / 4.0))
        return Branch(points, radii, order, sway, phase)

    def grow(self):
        s, rng = self.shape, self.rng
        trunk = self.walk(Vector((0, 0, 0)), UP, s.height, s.trunk_radius, 0.02, 0, 0.0, 0.0, 0.0)
        # The leader stays near-vertical: pull the wander back toward the axis.
        for i, p in enumerate(trunk.points):
            p.x *= 0.25
            p.y *= 0.25
            trunk.sway[i] = 0.05 * (p.z / s.height) ** 2
        # Root flare.
        for i, p in enumerate(trunk.points):
            trunk.radii[i] *= 1 + 0.7 * math.exp(-p.z / 0.3)

        golden = 137.5
        azimuth = rng.uniform(0, 360)
        for k in range(s.primaries):
            t = (k + rng.uniform(-0.3, 0.3)) / (s.primaries - 1)
            t = min(1, max(0, t))
            z = lerp(s.crown_start, s.height * 0.93, t)
            azimuth += golden + rng.uniform(-25, 25)
            tilt = lerp(*s.primary_angle, t) + rng.uniform(-8, 8)
            length = lerp(*s.primary_length, t ** 0.8) * rng.uniform(0.75, 1.15)
            if rng.random() < 0.12:  # ginkgo crowns are irregular: a few short limbs
                length *= 0.5
            i = self.index_at_height(trunk, z)
            base = trunk.points[i]
            direction = rotate(UP, rotate(Vector((1, 0, 0)), UP, azimuth), tilt)
            radius = min(trunk.radii[i] * 0.55, 0.035 + 0.03 * length)
            primary = self.walk(base, direction, length, radius, 0.012, 1, s.upturn, 0.05, rng.random())
            trunk.children.append(primary)
            self.grow_secondaries(primary)
        return trunk

    def grow_toy(self):
        """Trunk, a three-way fork, and evenly spread limbs (ToyShape)."""
        s, rng = self.shape, self.rng
        trunk = self.walk(Vector((0, 0, 0)), UP, s.trunk_height, s.trunk_radius, s.trunk_radius * 0.8, 0, 0.0, 0.0, 0.0)
        for i, p in enumerate(trunk.points):
            p.x *= 0.15
            p.y *= 0.15
            trunk.sway[i] = 0.0
            trunk.radii[i] = s.trunk_radius * (1 + 0.45 * math.exp(-p.z / 0.25))
        top = trunk.points[-1]
        start = rng.uniform(0, 360)
        for k in range(s.stems):
            azimuth = start + k * 360 / s.stems + rng.uniform(-18, 18)
            tilt = self.uniform(s.stem_tilt)
            direction = rotate(UP, rotate(Vector((1, 0, 0)), UP, azimuth), tilt)
            length = self.uniform(s.stem_length)
            stem = self.walk(top - UP * 0.15, direction, length, s.trunk_radius * 0.62, 0.035, 1, s.upturn * 0.4, 0.05, rng.random())
            trunk.children.append(stem)
            # Limbs alternate up the stem, leaning out and up, shorter toward the tip.
            count = rng.randint(*s.secondaries_per_stem)
            for j in range(count):
                t = 0.28 + 0.62 * (j + rng.uniform(-0.2, 0.2)) / max(1, count - 1)
                i, _ = self.at_distance(stem, stem.length * t)
                pd = (stem.points[min(i + 1, len(stem.points) - 1)] - stem.points[max(i - 1, 0)]).normalized()
                roll = azimuth + (90 if j % 2 else -90) + rng.uniform(-35, 35)
                side = rotate(Vector((1, 0, 0)), UP, roll)
                direction = (pd * 0.35 + side * 0.9 + UP * rng.uniform(0.0, 0.3)).normalized()
                limb_len = lerp(s.secondary_length[1], s.secondary_length[0], t) * rng.uniform(0.85, 1.1)
                limb = self.walk(stem.points[i], direction, limb_len, min(stem.radii[i] * 0.55, 0.07), 0.018, 2,
                                 s.upturn, stem.sway[i], stem.phase + rng.uniform(-0.1, 0.1))
                stem.children.append(limb)
                for q in range(rng.randint(*s.tertiaries)):
                    tt = 0.35 + 0.5 * (q + rng.random() * 0.5) / max(1, s.tertiaries[1])
                    ii, _ = self.at_distance(limb, limb.length * tt)
                    ld = (limb.points[min(ii + 1, len(limb.points) - 1)] - limb.points[max(ii - 1, 0)]).normalized()
                    lat = ld.cross(UP)
                    lat = perpendicular(ld) if lat.length < 1e-3 else lat.normalized()
                    twig_dir = (ld + lat * (1 if q % 2 else -1) * rng.uniform(0.6, 1.0) + UP * rng.uniform(0.2, 0.5)).normalized()
                    limb.children.append(self.walk(limb.points[ii], twig_dir, rng.uniform(0.5, 1.0),
                                                   min(limb.radii[ii] * 0.6, 0.03), 0.012, 3, s.upturn,
                                                   limb.sway[ii], limb.phase + rng.uniform(-0.05, 0.05)))
        return trunk

    def rosettes(self, root):
        """Leaf rosettes on spurs along the outer wood, and at every tip (ToyShape)."""
        s, rng = self.shape, self.rng
        spurs, leaves = [], []
        for branch in iterate(root):
            if branch.order == 0:
                continue
            total = branch.length
            along = total * (0.6 if branch.order == 1 else 0.3)
            while along < total * 0.97:
                i, _ = self.at_distance(branch, along)
                pd = (branch.points[min(i + 1, len(branch.points) - 1)] - branch.points[max(i - 1, 0)]).normalized()
                out = (rotate(perpendicular(pd), pd, rng.uniform(0, 360)) + UP * 1.2).normalized()
                tip = branch.points[i] + out * 0.04
                spurs.append((branch.points[i], tip, branch.sway[i], branch.phase))
                leaves += self.rosette(tip, out, rng.randint(*s.leaves_per_spur), branch.sway[i], branch.phase)
                along += self.uniform(s.spur_spacing)
            end = branch.points[-1]
            leaves += self.rosette(end, (end - branch.points[-2]).normalized(), rng.randint(4, 6), branch.sway[-1], branch.phase)
        return spurs, leaves

    def rosette(self, base, axis, count, sway, phase):
        """Leaves fanned evenly around the spur, tilted out, blades facing up."""
        rng = self.rng
        radial0 = perpendicular(axis)
        start = rng.uniform(0, 360)
        out = []
        for k in range(count):
            radial = rotate(radial0, axis, start + k * 360 / count + rng.uniform(-14, 14))
            tilt = math.radians(rng.uniform(55, 80))
            along = (axis * math.cos(tilt) + radial * math.sin(tilt) - UP * rng.uniform(0.05, 0.25)).normalized()
            facing = (axis * 0.6 + UP * 0.8 - along * 0.3 + self.jitter(0.12)).normalized()
            right = along.cross(facing)
            right = perpendicular(along) if right.length < 1e-3 else right.normalized()
            out.append({
                "base": base,
                "along": along,
                "right": right,
                "size": self.uniform(self.shape.leaf_size),
                "sway": min(1.0, sway + 0.1),
                "phase": phase,
                "rand": rng.random(),
            })
        return out

    def index_at_height(self, branch, z):
        return min(range(len(branch.points)), key=lambda i: abs(branch.points[i].z - z))

    def grow_secondaries(self, parent):
        s, rng = self.shape, self.rng
        total = parent.length
        along = total * rng.uniform(0.2, 0.3)
        side = 1
        while along < total * 0.92:
            i, frac = self.at_distance(parent, along)
            base = parent.points[i]
            pd = (parent.points[min(i + 1, len(parent.points) - 1)] - parent.points[max(i - 1, 0)]).normalized()
            # Alternate left and right, mostly in the horizontal plane.
            # Alternate sides, rolled at random around the shoot, favouring up.
            lateral = pd.cross(UP)
            if lateral.length < 1e-3:
                lateral = perpendicular(pd)
            lateral = rotate(lateral.normalized() * side, pd, rng.uniform(-70, 70))
            angle = self.uniform(s.secondary_angle)
            direction = (pd * math.cos(math.radians(angle)) + lateral * math.sin(math.radians(angle)))
            direction = (direction + UP * rng.uniform(0.1, 0.5)).normalized()
            remaining = total - along
            length = min(2.4, remaining * 0.65 * rng.uniform(0.5, 1.2))
            if length > 0.2:
                radius = min(parent.radii[i] * 0.6, 0.012 + 0.012 * length)
                child = self.walk(base, direction, length, radius, 0.006, 2, s.upturn * 0.7,
                                  parent.sway[i], parent.phase + rng.uniform(-0.08, 0.08))
                parent.children.append(child)
                if length > 0.45:
                    self.grow_tertiaries(child)
            side = -side
            along += self.uniform(s.secondary_spacing)

    def grow_tertiaries(self, parent):
        s, rng = self.shape, self.rng
        total = parent.length
        along = total * 0.25
        side = 1
        while along < total * 0.9:
            i, _ = self.at_distance(parent, along)
            pd = (parent.points[min(i + 1, len(parent.points) - 1)] - parent.points[max(i - 1, 0)]).normalized()
            lateral = perpendicular(pd) if abs(pd.z) > 0.95 else pd.cross(UP).normalized()
            direction = (pd + lateral * side * rng.uniform(0.6, 1.1) + UP * rng.uniform(0, 0.3)).normalized()
            length = rng.uniform(0.15, 0.6)
            child = self.walk(parent.points[i], direction, length, min(parent.radii[i] * 0.6, 0.008), 0.004, 3,
                              s.upturn * 0.5, parent.sway[i], parent.phase + rng.uniform(-0.05, 0.05))
            parent.children.append(child)
            side = -side
            along += self.uniform(s.tertiary_spacing)

    @staticmethod
    def at_distance(branch, distance):
        acc = 0.0
        for i in range(1, len(branch.points)):
            seg = (branch.points[i] - branch.points[i - 1]).length
            if acc + seg >= distance:
                return i, (distance - acc) / seg
            acc += seg
        return len(branch.points) - 1, 1.0

    def spurs_and_leaves(self, root):
        """Short shoots along branches of order >= 1, each with a leaf cluster."""
        s, rng = self.shape, self.rng
        spurs, leaves = [], []
        for branch in iterate(root):
            if branch.order == 0:
                continue
            total = branch.length
            start = total * (0.15 if branch.order == 1 else 0.05)
            along = start
            while along < total:
                i, _ = self.at_distance(branch, along)
                p = branch.points[i]
                pd = (branch.points[min(i + 1, len(branch.points) - 1)] - branch.points[max(i - 1, 0)]).normalized()
                # Spurs stick out sideways and upward from the shoot.
                out = rotate(perpendicular(pd), pd, rng.uniform(0, 360))
                out = (out + UP * 0.8).normalized()
                tip = p + out * rng.uniform(0.015, 0.04)
                spurs.append((p, tip, branch.sway[i], branch.phase))
                for _ in range(rng.randint(*s.leaves_per_spur)):
                    leaves.append(self.leaf(tip, out, branch.sway[i], branch.phase))
                along += self.uniform(s.spur_spacing)
            # The current year's growth at each tip carries single leaves.
            tip = branch.points[-1]
            for _ in range(rng.randint(2, 4)):
                leaves.append(self.leaf(tip, (branch.points[-1] - branch.points[-2]).normalized(),
                                        branch.sway[-1], branch.phase))
        return spurs, leaves

    def leaf(self, base, spur_dir, sway, phase):
        """A leaf fans out from the spur on its petiole; the blade faces mostly up and out."""
        rng = self.rng
        along = (spur_dir + self.jitter(0.6)).normalized()
        # Petioles droop under the blade's weight.
        along = (along - UP * rng.uniform(0.1, 0.6)).normalized()
        facing = (UP * 1.2 + spur_dir * 0.5 + self.jitter(0.45)).normalized()
        right = along.cross(facing)
        if right.length < 1e-3:
            right = perpendicular(along)
        right.normalize()
        size = self.uniform(self.shape.leaf_size)
        return {
            "base": base,
            "along": along,
            "right": right,
            "size": size,
            "sway": min(1.0, sway + 0.1),
            "phase": phase,
            "rand": rng.random(),
        }


def iterate(branch):
    yield branch
    for child in branch.children:
        yield from iterate(child)


# --- Meshes ---------------------------------------------------------------

SIDES = {0: 16, 1: 8, 2: 6, 3: 4}
# The toy style is seen up close and has few limbs: rounder tubes.
SMOOTH_SIDES = {0: 24, 1: 16, 2: 10, 3: 8}


def tube(branch, verts, faces, uvs, attrs, sides_by_order=SIDES):
    """Sweeps a ring along the branch with parallel-transported frames."""
    sides = sides_by_order[branch.order]
    pts = branch.points
    # Start slightly inside the parent so joints don't show a gap.
    first = pts[0] - (pts[1] - pts[0]).normalized() * branch.radii[0] * 0.8
    pts = [first] + pts[1:]
    tangent = (pts[1] - pts[0]).normalized()
    normal = perpendicular(tangent)
    start = len(verts)
    v_len = 0.0
    rings = []
    for i, p in enumerate(pts):
        if i > 0:
            v_len += (p - pts[i - 1]).length
            new_t = (pts[min(i + 1, len(pts) - 1)] - pts[i - 1]).normalized()
            axis = tangent.cross(new_t)
            if axis.length > 1e-6:
                angle = math.asin(min(1.0, axis.length))
                normal = rotate(normal, axis.normalized(), math.degrees(angle))
            tangent = new_t
        binormal = tangent.cross(normal)
        r = branch.radii[i]
        ring = []
        for k in range(sides + 1):  # duplicate seam for clean UVs
            a = 2 * math.pi * k / sides
            offset = normal * math.cos(a) + binormal * math.sin(a)
            ring.append(len(verts))
            verts.append(p + offset * r)
            # Bark tiles every ~40 cm, around and along.
            uvs.append((k / sides * max(1, round(2 * math.pi * r / 0.4)), v_len / 0.4))
            attrs.append((branch.sway[i], branch.phase))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            faces.append((a[k], a[k + 1], b[k + 1], b[k]))
    # Cap the tip.
    tip = len(verts)
    verts.append(pts[-1] + tangent * branch.radii[-1])
    uvs.append((0.5, v_len / 0.4))
    attrs.append((branch.sway[-1], branch.phase))
    last = rings[-1]
    for k in range(sides):
        faces.append((last[k], last[k + 1], tip))
    return start


def make_mesh(name, verts, faces, uvs=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    if uvs is not None:
        uv_layer = mesh.uv_layers.new(name="UVMap")
        for loop in mesh.loops:
            uv_layer.data[loop.index].uv = uvs[loop.vertex_index]
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def set_colors(obj, colors):
    mesh = obj.data
    attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
    for i, c in enumerate(colors):
        attr.data[i].color = c
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = 0


# --- Baked sky visibility --------------------------------------------------


def hemisphere(n, rng):
    """Cosine-weighted directions about +Z."""
    out = []
    for i in range(n):
        u = (i + rng.random()) / n
        v = rng.random()
        r = math.sqrt(u)
        a = 2 * math.pi * v
        out.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - u)))))
    return out


def visibility(tree, origin, around, dirs, skip=0.03):
    """Share of the sky seen from a point, with rays cosine-weighted about `around`."""
    basis = around.to_track_quat("Z", "Y").to_matrix()
    seen = 0.0
    for d in dirs:
        w = basis @ d
        if w.z < 0:
            seen += 0.25  # light bounced off the ground
            continue
        hit = tree.ray_cast(origin + w * skip, w, 30.0)
        if hit[0] is None:
            seen += 1
    return seen / len(dirs)


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=3)
    parser.add_argument("--style", choices=["toy", "natural"], default="toy")
    parser.add_argument("--rays", type=int, default=40)
    parser.add_argument("--out", default=str(ROOT / "tools/ginkgo/out/ginkgo.glb"))
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    toy = args.style == "toy"
    grower = Grower(args.seed, ToyShape() if toy else Shape())
    trunk = grower.grow_toy() if toy else grower.grow()
    spurs, leaves = grower.rosettes(trunk) if toy else grower.spurs_and_leaves(trunk)

    verts, faces, uvs, attrs = [], [], [], []
    for branch in iterate(trunk):
        tube(branch, verts, faces, uvs, attrs, SMOOTH_SIDES if toy else SIDES)
    # Spurs (1-4 cm) are hidden by their leaves at this scale; they only
    # place the leaf clusters, so they get no geometry.
    bark = make_mesh("Bark", verts, faces, uvs)
    bark.data.shade_smooth()

    # Leaf anchors, plus leaf-sized quads for the occlusion bake.
    a_verts, a_faces, occ_verts, occ_faces = [], [], [], []
    for leaf in leaves:
        b, al, ri, sz = leaf["base"], leaf["along"], leaf["right"], leaf["size"]
        i = len(a_verts)
        a_verts += [b, b + al * sz, b + ri * sz]
        a_faces.append((i, i + 1, i + 2))
        # The blade: the outer ~60% of the card, about as wide as it is long.
        j = len(occ_verts)
        c0 = b + al * sz * 0.4
        c1 = b + al * sz
        w = ri * sz * 0.35
        occ_verts += [c0 - w, c0 + w, c1 + w, c1 - w]
        occ_faces.append((j, j + 1, j + 2, j + 3))
    anchors = make_mesh("LeafAnchors", a_verts, a_faces)

    print(f"[ginkgo] {len(leaves)} leaves, {len(spurs)} spurs, {len(faces)} bark faces", flush=True)

    # Occluders: bark and leaf blades.
    tree = BVHTree.FromPolygons(
        [tuple(v) for v in verts] + [tuple(v) for v in occ_verts],
        faces + [tuple(k + len(verts) for k in f) for f in occ_faces],
        all_triangles=False,
    )
    rng = random.Random(args.seed)
    dirs = hemisphere(args.rays, rng)

    bark.data.update()
    bark_colors = []
    for v, (sway, phase) in zip(bark.data.vertices, attrs):
        n = (v.normal + UP * 0.6).normalized()
        sky = visibility(tree, v.co + v.normal * 0.005, n, dirs[: max(8, args.rays // 2)])
        bark_colors.append((sky, sway, phase, 1.0))
    set_colors(bark, bark_colors)

    leaf_colors = []
    for leaf in leaves:
        center = leaf["base"] + leaf["along"] * leaf["size"] * 0.7
        sky = visibility(tree, center, UP, dirs, skip=0.02)
        c = (sky, leaf["sway"], leaf["phase"], leaf["rand"])
        leaf_colors += [c, c, c]
    set_colors(anchors, leaf_colors)

    # Ground: sky visibility on a grid under and around the tree.
    size, n = 18.0, 72
    g_verts, g_faces, g_colors = [], [], []
    for yi in range(n + 1):
        for xi in range(n + 1):
            p = Vector(((xi / n - 0.5) * size, (yi / n - 0.5) * size, 0.0))
            g_verts.append(p)
            g_colors.append((visibility(tree, p + UP * 0.02, UP, dirs), 0.0, 0.0, 1.0))
    for yi in range(n):
        for xi in range(n):
            a = yi * (n + 1) + xi
            g_faces.append((a, a + 1, a + n + 2, a + n + 1))
    ground = make_mesh("GroundAO", g_verts, g_faces)
    set_colors(ground, g_colors)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out.with_suffix(".blend")))
    export(out)
    print(f"[ginkgo] wrote {out}", flush=True)


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv)
