import { useEffect, useRef } from 'react'
import { skyAt } from '../../../lib/sky/palette.js'
import { totalCover } from '../../../lib/sky/state.js'
import StarField from '../flat/StarField.jsx'
import { VolumetricEngine } from './VolumetricEngine.js'

/** Frames to let the clouds settle (temporal upscaling) before showing them. */
const WARMUP_FRAMES = 24
/** Frames timed to decide whether this device keeps up. */
const SAMPLE_FRAMES = 60
/** Slower than this (median frame time) and the 2D sky takes over. */
const TOO_SLOW_MS = 55
/** Clouds move slowly: 30 fps is smooth and halves the battery cost. */
const FRAME_INTERVAL_MS = 1000 / 30

/**
 * React wrapper around VolumetricEngine: mounts it, feeds it the sky and the
 * sun, pauses it in background tabs, and gives up — calling `onFail` — when
 * the device can't run it or can't keep up. `onReady` fires once the first
 * settled frame is on screen. Loaded lazily, so its three.js code never
 * reaches devices that use the 2D sky. `watchdog={false}` skips the speed
 * check (for a renderer forced from the address bar); `still` renders
 * until the clouds settle and then stops (for reduced motion).
 */
export default function VolumetricSky({ sky, sun, facing, location, quality, watchdog = true, still = false, onReady, onFail }) {
  const canvasRef = useRef(null)
  const engineRef = useRef(null)
  const callbacks = useRef({ onReady, onFail })
  useEffect(() => {
    callbacks.current = { onReady, onFail }
  }, [onReady, onFail])

  // Stars aren't part of the physical model here: draw them on top, faded
  // by daylight and hidden by cloud, as the 2D sky does.
  const starsRef = useRef(0)
  useEffect(() => {
    starsRef.current = skyAt(sun.altitude).stars * (1 - Math.min(1, totalCover(sky) * 1.1 + sky.fog))
  }, [sky, sun.altitude])

  useEffect(() => {
    const canvas = canvasRef.current
    let engine
    try {
      engine = new VolumetricEngine(canvas, { quality })
    } catch (error) {
      callbacks.current.onFail?.(error)
      return
    }
    engineRef.current = engine

    let frames = 0
    const times = []
    let last = 0
    let frame = null
    let cancelled = false
    let settled = false

    const loop = (time) => {
      frame = requestAnimationFrame(loop)
      if (time - last < FRAME_INTERVAL_MS - 2) return
      const took = performance.now()
      engine.render(time)
      last = time
      frames++
      if (frames === WARMUP_FRAMES) {
        callbacks.current.onReady?.()
        // A still sky stops here, once the clouds have settled.
        if (still) {
          settled = true
          pause()
        }
      }
      if (watchdog && frames > WARMUP_FRAMES && times.length < SAMPLE_FRAMES) {
        // Time the GPU work by waiting on it once per sample.
        engine.renderer.getContext().finish()
        times.push(performance.now() - took)
        if (times.length === SAMPLE_FRAMES) {
          const median = [...times].sort((a, b) => a - b)[SAMPLE_FRAMES >> 1]
          if (median > TOO_SLOW_MS) callbacks.current.onFail?.(new Error(`too slow: ${median.toFixed(0)} ms/frame`))
        }
      }
    }
    const play = () => {
      if (frame === null && !document.hidden && !cancelled && !settled) frame = requestAnimationFrame(loop)
    }
    const pause = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
    }
    const onVisibility = () => (document.hidden ? pause() : play())
    const onResize = () => engine.resize()
    const onLost = (event) => {
      event.preventDefault()
      callbacks.current.onFail?.(new Error('WebGL context lost'))
    }

    engine.ready.then(play, (error) => callbacks.current.onFail?.(error))
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('resize', onResize)
    canvas.addEventListener('webglcontextlost', onLost)

    return () => {
      cancelled = true
      pause()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('webglcontextlost', onLost)
      engine.dispose()
      engineRef.current = null
    }
  }, [quality, watchdog, still])

  useEffect(() => {
    engineRef.current?.setView({ lat: location.lat, lon: location.lon, facing, sun })
  }, [location.lat, location.lon, facing, sun, quality])

  useEffect(() => {
    engineRef.current?.setSky(sky)
  }, [sky, quality])

  return (
    <div className="sky sky--volumetric" aria-hidden="true">
      <canvas ref={canvasRef} className="sky__volumetric" />
      <StarField opacityRef={starsRef} />
    </div>
  )
}
