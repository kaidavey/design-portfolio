/**
 * Gathers every source for one place and moment and composes the SkyState.
 * Sources are fetched in parallel and each one is optional: a missing source
 * makes the sky less specific, never broken.
 */

import { composeSky } from '../../src/lib/sky/compose.js'
import { destination } from '../../src/lib/sky/geo.js'
import { CLEAR_SKY } from '../../src/lib/sky/state.js'
import { sunPosition } from '../../src/lib/sky/sun.js'
import { fetchAerosol } from './airQuality.js'
import { fetchObserved } from './metar.js'
import { fetchHorizon, fetchModel } from './openMeteo.js'

/** Points toward the sun, where low cloud would shade a sunset. */
const HORIZON_KM = [50, 150, 250, 400]
/** Only look toward the sun while it is near enough the horizon to colour the sky. */
const HORIZON_ALTITUDES = [-12, 20]

export async function buildSky(lat, lon, { fetch, now = Date.now() } = {}) {
  const sun = sunPosition(new Date(now), lat, lon)
  const lookToward = sun.altitude >= HORIZON_ALTITUDES[0] && sun.altitude <= HORIZON_ALTITUDES[1]
  const points = HORIZON_KM.map((distanceKm) => ({ ...destination(lat, lon, sun.azimuth, distanceKm), distanceKm }))

  const [model, observed, aerosol, towardSun] = await Promise.allSettled([
    fetchModel(lat, lon, { fetch, now }),
    fetchObserved(lat, lon, { fetch, now }),
    fetchAerosol(lat, lon, { fetch }),
    lookToward ? fetchHorizon(points, { fetch }) : Promise.resolve(null),
  ]).then((results) => results.map((r) => (r.status === 'fulfilled' ? r.value : null)))

  if (!model && !observed) return { ...structuredClone(CLEAR_SKY), unavailable: true }
  return composeSky({ model, observed, aerosol, towardSun })
}
