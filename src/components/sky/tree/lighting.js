/**
 * How the tree is lit, from the same inputs as the sky: the sun, the
 * SkyState and the view direction. Pure (no three.js), so it is tested
 * without a GPU. Colours are linear RGB.
 */
import { viewDirection } from '../../../lib/sky/framing.js'
import { skyAt } from '../../../lib/sky/palette.js'
import { bandCover } from '../../../lib/sky/state.js'
import { sunsetWeight } from '../volumetric/grade.js'

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linear = (rgb) => rgb.map(toLinear)
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f)
const scale = (a, k) => a.map((v) => v * k)

/** Zenith optical depth of clean air (Rayleigh) for red, green, blue. */
const RAYLEIGH = [0.043, 0.097, 0.24]
/** Direct sunlight at noon on a clear day, in the scene's units. */
const SUN_NOON = 3.2

/** Relative air mass toward the sun (Kasten & Young, 1989). */
export function airMass(altitude) {
  const h = Math.max(-1, altitude)
  return 1 / (Math.sin((h * Math.PI) / 180) + 0.50572 * (h + 6.07995) ** -1.6364)
}

/** The colour (max channel 1) and strength of direct sunlight above the clouds. */
export function sunlight(altitude, haze) {
  const m = airMass(altitude)
  const mie = 0.04 + 0.4 * haze
  const t = RAYLEIGH.map((r) => Math.exp(-(r + mie) * m))
  const peak = Math.max(...t)
  // The disc sinks below the horizon between +1° and -1° (with refraction).
  const above = smoothstep(-1, 1.5, altitude)
  return { color: scale(t, 1 / peak), intensity: SUN_NOON * luminance(t) * above }
}

/**
 * Share of direct sunlight that gets through the clouds, fog and rain to
 * the tree. Near sunset, the forecast cover toward the sun decides it.
 */
export function directShare(altitude, sky) {
  const low = bandCover(sky, 'low')
  const mid = bandCover(sky, 'mid')
  const high = bandCover(sky, 'high')
  const thick = 1 - (1 - low) * (1 - mid)
  let share = 1 - Math.min(0.97, 0.92 * smoothstep(0.3, 0.95, thick) + 0.25 * high)
  share *= 1 - 0.9 * sky.fog
  share *= 1 - 0.5 * sky.precipitation.intensity
  const w = sunsetWeight(altitude)
  share *= 1 - w * (1 - sky.sunset.clearHorizon)
  return clamp01(share)
}

/** Exposure: a camera opens up as the light fades, so dusk reads as colour. */
const EXPOSURE = [
  [-12, 6],
  [-6, 5],
  [0, 3.6],
  [5, 1.9],
  [12, 1],
]

export function exposureFor(altitude) {
  if (altitude <= EXPOSURE[0][0]) return EXPOSURE[0][1]
  for (let i = 1; i < EXPOSURE.length; i++) {
    const [a0, e0] = EXPOSURE[i - 1]
    const [a1, e1] = EXPOSURE[i]
    if (altitude <= a1) return e0 + ((altitude - a0) / (a1 - a0)) * (e1 - e0)
  }
  return EXPOSURE[EXPOSURE.length - 1][1]
}

/**
 * Everything the tree scene needs from the sky.
 * @param {{ sun: { altitude: number, azimuth: number }, facing: number, sky: object }} input
 */
export function treeLighting({ sun, facing, sky }) {
  const palette = skyAt(sun.altitude)
  const cover = 1 - (1 - bandCover(sky, 'low')) * (1 - bandCover(sky, 'mid'))
  const overcast = clamp01(cover * 1.1 + sky.fog)

  const direct = sunlight(sun.altitude, sky.haze)
  const share = directShare(sun.altitude, sky)

  // Skylight: the palette's sky, greyed by cloud. Overcast skies are
  // brighter all round than the blue sky alone, but have no sun.
  const skyBlue = linear(palette.rgb.mid)
  const grey = luminance(skyBlue)
  const skyColor = mix(skyBlue, [grey, grey, grey], overcast * 0.85)
  const daylight = palette.light
  const ambient = (0.06 + 1.7 * daylight) * (1 + 0.4 * overcast) * (1 - 0.35 * sky.precipitation.intensity)

  const visibility = Math.min(sky.visibility, 20000, sky.fog > 0 ? 20000 * (1 - sky.fog) + 150 : 20000)
  const horizon = linear(palette.rgb.bottom)

  const windSpeed = sky.wind.surface.speed
  const [wx, , wz] = viewDirection((sky.wind.surface.from + 180) % 360, 0, facing)

  const wet = sky.precipitation.type === 'rain' || sky.precipitation.type === 'drizzle' ? sky.precipitation.intensity : 0
  const snow = sky.precipitation.type === 'snow' ? 0.3 + 0.7 * sky.precipitation.intensity : 0

  // The sky behind is graded on its own; colours meant to match it (haze,
  // the distant treeline) are divided by this scene's exposure, so the
  // camera opening up at dusk doesn't light them up too.
  const exposure = exposureFor(sun.altitude)
  const fogColor = scale(mix(horizon, skyColor, 0.4), (0.6 + 0.4 * daylight) / exposure)

  return {
    sunDirection: viewDirection(sun.azimuth, Math.max(sun.altitude, -2), facing),
    sunColor: direct.color,
    sunIntensity: direct.intensity * share,
    // Shadows fade as the sun goes behind cloud and blur under thin cloud and
    // haze. sunSize is the light's apparent radius (tan): a touch larger than
    // the real sun even when clear, for the soft, friendly falloff of a
    // studio key light, and much larger once cloud scatters it.
    shadowIntensity: clamp01(share * 1.15),
    sunSize: 0.018 + 0.06 * (bandCover(sky, 'high') + sky.haze) + 0.14 * (1 - share),
    skyColor,
    // Sunlit lawn bounces a warm fill up into the shade, as in a studio set.
    groundColor: mix([0.07, 0.075, 0.045], scale(direct.color, 0.3), clamp01(share)),
    ambientIntensity: ambient,
    exposure,
    fogColor,
    // Exp2 fog that reaches ~95% at the visibility distance.
    fogDensity: 1.73 / visibility,
    // How quickly the ground thins into the horizon haze (metres).
    hazeDistance: Math.max(40, Math.min(450, visibility / 30)),
    // Distant trees: dark foliage lit like the scene, mostly lost in haze.
    treelineColor: scale(mix([0.025, 0.035, 0.02], skyColor, 0.15), (0.4 + 0.6 * daylight) / exposure),
    treelineHaze: clamp01(0.55 + 0.45 * (1 - visibility / 20000) + 0.4 * sky.haze),
    wetness: clamp01(Math.max(wet, sky.fog * 0.3)),
    snow,
    windStrength: Math.min(1.6, windSpeed / 35),
    windDirection: [wx, wz],
  }
}
