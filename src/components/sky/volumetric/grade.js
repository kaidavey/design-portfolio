/**
 * How the volumetric sky is "photographed": exposure and colour grade.
 * Pure, so it can be tested without a GPU.
 *
 * The atmosphere model outputs physical light, which drops about tenfold by
 * sunset and a hundredfold in twilight. A camera (and the iOS weather
 * wallpaper) brightens to compensate, so dusk reads as colour, not mud.
 *
 * The 3D model can't see weather hundreds of kilometres away, so the sunset
 * forecast is applied here: with the sun low, a clear horizon toward it
 * makes the sky richer, and a blocked one greys and dims it.
 */

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/** Exposure by sun altitude: [altitude°, exposure], interpolated in log space. */
const EXPOSURE_CURVE = [
  [-12, 90],
  [-6, 50],
  [0, 20],
  [10, 10],
]

/** 0 with the sun high or long set, 1 around sunset, when the forecast matters. */
export function sunsetWeight(altitude) {
  if (altitude >= 15 || altitude <= -12) return 0
  if (altitude >= 0) return clamp01((15 - altitude) / 12)
  return clamp01((altitude + 12) / 6)
}

export function exposureFor(altitude, sky) {
  const curve = EXPOSURE_CURVE
  let base = curve[curve.length - 1][1]
  if (altitude <= curve[0][0]) base = curve[0][1]
  else {
    for (let i = 1; i < curve.length; i++) {
      const [a0, e0] = curve[i - 1]
      const [a1, e1] = curve[i]
      if (altitude <= a1) {
        const f = (altitude - a0) / (a1 - a0)
        base = Math.exp(Math.log(e0) + f * (Math.log(e1) - Math.log(e0)))
        break
      }
    }
  }
  // A blocked horizon puts the sky in shadow.
  const shade = 1 - sunsetWeight(altitude) * 0.4 * (1 - sky.sunset.clearHorizon)
  return base * shade
}

/** Saturation for HueSaturationEffect (-1 grey to 1 vivid). */
export function saturationFor(altitude, sky) {
  const w = sunsetWeight(altitude)
  const { score, clearHorizon } = sky.sunset
  return Math.max(-0.6, Math.min(0.45, 0.05 + w * (0.3 * score - 0.35 * (1 - clearHorizon))))
}
