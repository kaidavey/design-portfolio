import { bandCover } from '../../../lib/sky/state.js'

/**
 * The 2D renderer draws one blend per band rather than typed layers, so it
 * takes a SkyState flattened to the numbers its shader reads.
 */
export function toFlatWeather(sky) {
  const falling = sky.precipitation.type
  return {
    low: bandCover(sky, 'low'),
    mid: bandCover(sky, 'mid'),
    high: bandCover(sky, 'high'),
    rain: falling === 'rain' || falling === 'drizzle' ? sky.precipitation.intensity : 0,
    snow: falling === 'snow' ? sky.precipitation.intensity : 0,
    fog: sky.fog,
    storm: sky.storm,
    windSpeed: sky.wind.surface.speed,
    windDirection: sky.wind.surface.from,
    sunset: sky.sunset.score,
    horizon: sky.sunset.clearHorizon,
    warmth: sky.sunset.warmth,
  }
}
