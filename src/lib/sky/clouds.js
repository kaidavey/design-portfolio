/**
 * Works out which clouds are in the sky from weather data.
 *
 * Two kinds of input, both already normalized by their source adapters:
 *
 * `model` — the weather model at the visitor's point (Open-Meteo):
 *   {
 *     cover: { low, mid, high },            // 0–1 per band
 *     cape, liftedIndex,                    // stability (J/kg, K)
 *     temperature, dewPoint,                // °C at 2 m
 *     levels: [{ pressure, height, rh }],   // hPa, m above ground, %
 *     weatherCode, precipitation,           // WMO code, mm/h
 *   }
 *
 * `observed` — the nearest airport report (METAR), or null:
 *   {
 *     clear: boolean,                       // "no cloud below ~3.7 km"
 *     layers: [{ cover, base, convective }],// convective: 'CB' | 'TCU' | null
 *   }
 *
 * Observation beats the model where it can see (low and mid cloud); the
 * model alone knows about high cloud and why a cloud has the shape it has.
 */

import { BANDS, bandOf, CLOUD_KINDS } from './state.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback)

/** How much weight an airport report gets against the model. */
const OBSERVED_WEIGHT = 0.7
/** Airport ceilometers can't see above about 12,000 ft. */
const OBSERVED_CEILING = 3700

/** Lifting condensation level: where rising air first makes cloud (≈125 m per °C of dew-point spread). */
export function condensationLevel(temperature, dewPoint) {
  if (!Number.isFinite(temperature) || !Number.isFinite(dewPoint)) return null
  return clamp(125 * Math.max(0, temperature - dewPoint), 150, 1900)
}

/** Height of the most humid model level between two heights, or null. */
function humidPeak(levels, lo, hi) {
  let best = null
  for (const level of levels ?? []) {
    if (!Number.isFinite(level?.height) || !Number.isFinite(level?.rh)) continue
    if (level.height < lo || level.height >= hi) continue
    if (!best || level.rh > best.rh) best = level
  }
  return best?.height ?? null
}

function blend(modelCover, observedCover, observedSees) {
  if (!observedSees) return modelCover
  return OBSERVED_WEIGHT * observedCover + (1 - OBSERVED_WEIGHT) * modelCover
}

function observedInBand(observed, band) {
  const layers = (observed?.layers ?? []).filter((l) => bandOf(l.base) === band)
  return {
    cover: layers.reduce((m, l) => Math.max(m, l.cover), 0),
    base: layers.length ? Math.min(...layers.map((l) => l.base)) : null,
    convective: layers.find((l) => l.convective === 'CB')?.convective ?? layers.find((l) => l.convective)?.convective ?? null,
  }
}

const isStormCode = (code) => code >= 95
const isPrecipCode = (code) => (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95

/**
 * The low band's cloud kind. Unstable air builds heaps (cumulus, and storm
 * towers when it's very unstable); stable air spreads into sheets
 * (stratocumulus, and flat stratus when the deck is low and solid).
 */
function lowKind({ cover, base, cape, liftedIndex, code, convective }) {
  if (convective === 'CB' || isStormCode(code)) return 'cumulonimbus'
  if (isPrecipCode(code) && cover >= 0.7) return 'nimbostratus'
  const unstable = cape >= 250 || liftedIndex < -1 || convective === 'TCU'
  if (unstable && cover < 0.8) return 'cumulus'
  if (cover >= 0.85 && base < 600) return 'stratus'
  if (cover >= 0.45) return 'stratocumulus'
  return 'cumulus'
}

/** How deep a low cloud grows. Heaps grow with the energy available (CAPE). */
function lowDepth(kind, cape, convective) {
  if (kind === 'cumulus') {
    const depth = 400 + Math.min(cape, 2500) * 0.9
    return convective === 'TCU' ? Math.max(depth, 3500) : depth
  }
  if (kind === 'cumulonimbus') return clamp(6000 + cape * 1.5, 6000, 11000)
  return CLOUD_KINDS[kind].depth
}

/** Infers up to three cloud layers (low, mid, high) from model and observation. */
export function inferLayers(model, observed = null) {
  const cover = model?.cover ?? {}
  const levels = model?.levels ?? []
  const cape = num(model?.cape, 0)
  const liftedIndex = num(model?.liftedIndex, 5)
  const code = num(model?.weatherCode, 0)
  const sees = Boolean(observed)
  const layers = []

  // Low.
  const obsLow = observedInBand(observed, 'low')
  const low = clamp(blend(num(cover.low, 0), obsLow.cover, sees), 0, 1)
  if (low > 0.02 || obsLow.convective) {
    const base = obsLow.base ?? condensationLevel(model?.temperature, model?.dewPoint) ?? 800
    const kind = lowKind({ cover: low, base, cape, liftedIndex, code, convective: obsLow.convective })
    layers.push({ kind, cover: Math.max(low, kind === 'cumulonimbus' ? 0.35 : 0), base, top: base + lowDepth(kind, cape, obsLow.convective) })
  }

  // Mid. The airport sees only the bottom of this band, so a "clear" report
  // says nothing about it; only a reported layer counts.
  const obsMid = observedInBand(observed, 'mid')
  const midSeen = obsMid.base !== null && obsMid.base < OBSERVED_CEILING
  const mid = clamp(blend(num(cover.mid, 0), obsMid.cover, midSeen), 0, 1)
  if (mid > 0.02) {
    const base = obsMid.base ?? humidPeak(levels, BANDS.mid, BANDS.high) ?? 3500
    const kind = mid >= 0.8 ? 'altostratus' : 'altocumulus'
    layers.push({ kind, cover: mid, base, top: base + CLOUD_KINDS[kind].depth })
  }

  // High: model only.
  const high = clamp(num(cover.high, 0), 0, 1)
  if (high > 0.02) {
    const base = humidPeak(levels, BANDS.high, 14000) ?? 8500
    const kind = high >= 0.75 ? 'cirrostratus' : 'cirrus'
    layers.push({ kind, cover: high, base, top: base + CLOUD_KINDS[kind].depth })
  }

  return layers
}
