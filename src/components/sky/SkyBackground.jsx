import { useEffect, useRef } from 'react'
import { useTheme } from '../../contexts/ThemeContext'
import { skyAt } from '../../lib/sky'
import StarField from './StarField'

const EASE_MS = 1400
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * The full-screen live sky. The sun's altitude drives every colour; when it
 * changes (a mode switch, a scrub on the sun curve) the sky eases to the new
 * value instead of cutting. Colours are written straight to CSS variables on
 * the element so the animation never re-renders React.
 */
export default function SkyBackground() {
  const { altitude } = useTheme()
  const rootRef = useRef(null)
  const shown = useRef(altitude)
  const starsRef = useRef(skyAt(altitude).stars)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return

    const paint = (alt) => {
      const sky = skyAt(alt)
      el.style.setProperty('--sky-top', sky.top)
      el.style.setProperty('--sky-mid', sky.mid)
      el.style.setProperty('--sky-bottom', sky.bottom)
      el.style.setProperty('--sky-glow', sky.glow.toFixed(3))
      starsRef.current = sky.stars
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
  }, [altitude])

  return (
    <div ref={rootRef} className="sky" aria-hidden="true">
      <div className="sky__gradient" />
      <StarField opacityRef={starsRef} />
      <div className="sky__drift sky__drift--a" />
      <div className="sky__drift sky__drift--b" />
      <div className="sky__glow" />
    </div>
  )
}
