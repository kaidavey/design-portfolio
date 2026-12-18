/**
 * Weather presets for the `?weather=` test switch, in the same shape
 * /api/weather returns. Wind speed is km/h; direction is where it blows from.
 */
const BASE = { cloud: 0.05, rain: 0, snow: 0, fog: 0, storm: 0, windSpeed: 10, windDirection: 270 }

const PRESETS = {
  clear: { condition: 'clear' },
  'partly-cloudy': { condition: 'partly cloudy', cloud: 0.5 },
  cloudy: { condition: 'cloudy', cloud: 0.92, windSpeed: 18 },
  fog: { condition: 'fog', cloud: 0.6, fog: 0.85, windSpeed: 4 },
  drizzle: { condition: 'drizzle', cloud: 0.85, rain: 0.3 },
  rain: { condition: 'rain', cloud: 0.95, rain: 0.7, windSpeed: 20 },
  snow: { condition: 'snow', cloud: 0.92, snow: 0.7, windSpeed: 8 },
  storm: { condition: 'storm', cloud: 1, rain: 0.9, storm: 1, windSpeed: 35 },
}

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
