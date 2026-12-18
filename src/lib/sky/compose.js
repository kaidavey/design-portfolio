/**
 * Turns normalized readings into a SkyState. Pure: the server calls it with
 * live data, the `?weather=` presets call it with made-up data, and tests
 * call it with fixtures, so all three go through the same rules.
 *
 *   composeSky({ model, observed, towardSun, aerosol }) → SkyState
 *
 * `model` and `observed` are described in clouds.js. In addition:
 *   model.visibility (m), model.wind = { surface, aloft }
 *   observed.visibility (m), observed.weather = ['-RA', 'BR', ...]
 */

import { inferLayers } from './clouds.js'
import { forecastSunset } from './sunset.js'
import { bandCover, CLEAR_SKY, sanitizeSkyState } from './state.js'

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/** WMO weather code → what is falling and how hard. */
export function precipitationFromCode(code) {
  if (code >= 95) return { type: 'rain', intensity: code === 95 ? 0.75 : 0.9, storm: code === 95 ? 0.8 : 1 }
  if (code >= 51 && code <= 57) return { type: 'drizzle', intensity: [51, 56].includes(code) ? 0.2 : 0.35 }
  if ([61, 66, 80].includes(code)) return { type: 'rain', intensity: 0.4 }
  if ([63, 81].includes(code)) return { type: 'rain', intensity: 0.65 }
  if ([65, 67, 82].includes(code)) return { type: 'rain', intensity: 0.9 }
  if ([71, 77, 85].includes(code)) return { type: 'snow', intensity: 0.4 }
  if (code === 73) return { type: 'snow', intensity: 0.65 }
  if ([75, 86].includes(code)) return { type: 'snow', intensity: 0.9 }
  return { type: 'none', intensity: 0 }
}

/** METAR present-weather tokens ('-RA', '+TSRA', 'SN', 'FG') → the same shape. */
export function precipitationFromMetar(tokens = []) {
  let result = { type: 'none', intensity: 0, storm: 0 }
  for (const token of tokens) {
    const intensity = token.startsWith('+') ? 0.9 : token.startsWith('-') ? 0.35 : 0.6
    const storm = token.includes('TS') ? 0.9 : 0
    const type = token.includes('SN') || token.includes('SG') || token.includes('PL')
      ? 'snow'
      : token.includes('RA') || token.includes('SH')
        ? 'rain'
        : token.includes('DZ')
          ? 'drizzle'
          : null
    if (storm > result.storm) result.storm = storm
    if (type && intensity >= result.intensity) result = { ...result, type, intensity }
  }
  return result
}

/** Visibility under 1 km is fog; under 5 km it is mist and haze. */
function fogFromVisibility(visibility) {
  if (!Number.isFinite(visibility)) return 0
  if (visibility < 1000) return clamp01(1 - visibility / 1000) * 0.6 + 0.4
  if (visibility < 5000) return clamp01((5000 - visibility) / 4000) * 0.35
  return 0
}

function conditionOf(state, fogCode) {
  if (state.storm >= 0.5) return 'storm'
  if (state.precipitation.type !== 'none') return state.precipitation.type
  if (state.fog >= 0.5 || fogCode) return 'fog'
  const low = bandCover(state, 'low')
  const mid = bandCover(state, 'mid')
  const any = Math.max(low, mid, bandCover(state, 'high'))
  if (1 - (1 - low) * (1 - mid) >= 0.85) return 'cloudy'
  if (any >= 0.25) return 'partly cloudy'
  return 'clear'
}

export function composeSky({ model = null, observed = null, towardSun = null, aerosol = null } = {}) {
  const code = Number.isFinite(model?.weatherCode) ? model.weatherCode : 0
  const fromModel = precipitationFromCode(code)
  const fromMetar = observed ? precipitationFromMetar(observed.weather) : null
  // The airport report is an observation: if it has one, it wins.
  const precip = fromMetar && (fromMetar.type !== 'none' || fromMetar.storm) ? fromMetar : fromModel

  const visibility = observed?.visibility ?? model?.visibility ?? CLEAR_SKY.visibility
  const fogCode = code === 45 || code === 48 || (observed?.weather ?? []).some((t) => t.includes('FG'))
  const fog = Math.max(fogFromVisibility(visibility), fogCode ? 0.75 : 0)

  let layers = inferLayers(model, observed)
  // Rain and snow fall from a thick low deck, whatever the layer readings say.
  if (precip.type !== 'none' && !layers.some((l) => l.base < 2500 && l.cover >= 0.7)) {
    const base = Math.min(...layers.map((l) => l.base), 900)
    const kind = precip.storm ? 'cumulonimbus' : 'nimbostratus'
    layers = [{ kind, cover: 0.85, base, top: base + (precip.storm ? 8000 : 2500) }, ...layers.filter((l) => l.base >= 2500)]
  }

  const cover = {
    low: Math.max(0, ...layers.filter((l) => l.base < 2000).map((l) => l.cover)),
    mid: Math.max(0, ...layers.filter((l) => l.base >= 2000 && l.base < 6000).map((l) => l.cover)),
    high: Math.max(0, ...layers.filter((l) => l.base >= 6000).map((l) => l.cover)),
  }

  const aod = aerosol?.aod
  const state = sanitizeSkyState({
    layers,
    precipitation: precip,
    storm: precip.storm ?? 0,
    fog,
    // Aerosol optical depth reads as haze; without it, guess from visibility.
    haze: Number.isFinite(aod) ? clamp01(aod / 0.6) : clamp01(0.1 + (1 - visibility / 20000) * 0.5),
    visibility,
    wind: model?.wind ?? CLEAR_SKY.wind,
    sunset: forecastSunset({ cover, towardSun, aerosol }),
    sources: [model && 'model', observed && `metar:${observed.station ?? '?'}`, aerosol && 'air-quality', towardSun?.length && 'horizon']
      .filter(Boolean),
  })
  state.condition = conditionOf(state, fogCode)
  return state
}
