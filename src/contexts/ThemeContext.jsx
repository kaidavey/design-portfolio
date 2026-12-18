import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { sunAltitude } from '../lib/sun'
import { DARK_BELOW, FIXED_ALTITUDE } from '../lib/sky'
import { weatherOverride } from '../lib/weather'

const ThemeContext = createContext()

const MODES = ['light', 'dark', 'live']
const TICK_MS = 30000

// Where the sky is shown from when the visitor's location is unknown: UCLA.
const FALLBACK_LOCATION = {
  city: null,
  lat: 34.0689,
  lon: -118.4452,
  timeZone: 'America/Los_Angeles',
  approximate: true,
}

function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_LOCATION.timeZone
  } catch {
    return FALLBACK_LOCATION.timeZone
  }
}

function validTimeZone(tz) {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// A manual light or dark choice lasts for the visit; every new visit opens
// on the live sky.
function readStoredMode() {
  try {
    const stored = sessionStorage.getItem('themeMode')
    if (MODES.includes(stored)) return stored
  } catch {
    // Storage blocked: fall through to the default.
  }
  return 'live'
}

/** The visitor's approximate location, from Vercel's IP geolocation. */
function useVisitorLocation() {
  const [location, setLocation] = useState(() => ({
    ...FALLBACK_LOCATION,
    timeZone: deviceTimeZone(),
  }))

  useEffect(() => {
    if (typeof fetch !== 'function') return
    let cancelled = false

    fetch('/api/geo')
      .then((res) => (res.ok ? res.json() : null))
      .then((geo) => {
        if (cancelled || !geo) return
        const lat = Number(geo.lat)
        const lon = Number(geo.lon)
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || geo.lat === null) return
        setLocation({
          city: geo.city || null,
          lat,
          lon,
          timeZone: validTimeZone(geo.timeZone) ? geo.timeZone : deviceTimeZone(),
          approximate: false,
        })
      })
      .catch(() => {
        // No geolocation (local dev, blocked request): keep the fallback.
      })

    return () => {
      cancelled = true
    }
  }, [])

  return location
}

const CLEAR_WEATHER = weatherOverride('clear')
const WEATHER_REFRESH_MS = 10 * 60000

/**
 * Current weather where the visitor is. `?weather=rain` (or snow, fog,
 * storm, cloudy, drizzle, clear) in the address bar overrides it for testing.
 */
function useWeather(location) {
  const [override] = useState(() =>
    typeof window === 'undefined' ? null : weatherOverride(new URLSearchParams(window.location.search).get('weather'))
  )
  const [weather, setWeather] = useState(override ?? CLEAR_WEATHER)

  useEffect(() => {
    if (override || location.approximate || typeof fetch !== 'function') return
    let cancelled = false
    const lat = location.lat.toFixed(1)
    const lon = location.lon.toFixed(1)

    const load = () =>
      fetch(`/api/weather?lat=${lat}&lon=${lon}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((w) => {
          if (cancelled || !w || typeof w.cloud !== 'number') return
          // An older cached answer may lack per-height cover: treat it as low.
          setWeather({ low: w.cloud, mid: 0, high: 0, ...w })
        })
        .catch(() => {
          // Keep whatever we had: the sky still works clear.
        })

    load()
    const id = setInterval(load, WEATHER_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [override, location.approximate, location.lat, location.lon])

  return weather
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])
  return now
}

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(readStoredMode)
  const location = useVisitorLocation()
  const weather = useWeather(location)
  const now = useNow()

  const time = now
  const liveAltitude = useMemo(
    () => sunAltitude(new Date(time), location.lat, location.lon),
    [time, location.lat, location.lon]
  )

  const altitude = mode === 'live' ? liveAltitude : FIXED_ALTITUDE[mode]
  // A storm darkens the sky enough to need light text, even at midday.
  const liveDark = liveAltitude < DARK_BELOW || (weather.storm ?? 0) >= 0.5
  const theme = mode === 'live' ? (liveDark ? 'dark' : 'light') : mode

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  const setMode = useCallback((next) => {
    if (!MODES.includes(next)) return
    setModeState(next)
    try {
      sessionStorage.setItem('themeMode', next)
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }, [])

  // Kept for older callers that only know about light and dark.
  const setTheme = useCallback((next) => setMode(next), [setMode])
  // Flips light and dark; flipping back to whatever the real sky shows
  // returns to Live rather than pinning that theme.
  const liveTheme = liveDark ? 'dark' : 'light'
  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setMode(mode !== 'live' && next === liveTheme ? 'live' : next)
  }, [setMode, theme, mode, liveTheme])

  const value = {
    theme,
    setTheme,
    toggleTheme,
    isDark: theme === 'dark',
    mode,
    setMode,
    location,
    weather,
    now,
    time,
    altitude,
  }

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}

/**
 * The current theme, for components that only read it. Unlike `useTheme` this
 * never throws: every image in a case study reads the theme, and losing a whole
 * study to a missing provider would be a poor trade for a value the document
 * element already carries. Outside a provider it reads `data-theme` once, which
 * is enough for the harnesses that render a block on its own.
 */
export function useThemeMode() {
  const context = useContext(ThemeContext)
  if (context) return context.theme

  if (typeof document !== 'undefined') {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  }

  return 'light'
}
