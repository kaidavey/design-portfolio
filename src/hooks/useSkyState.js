import { useEffect, useState } from 'react'
import { CLEAR_SKY, sanitizeSkyState } from '../lib/sky/state.js'
import { presetSky } from '../lib/sky/presets.js'

const REFRESH_MS = 10 * 60000

function readPreset() {
  if (typeof window === 'undefined') return null
  return presetSky(new URLSearchParams(window.location.search).get('weather'))
}

/**
 * The SkyState where the visitor is, refreshed every ten minutes.
 * `?weather=<preset>` in the address bar replaces it for testing (see
 * src/lib/sky/presets.js for the names). While the location is only a guess,
 * nothing is fetched and the sky stays clear.
 */
export function useSkyState(location) {
  const [preset] = useState(readPreset)
  const [sky, setSky] = useState(() => preset ?? CLEAR_SKY)

  useEffect(() => {
    if (preset || location.approximate || typeof fetch !== 'function') return
    let cancelled = false
    // One decimal (~10 km): coarse enough to share a cache, fine enough for weather.
    const query = `lat=${location.lat.toFixed(1)}&lon=${location.lon.toFixed(1)}`

    const load = () =>
      fetch(`/api/sky?${query}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((raw) => {
          if (!cancelled && raw && !raw.unavailable) setSky(sanitizeSkyState(raw))
        })
        .catch(() => {
          // Keep whatever we had: the sky still works clear.
        })

    load()
    const id = setInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [preset, location.approximate, location.lat, location.lon])

  return sky
}
