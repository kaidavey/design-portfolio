import { useEffect, useRef } from 'react'
import { useTheme } from '../../contexts/ThemeContext'
import { skyAt } from '../../lib/sky'
import StarField from './StarField'
import WeatherCanvas from './WeatherCanvas'

const EASE_MS = 1400
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * The full-screen live sky. The sun's altitude drives every colour; when it
 * changes (a mode switch, the clock ticking past sunset) the sky eases to the new
 * value instead of cutting. Colours are written straight to CSS variables on
 * the element so the animation never re-renders React.
 */
export default function SkyBackground() {
  const { altitude, weather } = useTheme()
  const rootRef = useRef(null)
  const shown = useRef(altitude)
  const starsRef = useRef(skyAt(altitude).stars)
  // The sky as currently shown, read every frame by the weather layer.
  const skyRef = useRef(skyAt(altitude))

  useEffect(() => {
    const el = rootRef.current
    if (!el) return

    const paint = (alt) => {
      const sky = skyAt(alt)
      el.style.setProperty('--sky-top', sky.top)
      el.style.setProperty('--sky-mid', sky.mid)
      el.style.setProperty('--sky-bottom', sky.bottom)
      el.style.setProperty('--sky-glow', sky.glow.toFixed(3))
      // Cloud cover hides the stars.
      const cover = Math.max(weather.low, weather.mid, weather.high * 0.6)
      starsRef.current = sky.stars * (1 - Math.min(1, cover * 1.1 + weather.fog))
      skyRef.current = sky
    }

    const from = shown.current
    const to = altitude
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (reduced || Math.abs(to - from) < 0.05) {
      shown.current = to
      paint(to)
      return
    }

    let frame
    const start = performance.now()
    const step = (nowMs) => {
      const t = Math.min(1, (nowMs - start) / EASE_MS)
      shown.current = from + (to - from) * easeInOut(t)
      paint(shown.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [altitude, weather.low, weather.mid, weather.high, weather.fog])

  return (
    <div ref={rootRef} className="sky" aria-hidden="true">
      <div className="sky__gradient" />
      <StarField opacityRef={starsRef} />
      <div className="sky__drift sky__drift--a" />
      <div className="sky__drift sky__drift--b" />
      <div className="sky__glow" />
      <WeatherCanvas weather={weather} skyRef={skyRef} />
    </div>
  )
}
