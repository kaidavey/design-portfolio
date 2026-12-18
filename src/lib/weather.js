/**
 * Weather presets for the `?weather=` test switch, in the same shape
 * /api/weather returns. Cover is 0-1 per height; wind speed is km/h and
 * direction is where it blows from.
 */
const BASE = {
  cloud: 0, low: 0, mid: 0, high: 0,
  rain: 0, snow: 0, fog: 0, storm: 0,
  windSpeed: 10, windDirection: 270,
}

const PRESETS = {
  clear: { condition: 'clear' },
  // High: thin ice-crystal streaks, and the milky veil they thicken into.
  cirrus: { condition: 'partly cloudy', cloud: 0.4, high: 0.55, windSpeed: 25 },
  cirrostratus: { condition: 'cloudy', cloud: 0.9, high: 0.95, mid: 0.1 },
  // Mid: rows of small puffs (a "mackerel sky"), and the grey sheet.
  altocumulus: { condition: 'partly cloudy', cloud: 0.55, mid: 0.6, high: 0.2 },
  altostratus: { condition: 'cloudy', cloud: 0.95, mid: 0.95 },
  // Low: fair-weather puffs, lumpy layers, and a flat grey deck.
  cumulus: { condition: 'partly cloudy', cloud: 0.4, low: 0.42, windSpeed: 14 },
  stratocumulus: { condition: 'cloudy', cloud: 0.75, low: 0.75, mid: 0.2 },
  stratus: { condition: 'cloudy', cloud: 1, low: 1, windSpeed: 8 },
  'partly-cloudy': { condition: 'partly cloudy', cloud: 0.5, low: 0.35, mid: 0.2, high: 0.35 },
  cloudy: { condition: 'cloudy', cloud: 0.92, low: 0.8, mid: 0.6, high: 0.4, windSpeed: 18 },
  fog: { condition: 'fog', cloud: 0.6, low: 0.6, fog: 0.85, windSpeed: 4 },
  drizzle: { condition: 'drizzle', cloud: 0.9, low: 0.9, rain: 0.3 },
  rain: { condition: 'rain', cloud: 1, low: 1, mid: 0.8, rain: 0.7, windSpeed: 20 },
  snow: { condition: 'snow', cloud: 0.95, low: 0.95, snow: 0.7, windSpeed: 8 },
  storm: { condition: 'storm', cloud: 1, low: 1, mid: 1, rain: 0.9, storm: 1, windSpeed: 35 },
}

export const PRESET_NAMES = Object.keys(PRESETS)

export function weatherOverride(name) {
  const preset = PRESETS[name]
  return preset ? { ...BASE, ...preset } : null
}

const WORDS = {
  'partly cloudy': 'partly cloudy',
  cloudy: 'cloudy',
  fog: 'foggy',
  drizzle: 'drizzling',
  rain: 'raining',
  snow: 'snowing',
  storm: 'stormy',
}

/** "golden hour", "raining", "golden hour and foggy" ... for the hero line. */
export function describeSky(phase, condition) {
  const word = WORDS[condition]
  if (!word) return phase
  if (phase === 'golden hour' || phase === 'blue hour' || phase === 'twilight') return `${phase} and ${word}`
  return word
}
