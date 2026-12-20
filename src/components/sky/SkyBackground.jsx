import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useTheme } from '../../contexts/ThemeContext'
import { viewAzimuth } from '../../lib/sky/framing.js'
import { ginkgoSeason } from '../../lib/sky/season.js'
import { chooseRenderer, rememberFallback, suitsVolumetric, treeQuality } from './capability.js'
import FlatSky from './flat/FlatSky.jsx'

const VolumetricSky = lazy(() => import('./volumetric/VolumetricSky.jsx'))
const TreeLayer = lazy(() => import('./tree/TreeLayer.jsx'))

/** How long the 2D sky stays underneath while the volumetric one fades in. */
const CROSSFADE_MS = 1200

/** Falls back to the 2D sky if the volumetric chunk fails to load or render. */
class FallbackBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    this.props.onFail(error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * The full-screen live sky. The volumetric renderer is used where the device
 * and the weather suit it; the 2D one everywhere else, while the volumetric
 * one loads, and if it fails or runs slowly.
 */
export default function SkyBackground() {
  const { altitude, sky, sun, location, time } = useTheme()
  const [choice, setChoice] = useState(chooseRenderer)
  const [ready, setReady] = useState(false)
  const [flatGone, setFlatGone] = useState(false)
  const [tree, setTree] = useState(() => treeQuality(choice.quality))
  const [treeReady, setTreeReady] = useState(false)

  // The view and the season change by the day, not the minute.
  const day = Math.floor(time / 86_400_000)
  const facing = useMemo(() => viewAzimuth(new Date(day * 86_400_000), location.lat), [day, location.lat])
  const season = useMemo(() => ginkgoSeason(new Date(day * 86_400_000), location.lat), [day, location.lat])

  const volumetric = choice.renderer === 'volumetric' && suitsVolumetric(sky)
  // In Light and Dark mode the sun is pinned to a fixed height, but it
  // still stands in its real direction.
  const shownSun = useMemo(() => ({ altitude, azimuth: sun.azimuth }), [altitude, sun.azimuth])

  const fail = useCallback((error) => {
    if (import.meta.env.DEV) console.warn('[sky] using the 2D sky:', error?.message ?? error)
    rememberFallback()
    setChoice({ renderer: 'flat' })
  }, [])

  // Leaving the volumetric sky (the weather turned to rain, say) resets the
  // fade, so coming back fades in again rather than flashing.
  useEffect(() => {
    if (volumetric) return
    setReady(false)
    setFlatGone(false)
  }, [volumetric])

  // Keep the 2D sky underneath until the volumetric one has faded in.
  useEffect(() => {
    if (!volumetric || !ready) return
    const id = setTimeout(() => setFlatGone(true), CROSSFADE_MS)
    return () => clearTimeout(id)
  }, [volumetric, ready])

  const showFlat = !volumetric || !flatGone

  const treeFailed = useCallback((error) => {
    if (import.meta.env.DEV) console.warn('[sky] no tree:', error?.message ?? error)
    setTree(null)
  }, [])

  return (
    <>
      {showFlat && <FlatSky altitude={altitude} sky={sky} />}
      {volumetric && (
        <div className={`sky-layer ${ready ? 'sky-layer--in' : ''}`}>
          <FallbackBoundary onFail={fail}>
            <Suspense fallback={null}>
              <VolumetricSky
                sky={sky}
                sun={shownSun}
                facing={facing}
                location={location}
                quality={choice.quality}
                watchdog={!choice.forced}
                still={Boolean(choice.still)}
                onReady={() => setReady(true)}
                onFail={fail}
              />
            </Suspense>
          </FallbackBoundary>
        </div>
      )}
      {tree && (
        <div className={`sky-layer tree ${treeReady ? 'sky-layer--in' : ''}`}>
          <FallbackBoundary onFail={treeFailed}>
            <Suspense fallback={null}>
              <TreeLayer
                sky={sky}
                sun={shownSun}
                facing={facing}
                season={season}
                quality={tree}
                still={Boolean(choice.still)}
                onReady={() => setTreeReady(true)}
                onFail={treeFailed}
              />
            </Suspense>
          </FallbackBoundary>
        </div>
      )}
    </>
  )
}
