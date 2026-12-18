import { useTheme } from '../../contexts/ThemeContext'
import { moonPhase } from '../../lib/sun'
import { DARK_BELOW } from '../../lib/sky'

const R = 46

/** The lit part of the moon as an SVG path, for a phase in [0, 1). */
function litPath(phase, r = R, c = 50) {
  const rx = r * Math.abs(Math.cos(phase * 2 * Math.PI))
  const waxing = phase < 0.5
  const outerSweep = waxing ? 1 : 0
  const innerSweep = waxing ? (phase < 0.25 ? 0 : 1) : phase > 0.75 ? 1 : 0
  return `M ${c} ${c - r} A ${r} ${r} 0 0 ${outerSweep} ${c} ${c + r} A ${rx} ${r} 0 0 ${innerSweep} ${c} ${c - r} Z`
}

function Moon({ phase }) {
  return (
    <svg viewBox="0 0 100 100" className="celestial__moon">
      <defs>
        <radialGradient id="moon-lit" cx="40%" cy="38%" r="70%">
          <stop offset="0%" stopColor="#fbfaf4" />
          <stop offset="100%" stopColor="#d9d6cb" />
        </radialGradient>
        <clipPath id="moon-clip">
          <path d={litPath(phase)} />
        </clipPath>
      </defs>
      <circle cx="50" cy="50" r={R} fill="rgb(255 255 255 / 0.06)" />
      <g clipPath="url(#moon-clip)">
        <circle cx="50" cy="50" r={R} fill="url(#moon-lit)" />
        <circle cx="38" cy="36" r="9" fill="rgb(0 0 0 / 0.07)" />
        <circle cx="60" cy="58" r="12" fill="rgb(0 0 0 / 0.06)" />
        <circle cx="62" cy="30" r="5" fill="rgb(0 0 0 / 0.06)" />
        <circle cx="34" cy="64" r="6" fill="rgb(0 0 0 / 0.05)" />
      </g>
    </svg>
  )
}

/**
 * The hero's centrepiece: the sun by day, the real phase of the moon by
 * night. It sits a little higher the higher the sun is.
 */
export default function Celestial() {
  const { altitude, time, weather } = useTheme()
  const isNight = altitude < DARK_BELOW
  const lift = Math.max(-1, Math.min(1, altitude / 45)) * 18
  const nearHorizon = Math.max(0, 1 - Math.abs(altitude) / 12)
  // Heavy cloud, fog and rain veil the sun or moon.
  const veil = Math.min(
    0.85,
    Math.max(0, (weather.cloud - 0.5) * 1.4) + weather.fog * 0.6 + weather.rain * 0.3 + weather.snow * 0.3
  )

  return (
    <div className="celestial" style={{ transform: `translateY(${-lift}px)` }} aria-hidden="true">
      <div
        className="celestial__sun"
        style={{
          opacity: isNight ? 0 : 1 - veil,
          '--sun-warmth': nearHorizon.toFixed(3),
          filter: `blur(${veil * 8}px)`,
        }}
      />
      <div className="celestial__moon-wrap" style={{ opacity: isNight ? 1 - veil : 0, filter: `blur(${veil * 6}px)` }}>
        <Moon phase={moonPhase(new Date(time))} />
      </div>
    </div>
  )
}
