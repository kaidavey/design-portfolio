/**
 * How good the next (or current) sunset or sunrise looks from here.
 *
 * The colour in a sunset is sunlight that has crossed a long stretch of air
 * near the horizon, lighting clouds from below. So three things decide it:
 *
 * - canvas: mid and high cloud overhead to catch the light. Some is
 *   best; none leaves a plain gradient, and a solid deck hides the sky.
 * - clearHorizon: no low cloud between here and the sun, a few hundred km
 *   toward it. A blocked horizon puts the canvas in shadow (a grey sunset).
 * - warmth: haze, smoke and dust push the light toward deep orange and red.
 *
 * `towardSun` holds the weather sampled at points along the sun's azimuth:
 * [{ distanceKm, low, mid }]. `aerosol` is { aod, dust } or null.
 */

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/**
 * Rewards some cloud and peaks around 50% cover; a full deck scores low.
 * Broken low cloud (cumulus) catches the light too, just less of the sky.
 */
function canvasScore(low, mid, high) {
  const c = Math.max(high, mid * 0.85, low < 0.7 ? low * 0.6 : 0)
  if (c <= 0.6) return clamp01(c / 0.6)
  return clamp01(1 - (c - 0.6) / 0.5)
}

/**
 * How open the horizon toward the sun is. Low cloud in the middle distance
 * (where the light reaching overhead cloud skims past) matters most; thick
 * mid cloud there counts too.
 */
function horizonOpenness(towardSun) {
  if (!towardSun?.length) return null
  let weight = 0
  let blocked = 0
  for (const p of towardSun) {
    const w = p.distanceKm >= 80 && p.distanceKm <= 300 ? 1 : 0.6
    blocked += w * Math.max(p.low ?? 0, (p.mid ?? 0) * 0.6)
    weight += w
  }
  return clamp01(1 - blocked / weight)
}

/** Aerosol optical depth: ~0.05 very clean, ~0.2 typical, >0.8 heavy smoke. */
function warmthFrom(aerosol) {
  if (!aerosol) return null
  const aod = Number.isFinite(aerosol.aod) ? aerosol.aod : 0.15
  const dust = Number.isFinite(aerosol.dust) ? aerosol.dust : 0
  return clamp01(aod / 0.5 + dust / 200)
}

export function forecastSunset({ cover = {}, towardSun = null, aerosol = null } = {}) {
  const low = cover.low ?? 0
  const canvas = canvasScore(low, cover.mid ?? 0, cover.high ?? 0)
  const clearHorizon = horizonOpenness(towardSun) ?? clamp01(1 - low)
  const warmth = warmthFrom(aerosol) ?? 0.3

  // A clear sky still makes a pleasant gradient: give it a floor.
  const lit = 0.3 + 0.7 * canvas * clearHorizon
  // A solid low deck overhead hides the show; heavy smoke dims it again.
  const seen = 1 - 0.85 * clamp01((low - 0.5) / 0.5)
  const haze = warmth > 0.8 ? 1 - (warmth - 0.8) : 1
  const score = clamp01(lit * seen * haze * (0.85 + 0.3 * warmth))

  return { score, canvas, clearHorizon, warmth }
}
