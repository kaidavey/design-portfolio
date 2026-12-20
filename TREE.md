# The hero ginkgo

A ginkgo stands on the left of the hero, over the live sky. It's grown in
Blender, drawn live in three.js, lit by the real sun for the visitor's place
and time, and changes with the season and the weather.

## The look

A playful, toy-like 3D style, like the illustrated 3D icons and dioramas in
current app design: simplified but true to the real thing, with real light
and shadow.

- **Shape:** a short trunk that forks into three main stems, with limbs that
  spread the crown out evenly. Leaves sit in open tiers of rosettes rather
  than a packed mass, so sky shows through.
- **Leaves:** a few thousand large, chunky fan leaves, modelled as real
  geometry (not cut-out pictures), so edges and shadows stay clean.
- **Materials:** smooth and matte, with soft colour gradients and no gritty
  texture. True colours, a little friendlier than life: fresh green, a
  buttery gold, a warm taupe trunk.
- **Shading:** each leaf is lit mostly as part of its cluster ("clump
  normals"), so clusters read as soft rounded masses with one clean turn
  from light to shade.
- **Light:** real sun direction and colour, with a slightly larger, softer
  key than the real sun and a warm bounce from the lawn into the shade.
- **Shadows:** contact-hardening soft shadows (PCSS): sharp where the trunk
  meets the ground, softer further from what casts them, and softer still
  under thin cloud.

## How it's built

The approach is the one archviz and film use: compute ahead of time what's
expensive and doesn't move, and draw live what does.

| Ahead of time (Blender, `tools/ginkgo`) | Live (three.js, `src/components/sky/tree`) |
| --- | --- |
| Trunk, branches and ~3,000 leaf positions | Sun direction, colour and strength |
| How much sky each leaf and bark point sees (soft shade inside the crown) | Soft, contact-hardening shadows (PCSS), sharper in sun, soft or gone under cloud |
| The soft darkening on the ground under the crown | Light through backlit leaves |
| | Season: leaf colour, leaf drop, the fallen carpet |
| | Wind sway, wet bark and grass, snow |

### 1. The model: `tools/ginkgo/`

- `grow.py` grows the tree in Blender. It has two styles:
  - `--style toy` (the default, the site's look): a forked trunk with a root
    flare; three main stems; alternating limbs and twigs that spread the
    crown evenly; and spur shoots with rosettes of 5–7 large leaves.
  - `--style natural`: the earlier realistic tree, with a central leader,
    ~34,000 leaves and dense spur clusters.
  - Either way it then bakes sky visibility by ray casting and exports a
    `.glb` plus a `.blend`.
- `pack.mjs` strips unused data and compresses the file for the web
  (meshopt): about 290 KB for the toy style.
- `preview.py` renders a quick Cycles image, to judge the shape without the
  site.
- `export.py` re-exports a `.blend` you've edited by hand.

Blender runs as a Python module (`bpy` from PyPI), so no Blender install is
needed to rebuild:

```bash
python3 -m venv .venv-blender
```

```bash
.venv-blender/bin/pip install -r tools/ginkgo/requirements.txt
```

```bash
PATH=.venv-blender/bin:$PATH npm run tree:build
```

`python3 tools/ginkgo/grow.py --seed 7` grows a different tree. The proportions
are in the `Shape` class at the top of `grow.py`.

**The contract with the runtime** is three objects. Anything that provides them
works, including a tree modelled by hand or in SpeedTree or The Grove:

- `Bark`: tube mesh with UVs. COLOR_0 = (sky visibility, sway weight, branch
  phase, 1).
- `LeafAnchors`: one triangle per leaf. Vertex 0 is the petiole base, 0→1
  runs along the leaf (its length is the leaf's size), and 0→2 points to its
  right. COLOR_0 = (sky visibility, sway weight, branch phase, random).
- `GroundAO`: a grid under the tree. COLOR_0.r = sky visibility.

### 2. Season: `src/lib/sky/season.js`

`ginkgoSeason(date, lat)` follows real ginkgo timing:
- leaves open mid April and are full by mid May;
- they turn gold through early November and drop within about two weeks;
- the gold carpet lasts a few weeks more.

It's set for 40° latitude. Warmer places run later in autumn (LA and Tokyo
peak late November to early December) and earlier in spring. The southern
hemisphere is half a year off.

### 3. Framing: `src/lib/sky/framing.js`

The view faces a fixed direction all day, 20° right of where the sun will set.
So the sun crosses the frame during the day and the shadow swings with it. The
sunset lands just left of centre, behind the tree.

The 3D sky and the tree share this file, so their horizons and sun directions
line up.

### 4. Drawing: `src/components/sky/tree/`

- `lighting.js` (pure, tested) turns the sun and SkyState into the scene's
  light:
  - sun colour from the air mass it passes through;
  - direct sun dimmed by cloud, fog, rain, and a blocked horizon at sunset
    (the same forecast the sky uses);
  - ambient light from the sky palette;
  - exposure that opens up at dusk;
  - haze, wetness, snow and wind.
- `shaders.js` patches three's standard materials, keeping its lighting and
  fog and adding wind, season colour, clump shading, light through leaves,
  the baked shade, and soft shadows. The soft shadows replace three's basic
  shadow lookup (`BasicShadowMap` gives the raw depth map they filter).
- `leafGeometry.js` builds the fan leaf: a stalk and a notched fan blade.
- `TreeEngine.js` builds the scene. `TreeLayer.jsx` is its React wrapper:
  - it animates only while there's wind;
  - it pauses in background tabs;
  - it removes the tree if WebGL fails.

## Trying it

| Address bar | Effect |
| --- | --- |
| `?tree=off` | No tree. |
| `?tree=low\|medium\|high` | Force a quality tier (low draws half the leaves, larger). |

The sky's options (`?weather=`, `?sky=`, `&still`) work as before (SKY.md).

## What needs your hands

The stylized look doesn't need scans or photo textures. What helps most:

1. **Colour picks.** Screenshots of the 3D illustrations whose colours you
   like best. I'll match the leaf, trunk and lawn colours to them.
2. **Reference for the shape.**
   - Photograph one real ginkgo you like, from a low angle, in morning and
     evening light.
   - In Blender, edit `tools/ginkgo/out/ginkgo.blend` toward it (open it,
     move or delete limbs).
   - Re-export with `export.py`, or send me the photos and I'll tune
     `Shape`.
3. **Judge it on a real GPU.** These renders are from a software renderer
   without antialiasing.

## Known limits

- Rain and snow fall behind the tree, not in front of it (they're drawn by
  the 2D sky layer).
- Backlit leaves at sunset glow less than in a photo. Raising it means a grade
  over the physical light, best tuned on a real screen.
- Devices without WebGL 2, or with data saving on, show no tree.
- Large hand edits in Blender keep the sky visibility baked where the leaves
  grew.
