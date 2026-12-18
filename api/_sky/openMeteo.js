/**
 * Open-Meteo (free, no key, non-commercial use): the weather model at the
 * visitor's point, and cloud cover at points toward the sun.
 * https://open-meteo.com/en/docs
 */

import { fetchJson } from './http.js'

const FORECAST = 'https://api.open-meteo.com/v1/forecast'

const CURRENT = [
  'weather_code',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'precipitation',
  'temperature_2m',
  'dew_point_2m',
  'visibility',
  'wind_speed_10m',
  'wind_direction_10m',
]

// Upper-air levels: humidity says where the cloud is, wind where it goes.
export const LEVELS = [850, 700, 600, 500, 400, 300, 250, 200]

const HOURLY = [
  'cape',
  'lifted_index',
  'wind_speed_250hPa',
  'wind_direction_250hPa',
  ...LEVELS.flatMap((p) => [`relative_humidity_${p}hPa`, `geopotential_height_${p}hPa`]),
]

const pct = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : undefined)

/** Index of the hourly slot closest to `now`. */
function nearestHour(times, now) {
  let best = -1
  let bestGap = Infinity
  times?.forEach((t, i) => {
    const gap = Math.abs(Date.parse(`${t}Z`) - now)
    if (gap < bestGap) {
      best = i
      bestGap = gap
    }
  })
  return best
}

/** Raw forecast JSON → the `model` reading composeSky expects. */
export function normalizeForecast(json, now = Date.now()) {
  const c = json?.current
  if (!c) return null
  const h = json.hourly ?? {}
  const i = nearestHour(h.time, now)
  const at = (name) => (i >= 0 ? h[name]?.[i] : undefined)
  const elevation = Number.isFinite(json.elevation) ? json.elevation : 0

  return {
    weatherCode: c.weather_code,
    cover: { low: pct(c.cloud_cover_low), mid: pct(c.cloud_cover_mid), high: pct(c.cloud_cover_high) },
    precipitation: c.precipitation,
    temperature: c.temperature_2m,
    dewPoint: c.dew_point_2m,
    visibility: c.visibility,
    cape: at('cape'),
    liftedIndex: at('lifted_index'),
    // Geopotential height is above sea level; clouds are placed above ground.
    levels: LEVELS.map((pressure) => ({
      pressure,
      height: at(`geopotential_height_${pressure}hPa`) - elevation,
      rh: at(`relative_humidity_${pressure}hPa`),
    })).filter((l) => Number.isFinite(l.height) && Number.isFinite(l.rh)),
    wind: {
      surface: { speed: c.wind_speed_10m, from: c.wind_direction_10m },
      aloft: { speed: at('wind_speed_250hPa'), from: at('wind_direction_250hPa') },
    },
  }
}

export async function fetchModel(lat, lon, { fetch, now = Date.now() } = {}) {
  const url = new URL(FORECAST)
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('longitude', String(lon))
  url.searchParams.set('current', CURRENT.join(','))
  url.searchParams.set('hourly', HOURLY.join(','))
  url.searchParams.set('past_hours', '1')
  url.searchParams.set('forecast_hours', '2')
  url.searchParams.set('timezone', 'GMT')
  return normalizeForecast(await fetchJson(url, { fetch }), now)
}

/**
 * Low and mid cover at several points in one request (Open-Meteo returns an
 * array when given lists of coordinates). `points` are [{ lat, lon, distanceKm }].
 */
export async function fetchHorizon(points, { fetch } = {}) {
  const url = new URL(FORECAST)
  url.searchParams.set('latitude', points.map((p) => p.lat.toFixed(2)).join(','))
  url.searchParams.set('longitude', points.map((p) => p.lon.toFixed(2)).join(','))
  url.searchParams.set('current', 'cloud_cover_low,cloud_cover_mid')
  const json = await fetchJson(url, { fetch })
  return normalizeHorizon(json, points)
}

export function normalizeHorizon(json, points) {
  const list = Array.isArray(json) ? json : [json]
  return points
    .map((p, i) => ({
      distanceKm: p.distanceKm,
      low: pct(list[i]?.current?.cloud_cover_low),
      mid: pct(list[i]?.current?.cloud_cover_mid),
    }))
    .filter((p) => p.low !== undefined)
}
