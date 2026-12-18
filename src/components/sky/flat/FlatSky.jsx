import { useEffect, useMemo, useRef } from 'react'
import { skyAt } from '../../../lib/sky/palette.js'
import StarField from './StarField.jsx'
import WeatherCanvas from './WeatherCanvas.jsx'
import { toFlatWeather } from './toFlatWeather.js'

const EASE_MS = 1400
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * The lightweight sky: a CSS gradient picked by sun altitude, stars, and a
 * 2D WebGL weather layer. Shown on devices that can't run the volumetric
 * sky, and while it loads. When the altitude changes the colours ease to the
 * new value; they are written straight to CSS variables so the animation
 * never re-renders React.
 */
export default function FlatSky({ altitude, sky }) {
  const weather = useMemo(() => toFlatWeather(sky), [sky])
  const rootRef = useRef(null)
  const shown = useRef(altitude)
  const starsRef = useRef(skyAt(altitude).stars)
  // The palette as currently shown, read every frame by the weather layer.
  const paletteRef = useRef(skyAt(altitude))

  useEffect(() => {
    const el = rootRef.current
    if (!el) return

    const paint = (alt) => {
      const palette = skyAt(alt)
      el.style.setProperty('--sky-top', palette.top)
      el.style.setProperty('--sky-mid', palette.mid)
      el.style.setProperty('--sky-bottom', palette.bottom)
      el.style.setProperty('--sky-glow', palette.glow.toFixed(3))
      // Cloud cover hides the stars.
      const cover = Math.max(weather.low, weather.mid, weather.high * 0.6)
      starsRef.current = palette.stars * (1 - Math.min(1, cover * 1.1 + weather.fog))
      paletteRef.current = palette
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
  }, [altitude, weather])

  return (
    <div ref={rootRef} className="sky sky--flat" aria-hidden="true">
      <div className="sky__gradient" />
      <StarField opacityRef={starsRef} />
      <div className="sky__drift sky__drift--a" />
      <div className="sky__drift sky__drift--b" />
      <div className="sky__glow" />
      <WeatherCanvas weather={weather} skyRef={paletteRef} />
    </div>
  )
}
