import { sunAltitude, moonPhase, sunDay, localMidnight, skyPhaseName } from '../lib/sun'
import { skyAt } from '../lib/sky'
import { readGeo } from '../../api/geo'

const LA = { lat: 34.0689, lon: -118.4452, tz: 'America/Los_Angeles' }

describe('sun', () => {
  test('is high at midday and below the horizon at midnight in LA', () => {
    // 13:00 PDT on the summer solstice is 20:00 UTC.
    expect(sunAltitude(new Date(Date.UTC(2026, 5, 21, 20, 0)), LA.lat, LA.lon)).toBeGreaterThan(70)
    expect(sunAltitude(new Date(Date.UTC(2026, 5, 21, 7, 0)), LA.lat, LA.lon)).toBeLessThan(-30)
  })

  test('finds a sunrise and sunset close to the published times', () => {
    // LA, 21 Jun 2026: sunrise about 5:42, sunset about 20:08 PDT.
    const day = sunDay(new Date(Date.UTC(2026, 5, 21, 19)), LA.lat, LA.lon, LA.tz, 2)
    const fmt = (t) =>
      new Date(t).toLocaleTimeString('en-GB', { timeZone: LA.tz, hour: '2-digit', minute: '2-digit' })
    const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
    expect(Math.abs(minutes(fmt(day.sunrise)) - minutes('05:42'))).toBeLessThan(6)
    expect(Math.abs(minutes(fmt(day.sunset)) - minutes('20:08'))).toBeLessThan(6)
  })

  test('local midnight lands on 00:00 in the given zone', () => {
    const t = localMidnight('Asia/Tokyo', new Date(Date.UTC(2026, 11, 18, 3)))
    expect(new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Tokyo' })).toBe('00:00:00')
  })

  test('moon phase is near full on a known full moon', () => {
    // Full moon: 24 Dec 2026, about 01:28 UTC.
    const phase = moonPhase(new Date(Date.UTC(2026, 11, 24, 1, 28)))
    expect(Math.abs(phase - 0.5)).toBeLessThan(0.03)
  })

  test('names the phases of the sky', () => {
    expect(skyPhaseName(-30)).toBe('night')
    expect(skyPhaseName(3)).toBe('golden hour')
    expect(skyPhaseName(40)).toBe('daylight')
  })
})

describe('sky colours', () => {
  test('shows stars only when the sun is well down', () => {
    expect(skyAt(-30).stars).toBe(1)
    expect(skyAt(30).stars).toBe(0)
  })

  test('glows on the horizon only near sunrise and sunset', () => {
    expect(skyAt(1).glow).toBeCloseTo(1)
    expect(skyAt(40).glow).toBe(0)
  })

  test('returns valid colours across the whole range', () => {
    for (let alt = -90; alt <= 90; alt += 7) {
      expect(skyAt(alt).top).toMatch(/^rgb\(\d+ \d+ \d+\)$/)
    }
  })
})

describe('geo endpoint', () => {
  test('reads and decodes Vercel geolocation headers', () => {
    const geo = readGeo(
      new Headers({
        'x-vercel-ip-city': 'S%C3%A3o%20Paulo',
        'x-vercel-ip-latitude': '-23.55',
        'x-vercel-ip-longitude': '-46.63',
        'x-vercel-ip-timezone': 'America/Sao_Paulo',
      })
    )
    expect(geo).toMatchObject({ city: 'São Paulo', lat: -23.55, lon: -46.63, timeZone: 'America/Sao_Paulo' })
  })

  test('reports no coordinates when the headers are missing', () => {
    expect(readGeo(new Headers())).toMatchObject({ lat: null, lon: null, city: null })
  })
})

describe('weather', () => {
  test('maps Open-Meteo readings to what the shader draws', async () => {
    const { normalizeWeather, CLEAR } = await import('../../api/weather')
    const rain = normalizeWeather({ current: { weather_code: 63, cloud_cover: 100, cloud_cover_low: 80, wind_speed_10m: 22, wind_direction_10m: 200 } })
    expect(rain).toMatchObject({ condition: 'rain', rain: 0.65, cloud: 1, windSpeed: 22, windDirection: 200 })

    expect(normalizeWeather({ current: { weather_code: 45, cloud_cover: 100 } })).toMatchObject({ condition: 'fog', fog: 0.85 })
    expect(normalizeWeather({ current: { weather_code: 96, cloud_cover: 100 } })).toMatchObject({ condition: 'storm', storm: 1 })
    expect(normalizeWeather({ current: { weather_code: 0, cloud_cover: 10 } })).toMatchObject({ condition: 'clear', cloud: 0.1 })
    expect(normalizeWeather(null)).toEqual(CLEAR)
  })

  test('describes the sky in plain words for the hero line', async () => {
    const { describeSky, weatherOverride } = await import('../lib/weather')
    expect(describeSky('golden hour', 'clear')).toBe('golden hour')
    expect(describeSky('golden hour', 'fog')).toBe('golden hour and foggy')
    expect(describeSky('daylight', 'rain')).toBe('raining')
    expect(weatherOverride('storm')).toMatchObject({ storm: 1 })
    expect(weatherOverride('nonsense')).toBeNull()
  })
})

describe('surviving any sky', () => {
  const inRange = (w) => {
    for (const key of ['cloud', 'low', 'mid', 'high', 'rain', 'snow', 'fog', 'storm']) {
      expect(Number.isFinite(w[key]), key).toBe(true)
      expect(w[key], key).toBeGreaterThanOrEqual(0)
      expect(w[key], key).toBeLessThanOrEqual(1)
    }
    expect(Number.isFinite(w.windSpeed)).toBe(true)
    expect(Number.isFinite(w.windDirection)).toBe(true)
  }

  test('every WMO weather code gives drawable values', async () => {
    const { normalizeWeather } = await import('../../api/weather')
    for (let code = 0; code <= 99; code++) {
      inRange(normalizeWeather({ current: { weather_code: code, cloud_cover: 50, cloud_cover_low: 20, cloud_cover_mid: 40, cloud_cover_high: 90 } }))
    }
  })

  test('missing, partial or nonsense readings never break it', async () => {
    const { normalizeWeather } = await import('../../api/weather')
    inRange(normalizeWeather({ current: { weather_code: 3 } }))
    inRange(normalizeWeather({ current: { weather_code: 61, cloud_cover: null, wind_speed_10m: 'fast' } }))
    inRange(normalizeWeather({ current: { weather_code: 2, cloud_cover: 250, cloud_cover_high: -40 } }))
    inRange(normalizeWeather({}))
    inRange(normalizeWeather('not json'))
    // Total cover only: it all goes in the low layer.
    expect(normalizeWeather({ current: { weather_code: 3, cloud_cover: 80 } })).toMatchObject({ low: 0.8, mid: 0, high: 0 })
  })

  test('rain and storms always sit under a thick low deck', async () => {
    const { normalizeWeather } = await import('../../api/weather')
    const w = normalizeWeather({ current: { weather_code: 95, cloud_cover: 40, cloud_cover_low: 10, cloud_cover_mid: 0, cloud_cover_high: 0 } })
    expect(w.low).toBe(1)
    expect(w.storm).toBe(1)
  })

  test('an outage at the weather service falls back to a clear sky', async () => {
    const { GET, CLEAR } = await import('../../api/weather')
    const realFetch = globalThis.fetch
    globalThis.fetch = () => Promise.reject(new Error('offline'))
    try {
      const res = await GET(new Request('https://example.test/api/weather?lat=34.1&lon=-118.4'))
      expect(await res.json()).toMatchObject({ ...CLEAR, unavailable: true })
      const bad = await GET(new Request('https://example.test/api/weather?lat=abc'))
      expect(bad.status).toBe(400)
    } finally {
      globalThis.fetch = realFetch
    }
  })

  test('every cloud type has a preset to preview it', async () => {
    const { PRESET_NAMES, weatherOverride } = await import('../lib/weather')
    for (const name of ['cirrus', 'cirrostratus', 'altocumulus', 'altostratus', 'cumulus', 'stratocumulus', 'stratus', 'fog', 'rain', 'snow', 'storm']) {
      expect(PRESET_NAMES).toContain(name)
      inRange(weatherOverride(name))
    }
  })

  test('polar night and midnight sun have no sunrise or sunset, and no errors', () => {
    const svalbard = { lat: 78.22, lon: 15.65, tz: 'Arctic/Longyearbyen' }
    const winter = sunDay(new Date(Date.UTC(2026, 11, 21, 12)), svalbard.lat, svalbard.lon, svalbard.tz)
    expect(winter.sunrise).toBeNull()
    expect(winter.points.every((p) => p.alt < 0)).toBe(true)
    const summer = sunDay(new Date(Date.UTC(2026, 5, 21, 12)), svalbard.lat, svalbard.lon, svalbard.tz)
    expect(summer.sunset).toBeNull()
    expect(summer.points.every((p) => p.alt > 0)).toBe(true)
  })

  test('sky colours hold at every sun altitude, including out-of-range input', () => {
    for (const alt of [-200, -90, -18, -6, -0.5, 0, 0.5, 6, 45, 90, 200, NaN]) {
      const sky = skyAt(alt)
      expect(sky.top).toMatch(/^rgb\(\d+ \d+ \d+\)$/)
      expect(sky.rgb.mid.every((c) => c >= 0 && c <= 1)).toBe(true)
    }
  })
})
