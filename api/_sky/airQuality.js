/**
 * Open-Meteo air quality (CAMS): aerosol optical depth and dust, which turn
 * sunsets redder. https://open-meteo.com/en/docs/air-quality-api
 */

import { fetchJson } from './http.js'

const AIR_QUALITY = 'https://air-quality-api.open-meteo.com/v1/air-quality'

export function normalizeAirQuality(json) {
  const c = json?.current
  if (!c || !Number.isFinite(c.aerosol_optical_depth)) return null
  return { aod: c.aerosol_optical_depth, dust: Number.isFinite(c.dust) ? c.dust : 0 }
}

export async function fetchAerosol(lat, lon, { fetch } = {}) {
  const url = new URL(AIR_QUALITY)
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('longitude', String(lon))
  url.searchParams.set('current', 'aerosol_optical_depth,dust')
  return normalizeAirQuality(await fetchJson(url, { fetch }))
}
