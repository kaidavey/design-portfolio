import { useEffect, useRef } from 'react'
import { TreeEngine } from './TreeEngine.js'

/** Leaves in the wind: 30 fps is smooth and halves the battery cost. */
const FRAME_INTERVAL_MS = 1000 / 30

/**
 * React wrapper around TreeEngine: mounts it on a transparent canvas over
 * the sky, feeds it the sun, sky and season, and animates only while there
 * is wind to show (or not at all with reduced motion). Pauses in background
 * tabs. Loaded lazily; `onFail` hides the tree if it can't run here.
 */
export default function TreeLayer({ sky, sun, facing, season, quality, still = false, onReady, onFail }) {
  const canvasRef = useRef(null)
  const engineRef = useRef(null)
  const drawRef = useRef(() => {})
  const callbacks = useRef({ onReady, onFail })
  useEffect(() => {
    callbacks.current = { onReady, onFail }
  }, [onReady, onFail])

  useEffect(() => {
    const canvas = canvasRef.current
    let engine
    try {
      engine = new TreeEngine(canvas, { quality })
    } catch (error) {
      callbacks.current.onFail?.(error)
      return
    }
    engineRef.current = engine
    let frame = null
    let last = 0
    let loaded = false
    let cancelled = false

    const loop = (time) => {
      frame = null
      if (time - last >= FRAME_INTERVAL_MS - 2) {
        engine.render(time)
        last = time
      }
      if (engine.animated && !still) frame = requestAnimationFrame(loop)
    }
    // Draw once now, and keep going while the wind moves the leaves.
    const draw = () => {
      if (!loaded || cancelled || document.hidden || frame !== null) return
      frame = requestAnimationFrame(loop)
    }
    drawRef.current = draw
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
    }
    const onVisibility = () => (document.hidden ? stop() : draw())
    const onResize = () => {
      engine.resize()
      draw()
    }
    const onLost = (event) => {
      event.preventDefault()
      callbacks.current.onFail?.(new Error('WebGL context lost'))
    }

    engine.ready.then(
      () => {
        if (cancelled) return
        loaded = true
        draw()
        requestAnimationFrame(() => callbacks.current.onReady?.())
      },
      (error) => callbacks.current.onFail?.(error),
    )
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('resize', onResize)
    canvas.addEventListener('webglcontextlost', onLost)
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('webglcontextlost', onLost)
      engine.dispose()
      engineRef.current = null
    }
  }, [quality, still])

  useEffect(() => {
    engineRef.current?.setView({ facing, sun })
    drawRef.current()
  }, [facing, sun, quality])

  useEffect(() => {
    engineRef.current?.setSky(sky)
    drawRef.current()
  }, [sky, quality])

  useEffect(() => {
    engineRef.current?.setSeason(season)
    drawRef.current()
  }, [season, quality])

  return <canvas ref={canvasRef} className="tree__canvas" aria-hidden="true" />
}
