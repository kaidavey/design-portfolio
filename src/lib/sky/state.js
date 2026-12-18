/**
 * SkyState: everything the renderers need to draw one place's sky at one
 * moment, apart from the sun (which the client works out itself, every
 * frame, from the time and location).
 *
 * The server builds it (api/sky.js), presets build it for testing
 * (presets.js), and both renderers read it. `sanitizeSkyState` is the single
 * gate every state passes through, so a renderer can trust what it gets.
 *
 * Units: heights in metres above ground, cover and intensities 0–1, wind
 * speed in km/h with the direction it blows *from* in degrees.
 */

export const SKY_STATE_VERSION = 1

/**
 * Every cloud kind the simulator knows, with the band it lives in and a
 * typical depth used when the data can't say how thick it is.
 */
export const CLOUD_KINDS = {
  // Low
  cumulus: { band: 'low', depth: 900 },
  cumulonimbus: { band: 'low', depth: 9000 },
  stratocumulus: { band: 'low', depth: 500 },
  stratus: { band: 'low', depth: 300 },
  nimbostratus: { band: 'low', depth: 2500 },
  // Mid
  altocumulus: { band: 'mid', depth: 700 },
  altostratus: { band: 'mid', depth: 1200 },
  // High
  cirrus: { band: 'high', depth: 600 },
  cirrostratus: { band: 'high', depth: 1000 },
}

/** Where each band starts, in metres above ground (WMO étages, mid-latitude). */
export const BANDS = { low: 0, mid: 2000, high: 6000 }

export const bandOf = (height) => (height >= BANDS.high ? 'high' : height >= BANDS.mid ? 'mid' : 'low')

export const PRECIP_TYPES = ['none', 'drizzle', 'rain', 'snow']

/** The renderers draw at most this many cloud layers. */
export const MAX_LAYERS = 4

export const CLEAR_SKY = Object.freeze({
  version: SKY_STATE_VERSION,
  condition: 'clear',
  layers: [],
  precipitation: { type: 'none', intensity: 0 },
  storm: 0,
  fog: 0,
  haze: 0.15,
  visibility: 20000,
  wind: { surface: { speed: 8, from: 270 }, aloft: { speed: 40, from: 270 } },
  sunset: { score: 0.4, canvas: 0, clearHorizon: 1, warmth: 0.3 },
  sources: [],
})

const clamp01 = (v, fallback = 0) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback)
const clampRange = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback)
const angle = (v, fallback) => (Number.isFinite(v) ? ((v % 360) + 360) % 360 : fallback)

function sanitizeWind(w, fallback) {
  return { speed: clampRange(w?.speed, 0, 400, fallback.speed), from: angle(w?.from, fallback.from) }
}

function sanitizeLayer(layer) {
  const kind = CLOUD_KINDS[layer?.kind]
  if (!kind) return null
  const cover = clamp01(layer.cover)
  if (cover <= 0) return null
  const base = clampRange(layer.base, 0, 15000, kind.band === 'high' ? 8000 : kind.band === 'mid' ? 3500 : 800)
  const top = clampRange(layer.top, base + 50, 18000, base + kind.depth)
  return { kind: layer.kind, cover, base, top }
}

/** Returns a complete, in-range SkyState whatever it is given. */
export function sanitizeSkyState(raw) {
  if (!raw || typeof raw !== 'object') return structuredClone(CLEAR_SKY)

  const layers = (Array.isArray(raw.layers) ? raw.layers : [])
    .map(sanitizeLayer)
    .filter(Boolean)
    .sort((a, b) => b.cover - a.cover)
    .slice(0, MAX_LAYERS)
    .sort((a, b) => a.base - b.base)

  const precipType = PRECIP_TYPES.includes(raw.precipitation?.type) ? raw.precipitation.type : 'none'
  const sunset = raw.sunset ?? {}

  return {
    version: SKY_STATE_VERSION,
    condition: typeof raw.condition === 'string' ? raw.condition : CLEAR_SKY.condition,
    layers,
    precipitation: {
      type: precipType,
      intensity: precipType === 'none' ? 0 : clamp01(raw.precipitation?.intensity),
    },
    storm: clamp01(raw.storm),
    fog: clamp01(raw.fog),
    haze: clamp01(raw.haze, CLEAR_SKY.haze),
    visibility: clampRange(raw.visibility, 0, 100000, CLEAR_SKY.visibility),
    wind: {
      surface: sanitizeWind(raw.wind?.surface, CLEAR_SKY.wind.surface),
      aloft: sanitizeWind(raw.wind?.aloft, CLEAR_SKY.wind.aloft),
    },
    sunset: {
      score: clamp01(sunset.score, CLEAR_SKY.sunset.score),
      canvas: clamp01(sunset.canvas),
      clearHorizon: clamp01(sunset.clearHorizon, 1),
      warmth: clamp01(sunset.warmth, CLEAR_SKY.sunset.warmth),
    },
    sources: Array.isArray(raw.sources) ? raw.sources.filter((s) => typeof s === 'string') : [],
  }
}

/** The most cover any layer in `band` has (0 when there is none). */
export function bandCover(state, band) {
  return state.layers.reduce(
    (max, layer) => (CLOUD_KINDS[layer.kind].band === band ? Math.max(max, layer.cover) : max),
    0
  )
}

/** Fraction of sky hidden, treating layers as independent. */
export function totalCover(state) {
  return 1 - state.layers.reduce((clear, layer) => clear * (1 - layer.cover), 1)
}
