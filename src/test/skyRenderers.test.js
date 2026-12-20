import { presetSky, PRESET_NAMES } from '../lib/sky/presets'
import { CLOUD_KINDS, sanitizeSkyState } from '../lib/sky/state'
import { toFlatWeather } from '../components/sky/flat/toFlatWeather'
import { CHANNELS, FIELD_STYLES, MIN_FILTER_WIDTH, calibratedCover, hasLook, streakDirection, toVolumetricLayers, windDrift } from '../components/sky/volumetric/layers'
import { directionAt, groundPosition, upAt } from '../components/sky/volumetric/view'
import { HORIZON_Y, pitchFor, sunsetAzimuth, viewAzimuth, viewDirection } from '../lib/sky/framing'
import { locationSeed } from '../components/sky/volumetric/VolumetricEngine'
import { suitsVolumetric } from '../components/sky/capability'
import { exposureFor, saturationFor, sunsetWeight } from '../components/sky/volumetric/grade'

describe('2D renderer adapter', () => {
  test('flattens typed layers into per-band cover and what is falling', () => {
    const rain = toFlatWeather(presetSky('rain'))
    expect(rain.low).toBe(1)
    expect(rain.rain).toBeGreaterThan(0.5)
    expect(rain.snow).toBe(0)
    const snow = toFlatWeather(presetSky('snow'))
    expect(snow.snow).toBeGreaterThan(0.5)
    expect(snow.rain).toBe(0)
  })

  test('passes the sunset forecast through', () => {
    const fiery = toFlatWeather(presetSky('fiery-sunset'))
    const dull = toFlatWeather(presetSky('dull-sunset'))
    expect(fiery.sunset).toBeGreaterThan(dull.sunset)
    expect(fiery.horizon).toBeGreaterThan(dull.horizon)
  })

  test('gives finite numbers for every preset', () => {
    for (const name of PRESET_NAMES) {
      for (const [key, value] of Object.entries(toFlatWeather(presetSky(name)))) {
        expect(Number.isFinite(value), `${name}.${key}`).toBe(true)
      }
    }
  })
})

describe('volumetric layers', () => {
  test('every cloud kind has a look', () => {
    for (const kind of Object.keys(CLOUD_KINDS)) expect(hasLook(kind), kind).toBe(true)
  })

  test('maps each layer to its own channel at its real height, and turns the rest off', () => {
    const layers = toVolumetricLayers(presetSky('partly-cloudy'))
    expect(layers.map((l) => l.channel)).toEqual(CHANNELS)
    const sky = presetSky('partly-cloudy')
    sky.layers.forEach((layer, i) => {
      expect(layers[i].altitude).toBe(layer.base)
      expect(layers[i].height).toBe(layer.top - layer.base)
      expect(layers[i].field.cover).toBeCloseTo(calibratedCover(layers[i].field.style, layer.cover))
    })
    expect(layers[3]).toMatchObject({ height: 0, field: { cover: 0 } })
  })

  test('no layer can leave a sheet of cloud where coverage is zero', () => {
    for (const name of PRESET_NAMES) {
      for (const layer of toVolumetricLayers(presetSky(name))) {
        if (layer.height > 0) expect(layer.coverageFilterWidth).toBeGreaterThanOrEqual(MIN_FILTER_WIDTH)
      }
    }
  })

  test('cirrus is drawn as wind streaks and cumulus as heaps', () => {
    expect(toVolumetricLayers(presetSky('cirrus'))[0].field.style).toBe(FIELD_STYLES.streaks)
    expect(toVolumetricLayers(presetSky('cumulus'))[0].field.style).toBe(FIELD_STYLES.cells)
  })

  test('streak frequencies keep the texture tileable', () => {
    for (const name of PRESET_NAMES) {
      for (const layer of toVolumetricLayers(presetSky(name))) {
        if (layer.field.style === FIELD_STYLES.streaks) expect(layer.field.frequency % 4).toBe(0)
      }
    }
  })

  test('streaks run downwind on the lattice', () => {
    expect(streakDirection(270)).toEqual([1, 0]) // from the west, toward the east
    expect(streakDirection(0)).toEqual([0, -1]) // from the north, toward the south
    expect(streakDirection(225)).toEqual([1, 1]) // from the southwest
  })

  test('wind drifts the clouds downwind', () => {
    const [x, y] = windDrift({ speed: 36, from: 270 })
    // 10 m/s eastward: a 100 km tile crosses in under three hours.
    expect(x).toBeCloseTo(1e-4, 10)
    expect(Math.abs(y)).toBeLessThan(1e-12)
  })

  test('each place gets its own stable seed', () => {
    expect(locationSeed(34.07, -118.44)).toBe(locationSeed(34.07, -118.44))
    expect(locationSeed(34.07, -118.44)).not.toBe(locationSeed(40.7, -74))
    expect(locationSeed(34.07, -118.44)).toBeGreaterThanOrEqual(0)
    expect(locationSeed(34.07, -118.44)).toBeLessThan(1)
  })
})

describe('volumetric view', () => {
  test('stands on the ellipsoid and looks where it is told', () => {
    const p = groundPosition(0, 0, 0)
    expect(p.x).toBeCloseTo(6378137, 0)
    expect(directionAt(p, 0, 90).dot(upAt(p))).toBeCloseTo(1, 6)
    // At (0°, 0°), east is +Y and north is +Z in earth-centred coordinates.
    expect(directionAt(p, 90, 0).y).toBeCloseTo(1, 6)
    expect(directionAt(p, 0, 0).z).toBeCloseTo(1, 6)
  })

  test('tilts up so the horizon sits near the bottom of the frame', () => {
    expect(pitchFor(60, 0.5)).toBeCloseTo(0, 6)
    // The horizon, `pitch` below the view's centre, lands HORIZON_Y down the frame.
    const pitch = (pitchFor(60) * Math.PI) / 180
    const y = 0.5 + Math.tan(pitch) / (2 * Math.tan(Math.PI / 6))
    expect(y).toBeCloseTo(HORIZON_Y, 6)
  })
})

describe('choosing a renderer', () => {
  test('keeps rain, snow, storms and fog on the 2D sky', () => {
    expect(suitsVolumetric(presetSky('cumulus'))).toBe(true)
    expect(suitsVolumetric(presetSky('fiery-sunset'))).toBe(true)
    for (const name of ['rain', 'snow', 'storm', 'fog', 'drizzle']) expect(suitsVolumetric(presetSky(name)), name).toBe(false)
    expect(suitsVolumetric(sanitizeSkyState(null))).toBe(true)
  })
})

describe('weather-field calibration', () => {
  it.each(Object.values(FIELD_STYLES))('style %i maps 0 to 0, 1 to 1, and rises monotonically', (style) => {
    expect(calibratedCover(style, 0)).toBe(0)
    expect(calibratedCover(style, 1)).toBe(1)
    let last = -1
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const c = calibratedCover(style, t)
      expect(c).toBeGreaterThanOrEqual(last)
      last = c
    }
  })

  it('clamps out-of-range targets', () => {
    expect(calibratedCover(FIELD_STYLES.cells, -1)).toBe(0)
    expect(calibratedCover(FIELD_STYLES.cells, 2)).toBe(1)
  })
})

describe('volumetric grade', () => {
  const fiery = presetSky('fiery-sunset')
  const dull = presetSky('dull-sunset')
  const clear = presetSky('clear')

  it('only weighs the sunset forecast with the sun low', () => {
    expect(sunsetWeight(45)).toBe(0)
    expect(sunsetWeight(-20)).toBe(0)
    expect(sunsetWeight(1)).toBeGreaterThan(0.9)
  })

  it('brightens exposure as the sun sets', () => {
    expect(exposureFor(0, clear)).toBeGreaterThan(exposureFor(30, clear))
    expect(exposureFor(-8, clear)).toBeGreaterThan(exposureFor(0, clear))
    expect(exposureFor(30, clear)).toBeCloseTo(10)
  })

  it('makes a forecast fiery sunset richer and brighter than a dull one', () => {
    expect(saturationFor(1, fiery)).toBeGreaterThan(saturationFor(1, dull))
    expect(exposureFor(1, fiery)).toBeGreaterThanOrEqual(exposureFor(1, dull))
  })

  it('leaves midday nearly neutral', () => {
    expect(saturationFor(50, dull)).toBeCloseTo(0.05)
    expect(saturationFor(50, fiery)).toBeCloseTo(0.05)
  })
})

describe('hero framing', () => {
  it('finds the sunset in the west, further north in northern summer', () => {
    expect(sunsetAzimuth(new Date('2026-03-20T12:00:00Z'), 40)).toBeCloseTo(270, -1)
    expect(sunsetAzimuth(new Date('2026-06-21T12:00:00Z'), 40)).toBeGreaterThan(295)
    expect(sunsetAzimuth(new Date('2026-12-21T12:00:00Z'), 40)).toBeLessThan(245)
    // Southern summer: the sun sets toward the pole, in the south-west.
    expect(sunsetAzimuth(new Date('2026-12-21T12:00:00Z'), -40)).toBeLessThan(245)
  })

  it('faces a little right of the sunset, so it sets left of centre', () => {
    const date = new Date('2026-09-01T12:00:00Z')
    const facing = viewAzimuth(date, 34)
    const [x, , z] = viewDirection(sunsetAzimuth(date, 34), 0, facing)
    expect(x).toBeLessThan(0)
    expect(z).toBeLessThan(0)
  })

  it('maps the facing direction straight ahead and up to +y', () => {
    const [x, y, z] = viewDirection(123, 0, 123)
    expect(x).toBeCloseTo(0)
    expect(y).toBeCloseTo(0)
    expect(z).toBeCloseTo(-1)
    expect(viewDirection(0, 90, 0)[1]).toBeCloseTo(1)
  })
})
