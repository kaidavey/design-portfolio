"""
Re-exports a hand-edited tree: opens a .blend that has Bark, LeafAnchors and
GroundAO objects (see grow.py for what each holds) and writes a .glb.

    python tools/ginkgo/export.py my-ginkgo.blend tools/ginkgo/out/ginkgo.glb
    node tools/ginkgo/pack.mjs tools/ginkgo/out/ginkgo.glb public/tree/ginkgo.glb

Moved leaves and branches keep the sky visibility baked where they grew,
so big edits will look slightly off in the shade.
"""

import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).parent))
from grow import export  # noqa: E402

if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    blend, out = argv
    bpy.ops.wm.open_mainfile(filepath=blend)
    for name in ("Bark", "LeafAnchors", "GroundAO"):
        if name not in bpy.data.objects:
            sys.exit(f"missing object {name!r}")
    export(Path(out))
    print(f"[ginkgo] wrote {out}")
