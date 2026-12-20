# Live sky

The home page hero is a simulation of the visitor's sky at that moment: the
clouds that are actually overhead, lit by the sun where it actually is, with
sunsets as vivid (or as dull) as the weather makes them.

## How it fits together

```
 Vercel geo headers ──► /api/geo ──► location ─┐
                                                ├─► ThemeContext ─► SkyBackground ─┬─► VolumetricSky (3D, lazy)
 Open-Meteo, METAR, ──► /api/sky ──► SkyState ──┘        (sun, theme)               └─► FlatSky (2D fallback)
 air quality
```

| Layer | Where | What it does |
| --- | --- | --- |
| Model | `src/lib/sky/` | Pure functions, no I/O, shared by server and browser. |
| Sources | `api/_sky/` | One adapter per data source: fetch and normalize. Server only. |
| Endpoint | `api/sky.js` | Validates input, builds the SkyState, sets caching. |
| Client state | `src/hooks/useSkyState.js`, `src/contexts/ThemeContext.jsx` | Fetches the SkyState, works out the sun, picks the theme. |
| Renderers | `src/components/sky/` | `capability.js` picks one; both read the same SkyState. |

### The SkyState contract

`src/lib/sky/state.js` defines it, and `sanitizeSkyState` is the one gate every
state passes through. It holds up to four typed cloud layers (kind, base, top,
cover), precipitation, storm, fog, haze, visibility, wind near the ground and
aloft, and a sunset forecast. The sun is not in it: the browser computes that
every tick from the time and location.

### Sensing the sky (`api/_sky/`)

All free, with no API keys. Fetched in parallel; any source can fail and the sky
just gets less specific (`build.js`).

- **Open-Meteo forecast**: cover by height (low/mid/high), humidity and height at
  eight pressure levels (where the cloud is), CAPE and lifted index (heaps vs
  sheets), dew point (cloud base), 250 hPa wind (cirrus direction).
- **METAR** (aviationweather.gov): the nearest airport's observed layers, storm
  (CB) and towering (TCU) clouds, visibility, present weather. Observation beats
  the model where it can see (below ~3.7 km).
- **Open-Meteo air quality**: aerosol optical depth and dust, which redden sunsets.
- **Toward the sun**: while the sun is near the horizon, low and mid cover at
  50–400 km along its azimuth. Low cloud there shades the sunset.

### Turning readings into clouds (`src/lib/sky/clouds.js`, `compose.js`, `sunset.js`)

- Low band: unstable air builds **cumulus** (deeper with more CAPE) and
  **cumulonimbus**; stable air spreads **stratocumulus** and, when low and solid,
  **stratus**; rain or snow under a deck makes **nimbostratus**.
- Mid band: **altocumulus**, becoming **altostratus** as it fills in.
- High band: **cirrus**, becoming **cirrostratus**.
- Sunset score: canvas (mid/high cloud to catch the light) × clear horizon
  toward the sun × warmth (aerosol), with a floor for clear skies.

### Drawing it

- **Volumetric** (`volumetric/`): precomputed atmospheric scattering and
  ray-marched clouds from `@takram/three-atmosphere` and `@takram/three-clouds`,
  using plain three.js (no React Three Fiber). Each layer sits at its real
  height. A GPU-generated weather texture places coverage from the measured
  cover, seeded per location. Every texture is generated in the browser, so
  nothing is downloaded beyond the code chunk (~215 KB gzipped, loaded only when
  used).
  - **Cover calibration**: the field's patterns don't cover exactly the share
    they're asked for, so `calibratedCover` (in `layers.js`) inverts a measured
    table: 40% cumulus paints 40% of the sky. If the field's GLSL changes,
    re-measure with `node scripts/calibrate-weather-field.cjs` against a
    running dev server (set `URL` if it isn't `http://localhost:5173`) and paste
    the printed tables in.
  - **Grade** (`grade.js`): auto-exposure by sun altitude, so dusk reads as
    colour rather than mud. Near sunset, the forecast tunes it: a clear
    horizon toward the sun adds saturation, and a blocked one greys and dims
    the sky, as the 3D scene can't see cloud hundreds of kilometres away.
- **Flat** (`flat/`): the CSS gradient plus the 2D WebGL weather shader. Used for
  rain, snow, storms and fog, on devices that can't run the volumetric sky, while
  it loads, and if it runs slowly (median frame over 55 ms). It also falls back
  on a lost GPU context or a failed chunk load.

### The tree

A ginkgo stands over the sky on the left, lit by the same sun and weather.
See TREE.md.

## Trying it

| Address bar | Effect |
| --- | --- |
| `?weather=<preset>` | A made-up sky, composed by the same rules as live data. Presets: `clear`, `cirrus`, `cirrostratus`, `altocumulus`, `altostratus`, `cumulus`, `stratocumulus`, `stratus`, `partly-cloudy`, `cloudy`, `fog`, `drizzle`, `rain`, `snow`, `storm`, `fiery-sunset`, `dull-sunset`. |
| `?sky=flat` / `?sky=volumetric` | Force a renderer (no speed check). |
| `&quality=low\|medium\|high` | Volumetric quality tier. |
| `&still` | Render until the clouds settle, then stop. |

Local dev: `DEV_GEO="34.07,-118.44,Los Angeles,America/Los_Angeles" npm run dev`
stands in for Vercel's geo headers, and `/api/sky` runs the real handler.

## Known limits and next steps

- The volumetric sky models a blocked horizon only as a grade (dimmer,
  greyer); sunlight still reaches the clouds. A fuller fix would shade the sun
  itself by the cover toward it.
- The 3D look has been checked under software rendering only; judge it on a
  real GPU.
- Rain, snow, lightning and fog are 2D only.
- Cloud heights are above the ellipsoid, not the ground, so high-elevation
  places show clouds slightly low.
- Regional sunset history (ERA5 climatology) isn't used: live readings measure
  what it would estimate. It could serve as a prior when sources are down.
- Satellite cloud products (GOES/Meteosat/Himawari) would beat METAR far from
  airports, but need a background job to process.
