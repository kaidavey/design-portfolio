/**
 * GET /api/weather?lat=..&lon=.. — current conditions from Open-Meteo (free,
 * no key), boiled down to the few numbers the sky shader needs. Callers round
 * the coordinates to one decimal (about 10 km), which keeps the location
 * coarse and lets Vercel's cache share one answer between nearby visitors.
 */

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast'

const CURRENT_FIELDS = [
  'weather_code',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'precipitation',
  'wind_speed_10m',
  'wind_direction_10m',
]

export const CLEAR = {
  condition: 'clear',
  cloud: 0.05,
  // Cover by height, 0-1. Low: cumulus to stratus. Mid: altocumulus to
  // altostratus. High: cirrus to cirrostratus.
  low: 0,
  mid: 0,
  high: 0.05,
  rain: 0,
  snow: 0,
  fog: 0,
  storm: 0,
  windSpeed: 8,
  windDirection: 270,
}

/** WMO weather code → condition and base intensities. */
function fromCode(code) {
  if (code === 45 || code === 48) return { condition: 'fog', fog: 0.85, cloud: 0.6 }
  if (code >= 51 && code <= 57) return { condition: 'drizzle', rain: [51, 56].includes(code) ? 0.2 : 0.3, cloud: 0.85 }
  if ([61, 66, 80].includes(code)) return { condition: 'rain', rain: 0.4, cloud: 0.9 }
  if ([63, 81].includes(code)) return { condition: 'rain', rain: 0.65, cloud: 0.95 }
  if ([65, 67, 82].includes(code)) return { condition: 'rain', rain: 0.9, cloud: 1 }
  if ([71, 77, 85].includes(code)) return { condition: 'snow', snow: 0.4, cloud: 0.9 }
  if ([73].includes(code)) return { condition: 'snow', snow: 0.65, cloud: 0.95 }
  if ([75, 86].includes(code)) return { condition: 'snow', snow: 0.9, cloud: 1 }
  if (code >= 95) return { condition: 'storm', rain: 0.85, storm: 1, cloud: 1 }
  if (code === 3) return { condition: 'cloudy', cloud: 0.9 }
  if (code === 1 || code === 2) return { condition: 'partly cloudy', cloud: code === 1 ? 0.3 : 0.55 }
  return { condition: 'clear', cloud: 0.05 }
}

const pct = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : null)

export function normalizeWeather(json) {
  const c = json?.current
  if (!c || typeof c.weather_code !== 'number') return CLEAR

  const base = fromCode(c.weather_code)
  const total = pct(c.cloud_cover) ?? base.cloud
  let low = pct(c.cloud_cover_low)
  let mid = pct(c.cloud_cover_mid)
  let high = pct(c.cloud_cover_high)

  // Some models only report total cover: put it all in the low layer.
  if (low === null && mid === null && high === null) {
    low = total
    mid = 0
    high = 0
  }
  low ??= 0
  mid ??= 0
  high ??= 0

  // Rain, snow and storms come from a thick low deck (nimbostratus,
  // cumulonimbus) whatever the layer readings say.
  const precipitating = (base.rain ?? 0) > 0 || (base.snow ?? 0) > 0
  if (precipitating) low = Math.max(low, base.cloud)

  return {
    ...CLEAR,
    ...base,
    cloud: Math.max(total, precipitating ? base.cloud : 0),
    low,
    mid,
    high,
    // Ground-hugging low cloud reads as haze even when the code says clear.
    fog: Math.max(base.fog ?? 0, low > 0.95 && !precipitating ? 0.25 : 0),
    windSpeed: Number.isFinite(c.wind_speed_10m) ? c.wind_speed_10m : CLEAR.windSpeed,
    windDirection: Number.isFinite(c.wind_direction_10m) ? c.wind_direction_10m : CLEAR.windDirection,
  }
}

export async function getWeather(lat, lon) {
  const url = new URL(OPEN_METEO)
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('longitude', String(lon))
  url.searchParams.set('current', CURRENT_FIELDS.join(','))
  const res = await fetch(url, { signal: AbortSignal.timeout?.(4000) })
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
  return normalizeWeather(await res.json())
}

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const lat = Number(params.get('lat'))
  const lon = Number(params.get('lon'))

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return Response.json({ error: 'lat and lon are required' }, { status: 400 })
  }

  try {
    return Response.json(await getWeather(lat, lon), {
      headers: { 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1800' },
    })
  } catch {
    // The sky still works without weather: show it clear.
    return Response.json({ ...CLEAR, unavailable: true }, { headers: { 'Cache-Control': 'no-store' } })
  }
}
