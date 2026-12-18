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
  'precipitation',
  'wind_speed_10m',
  'wind_direction_10m',
]

export const CLEAR = {
  condition: 'clear',
  cloud: 0.05,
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

export function normalizeWeather(json) {
  const c = json?.current
  if (!c || typeof c.weather_code !== 'number') return CLEAR

  const base = fromCode(c.weather_code)
  const measuredCloud = Number.isFinite(c.cloud_cover) ? c.cloud_cover / 100 : base.cloud
  // Low cloud hugging the ground reads as haze even when the code says clear.
  const lowCloud = Number.isFinite(c.cloud_cover_low) ? c.cloud_cover_low / 100 : 0

  return {
    ...CLEAR,
    ...base,
    cloud: Math.max(measuredCloud, base.condition === 'clear' || base.condition === 'partly cloudy' ? 0 : base.cloud),
    fog: Math.max(base.fog ?? 0, lowCloud > 0.9 ? 0.25 : 0),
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
