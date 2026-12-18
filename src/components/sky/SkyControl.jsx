import { useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '../../contexts/ThemeContext'
import { sunDay } from '../../lib/sun'

const W = 300
const H = 110
const PAD_X = 10
const PAD_Y = 14

function formatTime(ms, timeZone) {
  return new Date(ms).toLocaleTimeString('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  })
}

/**
 * The sun's path through the visitor's day, with a dot at the moment the sky
 * is showing. Drag along it to preview any other time of day.
 */
function SunCurve() {
  const { location, now, time, previewTime, setPreviewTime, setMode } = useTheme()
  const svgRef = useRef(null)

  // Recompute only when the day or the place changes, not on every tick.
  const dayKey = new Date(now).toDateString()
  const day = useMemo(
    () => sunDay(new Date(now), location.lat, location.lon, location.timeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayKey, location.lat, location.lon, location.timeZone]
  )

  const alts = day.points.map((p) => p.alt)
  const maxAlt = Math.max(10, ...alts)
  const minAlt = Math.min(-10, ...alts)
  const span = 24 * 3600000
  const x = (t) => PAD_X + ((t - day.start) / span) * (W - PAD_X * 2)
  const y = (alt) => PAD_Y + ((maxAlt - alt) / (maxAlt - minAlt)) * (H - PAD_Y * 2)

  const path = day.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.alt).toFixed(1)}`).join(' ')

  const clampedTime = Math.min(day.start + span, Math.max(day.start, time))
  const nearest = day.points.reduce((best, p) =>
    Math.abs(p.t - clampedTime) < Math.abs(best.t - clampedTime) ? p : best
  )
  const dotX = x(clampedTime)
  const dotY = y(nearest.alt)
  const horizonY = y(0)
  const isUp = nearest.alt > 0

  const timeAt = (clientX) => {
    const rect = svgRef.current.getBoundingClientRect()
    const fx = ((clientX - rect.left) / rect.width) * W
    const f = Math.min(1, Math.max(0, (fx - PAD_X) / (W - PAD_X * 2)))
    return day.start + f * span
  }

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setMode('live')
    setPreviewTime(timeAt(e.clientX))
  }
  const onPointerMove = (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    setPreviewTime(timeAt(e.clientX))
  }

  const labelX = Math.min(W - 40, Math.max(40, dotX))

  return (
    <div className="sky-control__curve">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        aria-label="Preview the sky at another time of day"
        aria-valuemin={0}
        aria-valuemax={1440}
        aria-valuenow={Math.round((clampedTime - day.start) / 60000)}
        aria-valuetext={formatTime(clampedTime, location.timeZone)}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={(e) => {
          const stepMs = (e.shiftKey ? 60 : 15) * 60000
          if (e.key === 'ArrowRight') setPreviewTime(Math.min(day.start + span, time + stepMs))
          else if (e.key === 'ArrowLeft') setPreviewTime(Math.max(day.start, time - stepMs))
          else return
          e.preventDefault()
          setMode('live')
        }}
      >
        <line
          x1={PAD_X}
          x2={W - PAD_X}
          y1={horizonY}
          y2={horizonY}
          className="sky-control__horizon"
        />
        <path d={path} className="sky-control__path" />
        <text x={labelX} y={Math.max(11, dotY - 14)} textAnchor="middle" className="sky-control__label">
          {formatTime(clampedTime, location.timeZone)}
        </text>
        <circle
          cx={dotX}
          cy={dotY}
          r={isUp ? 6 : 4.5}
          className={isUp ? 'sky-control__sun' : 'sky-control__moon'}
        />
      </svg>
      <div className="sky-control__meta">
        <span>{day.sunrise ? `↑ ${formatTime(day.sunrise, location.timeZone)}` : ''}</span>
        {previewTime !== null ? (
          <button type="button" className="sky-control__now" onClick={() => setPreviewTime(null)}>
            Back to now
          </button>
        ) : (
          <span>Drag to change the time</span>
        )}
        <span>{day.sunset ? `↓ ${formatTime(day.sunset, location.timeZone)}` : ''}</span>
      </div>
    </div>
  )
}

/**
 * Bottom-right clock pill. Opens a panel to pick Light, Dark or Live, where
 * Live follows the real sky over the visitor's location.
 */
export default function SkyControl() {
  const { mode, setMode, time, location, setPreviewTime } = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Closing the panel lets go of any preview and returns to the real time.
  useEffect(() => {
    if (!open) setPreviewTime(null)
  }, [open, setPreviewTime])

  return (
    <div ref={rootRef} className="sky-control">
      {open && (
        <div className="sky-control__panel glass" role="dialog" aria-label="Sky and theme">
          <div className="sky-control__modes" role="radiogroup" aria-label="Theme">
            {['light', 'dark', 'live'].map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={`sky-control__mode ${mode === m ? 'is-active' : ''}`}
                onClick={() => setMode(m)}
              >
                {m[0].toUpperCase() + m.slice(1)}
                {m === 'live' && <span className="sky-control__live-dot" />}
              </button>
            ))}
          </div>
          <SunCurve />
        </div>
      )}
      <button
        type="button"
        className="sky-control__clock glass"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {mode === 'live' && <span className="sky-control__live-dot" />}
        {formatTime(time, location.timeZone)}
      </button>
    </div>
  )
}
