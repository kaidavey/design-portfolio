/**
 * SkyState → settings for the volumetric renderer. Pure (no three.js), so
 * it can be tested without a GPU.
 *
 * Each cloud kind is a "look": how dense it is, how much the 3D noise carves
 * its shape, how its density is distributed by height, and which 2D field
 * places it across the sky:
 *   cells   — separate heaps (cumulus, altocumulus); `frequency` sets their size
 *   sheet   — a broad deck with soft thick and thin patches (stratus, -stratus)
 *   streaks — long strands drawn out by the upper wind (cirrus); its
 *             frequency must be a multiple of 4 for the texture to tile
 */

import { MAX_LAYERS } from '../../../lib/sky/state.js'

export const CHANNELS = ['r', 'g', 'b', 'a']
export const FIELD_STYLES = { cells: 0, sheet: 1, streaks: 2 }

const LOOKS = {
  cumulus: { densityScale: 0.2, shapeAmount: 1, shapeDetailAmount: 1, shapeAlteringBias: 0.35, coverageFilterWidth: 0.6, shadow: true, field: 'cells', frequency: 14 },
  cumulonimbus: { densityScale: 0.3, shapeAmount: 1, shapeDetailAmount: 1, shapeAlteringBias: 0.5, coverageFilterWidth: 0.6, shadow: true, field: 'cells', frequency: 5 },
  stratocumulus: { densityScale: 0.15, shapeAmount: 0.8, shapeDetailAmount: 0.8, shapeAlteringBias: 0.2, coverageFilterWidth: 0.5, shadow: true, field: 'cells', frequency: 16 },
  stratus: { densityScale: 0.08, shapeAmount: 0.3, shapeDetailAmount: 0.5, shapeAlteringBias: 0.1, coverageFilterWidth: 0.3, shadow: true, field: 'sheet', frequency: 6 },
  nimbostratus: { densityScale: 0.15, shapeAmount: 0.5, shapeDetailAmount: 0.6, shapeAlteringBias: 0.15, coverageFilterWidth: 0.3, shadow: true, field: 'sheet', frequency: 5 },
  altocumulus: { densityScale: 0.05, shapeAmount: 0.25, shapeDetailAmount: 1, shapeAlteringBias: 0.3, coverageFilterWidth: 0.6, shadow: false, field: 'cells', frequency: 48 },
  altostratus: { densityScale: 0.03, shapeAmount: 0.3, shapeDetailAmount: 0, shapeAlteringBias: 0.2, coverageFilterWidth: 0.4, shadow: false, field: 'sheet', frequency: 4 },
  cirrus: { densityScale: 0.003, shapeAmount: 0, shapeDetailAmount: 0, shapeAlteringBias: 0.35, coverageFilterWidth: 0.8, shadow: false, field: 'streaks', frequency: 48 },
  cirrostratus: { densityScale: 0.002, shapeAmount: 0, shapeDetailAmount: 0, shapeAlteringBias: 0.35, coverageFilterWidth: 0.4, shadow: false, field: 'sheet', frequency: 3 },
}

/** The narrowest coverageFilterWidth of any look; the engine's coverage factor must not exceed it. */
export const MIN_FILTER_WIDTH = Math.min(...Object.values(LOOKS).map((look) => look.coverageFilterWidth))

/** Every kind the state can name has a look. */
export const hasLook = (kind) => Object.hasOwn(LOOKS, kind)

/**
 * Measured share of the texture each field style covers for a requested
 * cover (scripts/calibrate-weather-field.cjs). Inverted below, so 40%
 * reported cover paints 40% of the sky.
 */
const COVER_CALIBRATION = {
  [FIELD_STYLES.cells]: [[0, 0], [0.1, 0.05], [0.25, 0.18], [0.4, 0.4], [0.55, 0.66], [0.7, 0.85], [0.85, 0.95], [1, 1]],
  [FIELD_STYLES.sheet]: [[0, 0], [0.1, 0.08], [0.25, 0.25], [0.4, 0.47], [0.55, 0.65], [0.7, 0.78], [0.85, 0.9], [1, 1]],
  [FIELD_STYLES.streaks]: [[0, 0], [0.1, 0.05], [0.25, 0.19], [0.4, 0.39], [0.55, 0.59], [0.7, 0.77], [0.85, 0.9], [1, 1]],
}

/** The cover to ask the field for so that it paints `target` of the sky. */
export function calibratedCover(style, target) {
  const table = COVER_CALIBRATION[style]
  const t = Math.min(1, Math.max(0, target))
  for (let i = 1; i < table.length; i++) {
    const [c0, m0] = table[i - 1]
    const [c1, m1] = table[i]
    if (t <= m1) return c0 + ((t - m0) / (m1 - m0 || 1)) * (c1 - c0)
  }
  return 1
}

/**
 * One entry per weather-texture channel (always four): the CloudLayer
 * options, and how to paint that channel's coverage field. Unused channels
 * get height 0, which turns the layer off.
 */
export function toVolumetricLayers(sky) {
  return CHANNELS.map((channel, i) => {
    const layer = sky.layers[i]
    if (!layer || i >= MAX_LAYERS) {
      return { channel, altitude: 0, height: 0, field: { style: FIELD_STYLES.sheet, frequency: 1, cover: 0 } }
    }
    // sanitizeSkyState only lets known kinds through.
    const { field, frequency, ...look } = LOOKS[layer.kind]
    return {
      channel,
      altitude: layer.base,
      height: layer.top - layer.base,
      ...look,
      field: { style: FIELD_STYLES[field], frequency, cover: calibratedCover(FIELD_STYLES[field], layer.cover) },
    }
  })
}

/**
 * The direction cirrus streaks run, snapped to one of eight lattice
 * directions so the weather texture still tiles seamlessly.
 */
export function streakDirection(fromDegrees) {
  const toward = (fromDegrees + 180) % 360
  const step = Math.round(toward / 45) % 8
  const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]]
  return DIRS[step]
}

/**
 * km/h → the drift of the weather texture, in texture units per second. One
 * texture tile spans ~100 km (a cube-sphere face is ~10,000 km, repeated
 * 100 times), so 1 m/s is 1e-5 tiles per second.
 */
export function windDrift({ speed, from }, scale = 1e-5) {
  const toward = ((from + 180) * Math.PI) / 180
  const metres = (speed / 3.6) * scale
  // East = +x, north = +y.
  return [Math.sin(toward) * metres, Math.cos(toward) * metres]
}
