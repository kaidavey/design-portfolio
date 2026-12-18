/**
 * Sky colours as a function of the sun's altitude. Stops are blended in
 * OKLab so the in-between colours stay clean instead of going muddy.
 */

const STOPS = [
  { alt: -90, top: '#020309', mid: '#05070f', bottom: '#0a0e1c', stars: 1 },
  { alt: -18, top: '#03050d', mid: '#080c1d', bottom: '#11172e', stars: 1 },
  { alt: -12, top: '#070b24', mid: '#141a3e', bottom: '#262a52', stars: 0.75 },
  { alt: -6, top: '#17224f', mid: '#3e4479', bottom: '#7f6488', stars: 0.3 },
  { alt: -2, top: '#33498a', mid: '#8478a6', bottom: '#ec9670', stars: 0.05 },
  { alt: 2, top: '#5a82c4', mid: '#a9bad6', bottom: '#f4b17c', stars: 0 },
  { alt: 8, top: '#5f93d6', mid: '#a6c8e6', bottom: '#f1cfa4', stars: 0 },
  { alt: 20, top: '#4d8fe0', mid: '#93c3ee', bottom: '#d6e8f6', stars: 0 },
  { alt: 90, top: '#3f82dc', mid: '#86bbee', bottom: '#d2e6f7', stars: 0 },
]

function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
}

function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => {
    const c = Math.min(1, Math.max(0, v))
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  })
  return rgb
}

const toCss = (rgb) => `rgb(${rgb.map((c) => Math.round(c * 255)).join(' ')})`

const LAB_STOPS = STOPS.map((s) => ({
  ...s,
  top: linearToOklab(hexToLinear(s.top)),
  mid: linearToOklab(hexToLinear(s.mid)),
  bottom: linearToOklab(hexToLinear(s.bottom)),
}))

const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f)

/** Colours, star visibility and horizon glow for a given sun altitude. */
export function skyAt(alt) {
  const clamped = Number.isFinite(alt) ? Math.max(-90, Math.min(90, alt)) : 0
  let i = 1
  while (i < LAB_STOPS.length - 1 && LAB_STOPS[i].alt < clamped) i++
  const a = LAB_STOPS[i - 1]
  const b = LAB_STOPS[i]
  const f = (clamped - a.alt) / (b.alt - a.alt)

  const top = oklabToRgb(mix(a.top, b.top, f))
  const mid = oklabToRgb(mix(a.mid, b.mid, f))
  const bottom = oklabToRgb(mix(a.bottom, b.bottom, f))

  return {
    alt: clamped,
    top: toCss(top),
    mid: toCss(mid),
    bottom: toCss(bottom),
    // The same colours as 0–1 channels, for the weather shader.
    rgb: { top, mid, bottom },
    // 0 at night, 1 in full daylight.
    light: Math.min(1, Math.max(0, (clamped + 8) / 18)),
    stars: a.stars + (b.stars - a.stars) * f,
    // Strongest right around sunrise and sunset.
    glow: Math.max(0, 1 - Math.abs(clamped - 1) / 9),
  }
}

/** Below this altitude the site switches to its dark theme in Live mode. */
export const DARK_BELOW = -3

/** Fixed altitudes the sky shows in the manual Light and Dark modes. */
export const FIXED_ALTITUDE = { light: 12, dark: -30 }
