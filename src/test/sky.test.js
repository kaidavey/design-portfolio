import { sunAltitude, sunPosition, moonPhase, sunDay, localMidnight, skyPhaseName } from '../lib/sky/sun'
import { skyAt } from '../lib/sky/palette'
import { destination, distanceKm } from '../lib/sky/geo'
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

  test('sets in the west and rises in the east', () => {
    // LA, 21 Jun 2026, a few minutes before sunset (20:08 PDT) and after sunrise (05:42).
    const evening = sunPosition(new Date(Date.UTC(2026, 5, 22, 3, 0)), LA.lat, LA.lon)
    const morning = sunPosition(new Date(Date.UTC(2026, 5, 21, 13, 0)), LA.lat, LA.lon)
    // Midsummer: the sun sets well north of west (~300°) and rises north of east (~60°).
    expect(evening.azimuth).toBeGreaterThan(290)
    expect(evening.azimuth).toBeLessThan(305)
    expect(morning.azimuth).toBeGreaterThan(55)
    expect(morning.azimuth).toBeLessThan(75)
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

describe('sun and colours at the extremes', () => {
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

describe('geo helpers', () => {
  test('walks a bearing and measures it back', () => {
    const start = { lat: 34.07, lon: -118.44 }
    const west = destination(start.lat, start.lon, 270, 200)
    expect(west.lon).toBeLessThan(start.lon)
    expect(distanceKm(start, west)).toBeCloseTo(200, 0)
    // Across the antimeridian the longitude wraps instead of passing 180.
    expect(destination(0, 179.9, 90, 100).lon).toBeLessThan(-179)
  })
})
