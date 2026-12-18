import { inferLayers, condensationLevel } from '../lib/sky/clouds'
import { composeSky, precipitationFromMetar } from '../lib/sky/compose'
import { forecastSunset } from '../lib/sky/sunset'
import { CLOUD_KINDS, MAX_LAYERS, sanitizeSkyState } from '../lib/sky/state'
import { presetSky, PRESET_NAMES } from '../lib/sky/presets'
import { describeSky } from '../lib/sky/describe'

const kinds = (layers) => layers.map((l) => l.kind)

/** Every number a renderer reads is finite and in range. */
function expectDrawable(state) {
  expect(state.layers.length).toBeLessThanOrEqual(MAX_LAYERS)
  for (const layer of state.layers) {
    expect(CLOUD_KINDS[layer.kind]).toBeDefined()
    expect(layer.cover).toBeGreaterThan(0)
    expect(layer.cover).toBeLessThanOrEqual(1)
    expect(layer.top).toBeGreaterThan(layer.base)
  }
  for (const v of [state.storm, state.fog, state.haze, state.precipitation.intensity, ...Object.values(state.sunset)]) {
    expect(Number.isFinite(v)).toBe(true)
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThanOrEqual(1)
  }
  for (const w of [state.wind.surface, state.wind.aloft]) {
    expect(Number.isFinite(w.speed) && Number.isFinite(w.from)).toBe(true)
  }
}

describe('cloud inference', () => {
  const base = { temperature: 20, dewPoint: 12, cape: 0, liftedIndex: 5 }

  test('unstable air with partial low cover makes cumulus, deeper with more energy', () => {
    const [small] = inferLayers({ ...base, cover: { low: 0.4 }, cape: 300 })
    const [big] = inferLayers({ ...base, cover: { low: 0.4 }, cape: 1800 })
    expect(small.kind).toBe('cumulus')
    expect(big.kind).toBe('cumulus')
    expect(big.top - big.base).toBeGreaterThan(small.top - small.base)
  })

  test('stable air spreads low cloud into sheets: stratocumulus, or stratus when low and solid', () => {
    expect(kinds(inferLayers({ ...base, cover: { low: 0.7 } }))).toEqual(['stratocumulus'])
    expect(kinds(inferLayers({ ...base, dewPoint: 19, cover: { low: 0.95 } }))).toEqual(['stratus'])
  })

  test('cloud base follows the dew-point spread', () => {
    expect(condensationLevel(20, 12)).toBe(1000)
    expect(condensationLevel(10, 10)).toBe(150)
    expect(condensationLevel(undefined, 3)).toBeNull()
  })

  test('mid and high cloud become sheets as they fill the sky', () => {
    expect(kinds(inferLayers({ ...base, cover: { mid: 0.5 } }))).toEqual(['altocumulus'])
    expect(kinds(inferLayers({ ...base, cover: { mid: 0.9 } }))).toEqual(['altostratus'])
    expect(kinds(inferLayers({ ...base, cover: { high: 0.4 } }))).toEqual(['cirrus'])
    expect(kinds(inferLayers({ ...base, cover: { high: 0.9 } }))).toEqual(['cirrostratus'])
  })

  test('places mid and high cloud at the most humid model level', () => {
    const levels = [
      { pressure: 600, height: 4100, rh: 40 },
      { pressure: 500, height: 5500, rh: 90 },
      { pressure: 300, height: 9000, rh: 30 },
      { pressure: 250, height: 10300, rh: 85 },
    ]
    const [mid, high] = inferLayers({ ...base, cover: { mid: 0.5, high: 0.4 }, levels })
    expect(mid.base).toBe(5500)
    expect(high.base).toBe(10300)
  })

  test('an airport report outweighs the model where it can see', () => {
    const observed = { clear: false, layers: [{ cover: 1, base: 300, convective: null }] }
    const [low] = inferLayers({ ...base, cover: { low: 0.1 } }, observed)
    expect(low.cover).toBeGreaterThan(0.7)
    expect(low.base).toBe(300)
    // "Clear below 12,000 ft" thins out the model's low cloud...
    const [thin] = inferLayers({ ...base, cover: { low: 0.6 } }, { clear: true, layers: [] })
    expect(thin.cover).toBeLessThan(0.25)
    // ...but says nothing about cirrus far above it.
    expect(inferLayers({ ...base, cover: { high: 0.6 } }, { clear: true, layers: [] })[0].cover).toBe(0.6)
  })

  test('reported storm and towering clouds set the kind', () => {
    const cb = { clear: false, layers: [{ cover: 0.44, base: 900, convective: 'CB' }] }
    expect(inferLayers({ ...base, cover: { low: 0.3 } }, cb)[0].kind).toBe('cumulonimbus')
    const tcu = { clear: false, layers: [{ cover: 0.44, base: 900, convective: 'TCU' }] }
    const [tower] = inferLayers({ ...base, cover: { low: 0.3 } }, tcu)
    expect(tower.kind).toBe('cumulus')
    expect(tower.top - tower.base).toBeGreaterThanOrEqual(3500)
  })
})

describe('sunset forecast', () => {
  const clear = [100, 200, 300].map((distanceKm) => ({ distanceKm, low: 0, mid: 0 }))
  const blocked = clear.map((p) => ({ ...p, low: 1 }))

  test('high cloud with a clear horizon beats both a bare sky and a blocked horizon', () => {
    const vivid = forecastSunset({ cover: { high: 0.5 }, towardSun: clear })
    const bare = forecastSunset({ cover: {}, towardSun: clear })
    const shaded = forecastSunset({ cover: { high: 0.5 }, towardSun: blocked })
    expect(vivid.score).toBeGreaterThan(bare.score)
    expect(vivid.score).toBeGreaterThan(shaded.score)
    expect(shaded.clearHorizon).toBe(0)
  })

  test('a solid low deck overhead hides it', () => {
    expect(forecastSunset({ cover: { low: 1, high: 0.5 }, towardSun: clear }).score).toBeLessThan(0.15)
  })

  test('haze warms it', () => {
    expect(forecastSunset({ aerosol: { aod: 0.4 } }).warmth).toBeGreaterThan(forecastSunset({ aerosol: { aod: 0.05 } }).warmth)
  })
})

describe('composing a sky', () => {
  test('rain always falls from a thick low deck', () => {
    const sky = composeSky({ model: { weatherCode: 63, cover: { low: 0.1 } } })
    expect(sky.condition).toBe('rain')
    expect(sky.layers.some((l) => l.base < 2500 && l.cover >= 0.7)).toBe(true)
  })

  test('the airport report of a thunderstorm wins over a quiet model', () => {
    const sky = composeSky({
      model: { weatherCode: 2, cover: { low: 0.3 } },
      observed: { station: 'KXYZ', clear: false, layers: [{ cover: 0.75, base: 800, convective: 'CB' }], weather: ['+TSRA'], visibility: 3000 },
    })
    expect(sky.condition).toBe('storm')
    expect(sky.storm).toBeGreaterThan(0.5)
    expect(sky.layers[0].kind).toBe('cumulonimbus')
    expect(sky.sources).toContain('metar:KXYZ')
  })

  test('low visibility reads as fog', () => {
    expect(composeSky({ model: { weatherCode: 45, visibility: 200, cover: {} } }).condition).toBe('fog')
    expect(composeSky({ observed: { clear: true, layers: [], weather: ['FG'], visibility: 400 } }).fog).toBeGreaterThan(0.5)
  })

  test('reads METAR weather groups', () => {
    expect(precipitationFromMetar(['-RA', 'BR'])).toMatchObject({ type: 'rain', intensity: 0.35 })
    expect(precipitationFromMetar(['+SN'])).toMatchObject({ type: 'snow', intensity: 0.9 })
    expect(precipitationFromMetar(['TS'])).toMatchObject({ type: 'none', storm: 0.9 })
    expect(precipitationFromMetar([])).toMatchObject({ type: 'none' })
  })
})

describe('surviving any sky', () => {
  test('every WMO weather code composes a drawable sky', () => {
    for (let code = 0; code <= 99; code++) {
      expectDrawable(composeSky({ model: { weatherCode: code, cover: { low: 0.2, mid: 0.4, high: 0.9 } } }))
    }
  })

  test('missing, partial or nonsense readings never break it', () => {
    for (const input of [
      undefined,
      {},
      { model: null, observed: null },
      { model: { cover: { low: 'lots', mid: -3, high: 250 }, cape: NaN, levels: 'none' } },
      { model: { weatherCode: 61, wind: { surface: { speed: 'fast' } } } },
      { observed: { layers: [{ cover: 2, base: -100 }], weather: ['XX'] } },
      { towardSun: [{ distanceKm: 100 }], aerosol: { aod: 'smoky' } },
    ]) {
      expectDrawable(composeSky(input))
    }
  })

  test('sanitizing keeps the most important layers and drops unknown ones', () => {
    const state = sanitizeSkyState({
      layers: [
        { kind: 'cirrus', cover: 0.2, base: 9000 },
        { kind: 'ufo', cover: 1, base: 100 },
        { kind: 'stratus', cover: 0.9, base: 200 },
        { kind: 'altocumulus', cover: 0.5, base: 4000 },
        { kind: 'cumulus', cover: 0.4, base: 900 },
        { kind: 'cirrostratus', cover: 0.1, base: 10000 },
      ],
    })
    expect(kinds(state.layers)).toEqual(['stratus', 'cumulus', 'altocumulus', 'cirrus'])
    expectDrawable(sanitizeSkyState('garbage'))
  })

  test('every cloud kind has a preset, and every preset is drawable', () => {
    for (const name of PRESET_NAMES) expectDrawable(presetSky(name))
    const shown = new Set(PRESET_NAMES.flatMap((name) => kinds(presetSky(name).layers)))
    expect([...shown].sort()).toEqual(Object.keys(CLOUD_KINDS).sort())
    expect(presetSky('nonsense')).toBeNull()
    expect(presetSky('constructor')).toBeNull()
  })

  test('describes the sky in plain words for the hero line', () => {
    expect(describeSky('golden hour', 'clear')).toBe('golden hour')
    expect(describeSky('golden hour', 'fog')).toBe('golden hour and foggy')
    expect(describeSky('daylight', 'rain')).toBe('raining')
  })
})
