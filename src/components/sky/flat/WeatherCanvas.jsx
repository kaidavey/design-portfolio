import { useEffect, useRef } from 'react'
import { VERTEX, FRAGMENT } from './weatherShader.js'

const UNIFORMS = [
  'uRes', 'uTime', 'uLow', 'uMidC', 'uHigh', 'uRain', 'uSnow', 'uFog', 'uStorm', 'uFlash',
  'uSunAlt', 'uLight', 'uSunset', 'uHorizon', 'uWarmth', 'uWind', 'uTrail', 'uTrailAge', 'uTop', 'uMid', 'uBottom',
]

const LAYERS = ['low', 'mid', 'high', 'rain', 'snow', 'fog', 'storm', 'sunset', 'horizon', 'warmth']

// Contrails: a plane crosses every minute or two in fair daylight. Its line
// takes ~20 s to draw across, then spreads and fades over ~50 s.
const TRAIL_DRAW_S = 20
const TRAIL_FADE_S = 50

function newTrail() {
  const fromLeft = Math.random() < 0.5
  return {
    x: fromLeft ? -0.05 : 1.05,
    y: 0.55 + Math.random() * 0.4,
    angle: (fromLeft ? 0 : Math.PI) + (Math.random() - 0.5) * 0.7,
    born: null,
  }
}

// Rendered below full resolution: the weather is soft, and this keeps the
// fragment shader cheap on large and high-density screens.
const RENDER_SCALE = 0.75
const MAX_DPR = 1.5

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[weather] shader failed to compile', gl.getShaderInfoLog(shader))
    return null
  }
  return shader
}

function createProgram(gl) {
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  if (!vs || !fs) return null
  const program = gl.createProgram()
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  return program
}

/** Wind in km/h, from a compass bearing, to a drift vector on screen. */
function windVector(speed, fromDegrees) {
  const strength = Math.min(2.2, Math.max(0.25, speed / 15))
  const rad = (fromDegrees * Math.PI) / 180
  return [-Math.sin(rad) * strength, -Math.cos(rad) * strength]
}

/**
 * The weather layer. `weather` is a SkyState flattened by toFlatWeather; `skyRef` is kept
 * current by the sky with its colours, so clouds take on the time of day.
 * Values ease toward each new reading instead of jumping.
 */
export default function WeatherCanvas({ weather, skyRef }) {
  const canvasRef = useRef(null)
  const target = useRef(weather)
  useEffect(() => {
    target.current = weather
  }, [weather])

  useEffect(() => {
    const canvas = canvasRef.current
    const gl = canvas?.getContext?.('webgl', { premultipliedAlpha: true, alpha: true, antialias: false })
    if (!gl) return
    const program = createProgram(gl)
    if (!program) return

    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const u = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]))
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, MAX_DPR) * RENDER_SCALE
      canvas.width = Math.max(1, Math.round(window.innerWidth * scale))
      canvas.height = Math.max(1, Math.round(window.innerHeight * scale))
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    resize()
    window.addEventListener('resize', resize)

    // Start from the first reading rather than easing in from nothing.
    const shown = Object.fromEntries(LAYERS.map((key) => [key, weather[key] ?? 0]))
    shown.wind = windVector(weather.windSpeed, weather.windDirection)

    let trail = null
    let nextTrail = performance.now() + 8000 + Math.random() * 20000

    let flash = 0
    let nextStrike = performance.now() + 3000
    let last = performance.now()
    let frame
    let idle = false

    const draw = (ms) => {
      const dt = Math.min(0.1, (ms - last) / 1000)
      last = ms
      const t = target.current
      const k = 1 - Math.exp(-dt * 0.8)
      for (const key of LAYERS) {
        shown[key] += ((t[key] ?? 0) - shown[key]) * k
      }
      const wind = windVector(t.windSpeed, t.windDirection)
      shown.wind = shown.wind.map((v, i) => v + (wind[i] - v) * k)

      // Lightning: an irregular double flash every few seconds in a storm.
      if (shown.storm > 0.5 && !reduced && ms > nextStrike) {
        flash = 1
        nextStrike = ms + 3500 + Math.random() * 9000
      }
      flash = Math.max(0, flash - dt * 3.2)
      const flicker = flash > 0 ? flash * (0.6 + 0.4 * Math.sin(ms * 0.06)) : 0

      // Contrails only show in mostly clear daylight with little low cloud.
      const sky = skyRef.current
      const fair = sky.light > 0.4 && shown.low < 0.6 && shown.high < 0.7 && shown.rain + shown.snow + shown.fog < 0.05
      if (!trail && fair && !reduced && ms > nextTrail) trail = { ...newTrail(), born: ms }
      let trailHead = 0
      let trailAge = 1
      if (trail) {
        const age = (ms - trail.born) / 1000
        trailHead = Math.min(1.6, (age / TRAIL_DRAW_S) * 1.6)
        trailAge = Math.max(0, (age - TRAIL_DRAW_S * 0.6) / TRAIL_FADE_S)
        if (trailAge >= 1) {
          trail = null
          nextTrail = ms + 45000 + Math.random() * 90000
        }
      }

      const active = shown.low + shown.mid + shown.high + shown.rain + shown.snow + shown.fog + flicker + (trail ? 1 : 0) > 0.03
      if (!active) {
        if (!idle) {
          gl.clearColor(0, 0, 0, 0)
          gl.clear(gl.COLOR_BUFFER_BIT)
          idle = true
        }
      } else {
        idle = false
        gl.uniform2f(u.uRes, canvas.width, canvas.height)
        gl.uniform1f(u.uTime, reduced ? 40 : ms / 1000)
        gl.uniform1f(u.uLow, shown.low)
        gl.uniform1f(u.uMidC, shown.mid)
        gl.uniform1f(u.uHigh, shown.high)
        gl.uniform1f(u.uRain, shown.rain)
        gl.uniform1f(u.uSnow, shown.snow)
        gl.uniform1f(u.uFog, shown.fog)
        gl.uniform1f(u.uStorm, shown.storm)
        gl.uniform1f(u.uFlash, flicker)
        gl.uniform1f(u.uSunAlt, sky.alt)
        gl.uniform1f(u.uLight, sky.light)
        gl.uniform1f(u.uSunset, shown.sunset)
        gl.uniform1f(u.uHorizon, shown.horizon)
        gl.uniform1f(u.uWarmth, shown.warmth)
        gl.uniform4f(u.uTrail, trail?.x ?? 0, trail?.y ?? 0, trail?.angle ?? 0, trailHead)
        gl.uniform1f(u.uTrailAge, trailAge)
        gl.uniform2f(u.uWind, shown.wind[0], shown.wind[1])
        gl.uniform3fv(u.uTop, sky.rgb.top)
        gl.uniform3fv(u.uMid, sky.rgb.mid)
        gl.uniform3fv(u.uBottom, sky.rgb.bottom)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
    // The loop reads the latest weather through `target`; set up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skyRef])

  return <canvas ref={canvasRef} className="sky__weather" />
}
