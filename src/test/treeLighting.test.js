import { describe, expect, it } from 'vitest'
import { presetSky } from '../lib/sky/presets'
import { airMass, directShare, exposureFor, sunlight, treeLighting } from '../components/sky/tree/lighting'

const facing = 260

describe('tree lighting', () => {
  it('reddens and dims the sun toward the horizon', () => {
    expect(airMass(90)).toBeCloseTo(1, 2)
    expect(airMass(0)).toBeGreaterThan(30)
    const noon = sunlight(60, 0.15)
    const low = sunlight(3, 0.15)
    expect(low.intensity).toBeLessThan(noon.intensity / 5)
    // Blue goes first: the low sun is red-orange.
    expect(low.color[2]).toBeLessThan(low.color[0] * 0.5)
    expect(sunlight(-3, 0.15).intensity).toBe(0)
  })

  it('lets less sun through cloud, fog and a blocked sunset', () => {
    expect(directShare(40, presetSky('clear'))).toBeGreaterThan(0.95)
    expect(directShare(40, presetSky('cloudy'))).toBeLessThan(0.3)
    expect(directShare(2, presetSky('fiery-sunset'))).toBeGreaterThan(directShare(2, presetSky('dull-sunset')))
  })

  it('fades and softens shadows under cloud', () => {
    const clear = treeLighting({ sun: { altitude: 40, azimuth: 200 }, facing, sky: presetSky('clear') })
    const cloudy = treeLighting({ sun: { altitude: 40, azimuth: 200 }, facing, sky: presetSky('cloudy') })
    expect(cloudy.shadowIntensity).toBeLessThan(clear.shadowIntensity)
    expect(cloudy.shadowRadius).toBeGreaterThan(clear.shadowRadius)
  })

  it('opens up the exposure as the light fades', () => {
    expect(exposureFor(40)).toBe(1)
    expect(exposureFor(0)).toBeGreaterThan(exposureFor(10))
    expect(exposureFor(-10)).toBeGreaterThan(exposureFor(0))
  })

  it('puts the sun on the left at sunset, as the framing promises', () => {
    const light = treeLighting({ sun: { altitude: 1, azimuth: facing - 20 }, facing, sky: presetSky('clear') })
    const [x, y, z] = light.sunDirection
    expect(x).toBeLessThan(0)
    expect(y).toBeGreaterThan(0)
    expect(z).toBeLessThan(0)
  })

  it('wets the scene in rain and whitens it in snow', () => {
    expect(treeLighting({ sun: { altitude: 30, azimuth: 180 }, facing, sky: presetSky('rain') }).wetness).toBeGreaterThan(0.3)
    expect(treeLighting({ sun: { altitude: 30, azimuth: 180 }, facing, sky: presetSky('snow') }).snow).toBeGreaterThan(0.3)
    expect(treeLighting({ sun: { altitude: 30, azimuth: 180 }, facing, sky: presetSky('clear') }).snow).toBe(0)
  })
})
