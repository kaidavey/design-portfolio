/**
 * METAR: the hourly report from the nearest airport — what a person or a
 * ceilometer actually saw, layer by layer. From the US Aviation Weather
 * Center's free API, which carries reports from airports worldwide.
 * https://aviationweather.gov/data/api/
 *
 * Only `rawOb` (the report text) and the station's position are read from
 * the JSON; the text itself is a stable international format.
 */

import { distanceKm } from '../../src/lib/sky/geo.js'
import { fetchJson } from './http.js'

const METAR = 'https://aviationweather.gov/api/data/metar'

/** How far to look for an airport, in degrees around the visitor. */
const SEARCH_DEG = 0.6
/** Further than this and the report describes someone else's sky. */
const MAX_DISTANCE_KM = 60
/** Reports older than this are stale. */
const MAX_AGE_MS = 2.5 * 3600 * 1000

const FEET = 0.3048
const OKTAS = { FEW: 0.19, SCT: 0.44, BKN: 0.75, OVC: 1, VV: 1 }
const WEATHER_CODES = new Set([
  'DZ', 'RA', 'SN', 'SG', 'IC', 'PL', 'GR', 'GS', 'UP',
  'BR', 'FG', 'FU', 'VA', 'DU', 'SA', 'HZ', 'PY', 'PO', 'SQ', 'FC', 'SS', 'DS',
  'MI', 'PR', 'BC', 'DR', 'BL', 'SH', 'TS', 'FZ',
])

/** Visibility in metres from "10SM", "1 1/2SM", "M1/4SM", "9999", "0800" or CAVOK. */
function parseVisibility(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === 'CAVOK') return 10000
    if (/^\d{4}$/.test(t) && i > 2) return Math.min(Number(t), 10000)
    const sm = t.match(/^[MP]?(\d+)?(?:\/(\d+))?SM$/)
    if (sm) {
      let miles = sm[2] ? Number(sm[1]) / Number(sm[2]) : Number(sm[1])
      if (/^\d+$/.test(tokens[i - 1] ?? '') && sm[2]) miles += Number(tokens[i - 1])
      return Math.round(miles * 1609)
    }
  }
  return undefined
}

function isWeatherToken(t) {
  const body = t.replace(/^[+-]/, '')
  if (body.startsWith('VC') || body.length < 2 || body.length % 2) return false
  const pairs = body.match(/.{2}/g)
  return pairs.every((p) => WEATHER_CODES.has(p))
}

/** Report text → the `observed` reading composeSky expects. */
export function parseMetar(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const tokens = raw.trim().split(/\s+/)
  const end = tokens.indexOf('RMK')
  const body = end === -1 ? tokens : tokens.slice(0, end)

  const layers = []
  let clear = false
  for (const t of body) {
    if (/^(SKC|CLR|NCD|NSC|CAVOK)$/.test(t)) clear = true
    const m = t.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?$/)
    if (m) layers.push({ cover: OKTAS[m[1]], base: Number(m[2]) * 100 * FEET, convective: m[3] ?? null })
  }

  return {
    station: tokens[0] === 'METAR' || tokens[0] === 'SPECI' ? tokens[1] : tokens[0],
    clear: clear && layers.length === 0,
    layers,
    visibility: parseVisibility(body),
    weather: body.filter(isWeatherToken),
  }
}

/** The nearest fresh report within reach, or null. */
export function pickNearest(reports, lat, lon, now = Date.now()) {
  let best = null
  for (const r of Array.isArray(reports) ? reports : []) {
    if (!Number.isFinite(r?.lat) || !Number.isFinite(r?.lon) || typeof r.rawOb !== 'string') continue
    const observedAt = Number.isFinite(r.obsTime) ? r.obsTime * 1000 : Date.parse(r.reportTime)
    if (Number.isFinite(observedAt) && now - observedAt > MAX_AGE_MS) continue
    const d = distanceKm({ lat, lon }, r)
    if (d <= MAX_DISTANCE_KM && (!best || d < best.d)) best = { d, r }
  }
  return best ? parseMetar(best.r.rawOb) : null
}

export async function fetchObserved(lat, lon, { fetch, now = Date.now() } = {}) {
  const url = new URL(METAR)
  const bbox = [lat - SEARCH_DEG, lon - SEARCH_DEG, lat + SEARCH_DEG, lon + SEARCH_DEG]
  url.searchParams.set('bbox', bbox.map((v) => v.toFixed(2)).join(','))
  url.searchParams.set('format', 'json')
  return pickNearest(await fetchJson(url, { fetch }), lat, lon, now)
}
