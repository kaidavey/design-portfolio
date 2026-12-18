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
