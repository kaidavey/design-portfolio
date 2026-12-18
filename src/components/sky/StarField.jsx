import { useEffect, useRef } from 'react'

const STARS_PER_MEGAPIXEL = 260

function makeStars(width, height) {
  const count = Math.round((width * height * STARS_PER_MEGAPIXEL) / 1e6)
  return Array.from({ length: count }, () => ({
    x: Math.random(),
    // Fewer stars near the horizon, where the sky is brighter.
    y: Math.random() ** 1.4,
    r: Math.random() < 0.08 ? 1.3 + Math.random() * 0.6 : 0.5 + Math.random() * 0.6,
    base: 0.35 + Math.random() * 0.65,
    speed: 0.4 + Math.random() * 1.4,
    phase: Math.random() * Math.PI * 2,
  }))
}

/**
 * Twinkling stars on a canvas. Reads its overall opacity from a ref the sky
 * keeps current, and stops drawing entirely while the stars are invisible.
 */
export default function StarField({ opacityRef }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext?.('2d')
    if (!ctx) return

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let stars = []
    let width = 0
    let height = 0
    let drawnBlank = false

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      stars = makeStars(width, height)
      drawnBlank = false
    }

    let frame
    const draw = (ms) => {
      const alpha = opacityRef.current
      if (alpha <= 0.01) {
        if (!drawnBlank) ctx.clearRect(0, 0, width, height)
        drawnBlank = true
      } else {
        drawnBlank = false
        ctx.clearRect(0, 0, width, height)
        const t = ms / 1000
        // A very slow sideways drift, like the sky turning.
        const drift = reduced ? 0 : (t * 1.5) % width
        for (const s of stars) {
          const twinkle = reduced ? 1 : 0.7 + 0.3 * Math.sin(t * s.speed + s.phase)
          ctx.globalAlpha = alpha * s.base * twinkle
          ctx.fillStyle = '#fff'
          const x = (s.x * width + drift) % width
          ctx.beginPath()
          ctx.arc(x, s.y * height, s.r, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
      frame = requestAnimationFrame(draw)
    }

    resize()
    window.addEventListener('resize', resize)
    frame = requestAnimationFrame(draw)

    return () => {
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(frame)
    }
  }, [opacityRef])

  return <canvas ref={canvasRef} className="sky__stars" />
}
