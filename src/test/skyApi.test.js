import { normalizeForecast, normalizeHorizon, LEVELS } from '../../api/_sky/openMeteo'
import { normalizeAirQuality } from '../../api/_sky/airQuality'
import { parseMetar, pickNearest } from '../../api/_sky/metar'
import { buildSky } from '../../api/_sky/build'
import { GET } from '../../api/sky'

const NOW = Date.UTC(2026, 11, 18, 0, 30) // 16:30 PST in LA, just before sunset.
const LA = { lat: 34.1, lon: -118.4 }

// Fixtures in the shapes the services document.
const forecast = {
  elevation: 100,
  current: {
    time: '2026-12-18T00:30',
    weather_code: 2,
    cloud_cover_low: 10,
    cloud_cover_mid: 30,
    cloud_cover_high: 55,
    precipitation: 0,
    temperature_2m: 17,
    dew_point_2m: 6,
    visibility: 24000,
    wind_speed_10m: 12,
    wind_direction_10m: 250,
  },
  hourly: {
    time: ['2026-12-17T23:00', '2026-12-18T00:00', '2026-12-18T01:00'],
    cape: [0, 50, 0],
    lifted_index: [6, 5, 6],
    wind_speed_250hPa: [150, 160, 170],
    wind_direction_250hPa: [260, 265, 270],
    ...Object.fromEntries(
      LEVELS.flatMap((p, i) => [
        [`relative_humidity_${p}hPa`, [50, p === 500 ? 80 : p === 250 ? 90 : 40, 50]],
        [`geopotential_height_${p}hPa`, [0, 1500 + i * 1300, 0]],
      ])
    ),
  },
}

const metars = [
  { icaoId: 'KLAX', lat: 33.94, lon: -118.41, obsTime: NOW / 1000 - 1200, rawOb: 'METAR KLAX 180000Z 25010KT 10SM FEW025 SCT120 17/06 A3001 RMK AO2' },
  { icaoId: 'KSBA', lat: 34.43, lon: -119.84, obsTime: NOW / 1000 - 1200, rawOb: 'KSBA 180000Z 27008KT 10SM CLR 16/05 A3002' },
]

function fakeFetch(routes) {
  return async (url) => {
    const host = new URL(url).host
    const body = routes[host]
    if (body instanceof Error) throw body
    if (body === undefined) return new Response('nope', { status: 503 })
    const value = typeof body === 'function' ? body(new URL(url)) : body
    return Response.json(value)
  }
}

const allUp = fakeFetch({
  'api.open-meteo.com': (url) =>
    url.searchParams.get('latitude').includes(',')
      ? url.searchParams.get('latitude').split(',').map(() => ({ current: { cloud_cover_low: 5, cloud_cover_mid: 10 } }))
      : forecast,
  'air-quality-api.open-meteo.com': { current: { aerosol_optical_depth: 0.18, dust: 4 } },
  'aviationweather.gov': metars,
})

describe('Open-Meteo source', () => {
  test('reads the current hour, converts heights to above ground, and keeps upper winds', () => {
    const model = normalizeForecast(forecast, NOW)
    expect(model.cover).toEqual({ low: 0.1, mid: 0.3, high: 0.55 })
    expect(model.cape).toBe(50)
    expect(model.wind.aloft).toEqual({ speed: 160, from: 265 })
    const l500 = model.levels.find((l) => l.pressure === 500)
    expect(l500).toEqual({ pressure: 500, height: 1500 + 3 * 1300 - 100, rh: 80 })
  })

  test('reads several points at once, and survives a single-point answer', () => {
    const points = [{ distanceKm: 50 }, { distanceKm: 150 }]
    expect(normalizeHorizon([{ current: { cloud_cover_low: 80, cloud_cover_mid: 0 } }, { current: { cloud_cover_low: 20 } }], points))
      .toEqual([{ distanceKm: 50, low: 0.8, mid: 0 }, { distanceKm: 150, low: 0.2, mid: undefined }])
    expect(normalizeHorizon({ current: { cloud_cover_low: 40 } }, points)).toHaveLength(1)
    expect(normalizeForecast({})).toBeNull()
  })

  test('reads aerosol', () => {
    expect(normalizeAirQuality({ current: { aerosol_optical_depth: 0.3, dust: 12 } })).toEqual({ aod: 0.3, dust: 12 })
    expect(normalizeAirQuality({ current: {} })).toBeNull()
  })
})

describe('METAR source', () => {
  test('reads cloud layers, storm clouds, visibility and weather', () => {
    const m = parseMetar('METAR KJFK 181851Z 21015G25KT 1 1/2SM +TSRA BR FEW008 BKN025CB OVC060 22/21 A2992 RMK AO2 FRQ LTG')
    expect(m.station).toBe('KJFK')
    expect(m.visibility).toBe(Math.round(1.5 * 1609))
    expect(m.weather).toEqual(['+TSRA', 'BR'])
    expect(m.layers).toEqual([
      { cover: 0.19, base: 800 * 0.3048, convective: null },
      { cover: 0.75, base: 2500 * 0.3048, convective: 'CB' },
      { cover: 1, base: 6000 * 0.3048, convective: null },
    ])
  })

  test('reads metric reports and clear skies', () => {
    expect(parseMetar('EGLL 181850Z 24012KT 9999 NSC 08/03 Q1021')).toMatchObject({ station: 'EGLL', visibility: 9999, clear: true, layers: [] })
    expect(parseMetar('LFPG 181900Z 20005KT 0300 FG VV001 05/05 Q1030')).toMatchObject({ visibility: 300, weather: ['FG'] })
    expect(parseMetar('KSFO 181856Z AUTO 28012KT M1/4SM FG OVC002 12/12 A3000')).toMatchObject({ visibility: Math.round(0.25 * 1609) })
    expect(parseMetar('')).toBeNull()
  })

  test('picks the nearest fresh report and ignores far or stale ones', () => {
    expect(pickNearest(metars, LA.lat, LA.lon, NOW).station).toBe('KLAX')
    expect(pickNearest(metars, LA.lat, LA.lon, NOW + 5 * 3600e3)).toBeNull()
    expect(pickNearest(metars, 40.7, -74, NOW)).toBeNull()
    expect(pickNearest('oops', 0, 0, NOW)).toBeNull()
  })
})

describe('building the sky', () => {
  test('combines every source', async () => {
    const sky = await buildSky(LA.lat, LA.lon, { fetch: allUp, now: NOW })
    expect(sky.sources).toEqual(['model', 'metar:KLAX', 'air-quality', 'horizon'])
    expect(sky.layers.map((l) => l.kind)).toEqual(['cumulus', 'altocumulus', 'cirrus'])
    // High cloud overhead, a clear horizon to the west: a good sunset.
    expect(sky.sunset.score).toBeGreaterThan(0.6)
  })

  test('skips the horizon request when the sun is high', async () => {
    let calls = 0
    const counting = async (url) => {
      if (new URL(url).searchParams.get('latitude')?.includes(',')) calls++
      return allUp(url)
    }
    await buildSky(LA.lat, LA.lon, { fetch: counting, now: Date.UTC(2026, 11, 18, 20) })
    expect(calls).toBe(0)
  })

  test('still draws a specific sky when some sources are down', async () => {
    const onlyMetar = fakeFetch({ 'aviationweather.gov': metars, 'api.open-meteo.com': new Error('timeout') })
    const sky = await buildSky(LA.lat, LA.lon, { fetch: onlyMetar, now: NOW })
    expect(sky.sources).toEqual(['metar:KLAX'])
    expect(sky.unavailable).toBeUndefined()
  })

  test('falls back to a clear sky when everything is down', async () => {
    const sky = await buildSky(LA.lat, LA.lon, { fetch: fakeFetch({}), now: NOW })
    expect(sky).toMatchObject({ condition: 'clear', unavailable: true })
  })
})

describe('GET /api/sky', () => {
  test('rejects bad coordinates', async () => {
    for (const q of ['', '?lat=abc&lon=1', '?lat=91&lon=0', '?lat=10']) {
      expect((await GET(new Request(`https://x.test/api/sky${q}`))).status).toBe(400)
    }
  })

  test('caches a good answer and never caches an outage', async () => {
    const realFetch = globalThis.fetch
    try {
      globalThis.fetch = allUp
      const ok = await GET(new Request('https://x.test/api/sky?lat=34.07&lon=-118.44'))
      expect(ok.headers.get('Cache-Control')).toContain('s-maxage=600')
      globalThis.fetch = () => Promise.reject(new Error('offline'))
      const down = await GET(new Request('https://x.test/api/sky?lat=34.07&lon=-118.44'))
      expect(down.headers.get('Cache-Control')).toBe('no-store')
      expect(await down.json()).toMatchObject({ unavailable: true })
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
