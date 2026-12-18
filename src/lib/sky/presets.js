/**
 * Test skies for the `?weather=` switch. Each one is a set of *readings*,
 * not a picture: it goes through composeSky like live data does, so a preset
 * shows exactly what the simulator would draw for that weather.
 */

import { composeSky } from './compose.js'

const STABLE = { cape: 0, liftedIndex: 6, temperature: 18, dewPoint: 10 }
const calm = { surface: { speed: 8, from: 270 }, aloft: { speed: 40, from: 270 } }
const breezy = { surface: { speed: 22, from: 250 }, aloft: { speed: 120, from: 260 } }

const clearHorizon = [100, 200, 300].map((distanceKm) => ({ distanceKm, low: 0, mid: 0 }))
const blockedHorizon = [100, 200, 300].map((distanceKm) => ({ distanceKm, low: 0.95, mid: 0.4 }))

const model = (cover, extra = {}) => ({ ...STABLE, cover: { low: 0, mid: 0, high: 0, ...cover }, wind: calm, visibility: 20000, ...extra })

const PRESETS = {
  clear: { model: model({}) },
  // High: ice-crystal streaks, and the milky veil they thicken into.
  cirrus: { model: model({ high: 0.5 }, { wind: breezy }) },
  cirrostratus: { model: model({ high: 0.95, mid: 0.1 }) },
  // Mid: rows of small puffs (a mackerel sky), and the grey sheet.
  altocumulus: { model: model({ mid: 0.6, high: 0.2 }) },
  altostratus: { model: model({ mid: 0.95 }) },
  // Low: fair-weather heaps in unstable air, lumpy layers and a flat deck in stable air.
  cumulus: { model: model({ low: 0.4 }, { cape: 700, liftedIndex: -1.5, temperature: 26, dewPoint: 14 }) },
  stratocumulus: { model: model({ low: 0.75, mid: 0.2 }, { temperature: 15, dewPoint: 10 }) },
  stratus: { model: model({ low: 1 }, { temperature: 12, dewPoint: 11 }) },
  'partly-cloudy': { model: model({ low: 0.35, mid: 0.2, high: 0.35 }, { cape: 300 }) },
  cloudy: { model: model({ low: 0.8, mid: 0.6, high: 0.4 }, { wind: breezy }) },
  fog: { model: model({ low: 0.6 }, { weatherCode: 45, visibility: 300, temperature: 11, dewPoint: 11 }) },
  drizzle: { model: model({ low: 0.9 }, { weatherCode: 53, temperature: 13, dewPoint: 12 }) },
  rain: { model: model({ low: 1, mid: 0.8 }, { weatherCode: 63, wind: breezy }) },
  snow: { model: model({ low: 0.95 }, { weatherCode: 73, temperature: -2, dewPoint: -3 }) },
  storm: { model: model({ low: 0.7, mid: 0.9 }, { weatherCode: 95, cape: 2200, liftedIndex: -6, wind: breezy }) },
  // Sunsets: the same canvas of high cloud, lit or shadowed by the horizon.
  'fiery-sunset': { model: model({ mid: 0.3, high: 0.5 }), towardSun: clearHorizon, aerosol: { aod: 0.3, dust: 10 } },
  'dull-sunset': { model: model({ mid: 0.3, high: 0.5 }), towardSun: blockedHorizon, aerosol: { aod: 0.1, dust: 0 } },
}

export const PRESET_NAMES = Object.keys(PRESETS)

/** The SkyState for a preset name, or null if there is no such preset. */
export function presetSky(name) {
  const readings = Object.hasOwn(PRESETS, name ?? '') ? PRESETS[name] : null
  return readings ? composeSky(readings) : null
}
