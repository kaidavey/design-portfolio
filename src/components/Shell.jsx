import NavBar from './core/NavBar'
import { HOME_LAYOUT } from '../config/homeLayout'
import SkyBackground from './sky/SkyBackground'
import SkyControl from './sky/SkyControl'
import './sky/sky.css'

/**
 * Shell - Shared layout wrapper for Home and CaseStudy routes
 *
 * Provides:
 * - Background and chrome
 * - Bottom dock with NavBar
 * - Container with @container context
 * - Swappable header slot
 * - Optional live sky background and Light/Dark/Live control (`sky`)
 */
export default function Shell({ header, children, isExpanded = false, preventScroll = false, isHome = false, sky = false }) {
  // Apply home layout CSS variables if this is the home page
  const homeLayoutVars = isHome ? {
    '--home-container-width': HOME_LAYOUT.containerWidth,
    '--home-container-max-width': HOME_LAYOUT.containerMaxWidth,
    '--home-content-width': HOME_LAYOUT.contentWidth,
    '--home-content-max-width': HOME_LAYOUT.contentMaxWidth,
    '--home-cover-aspect-ratio': HOME_LAYOUT.cover.aspectRatio,
    '--home-cover-border-radius': HOME_LAYOUT.cover.borderRadius,
  } : {}

  return (
    <div className={`shell ${preventScroll ? 'shell--no-scroll' : ''} ${sky ? 'shell--sky' : ''}`}>
      {sky ? <SkyBackground /> : <div className="shell__bg" aria-hidden="true" />}
      {sky && <SkyControl />}

      {/* Bottom dock */}
      <nav className="shell__dock" aria-label="Site navigation">
        <NavBar />
      </nav>

      {/* Main container with @container context */}
      <main
        className={`shell__container ${isExpanded ? 'shell__container--expanded' : 'shell__container--compact'}`}
        style={homeLayoutVars}
      >
        {/* Header slot - swaps between bio (Home) and controls (CaseStudy) */}
        {header && (
          <header className="shell__header">
            {header}
          </header>
        )}

        {/* Content area */}
        <div className={`shell__content ${isHome ? 'shell__content--home' : ''}`}>
          {children}
        </div>
      </main>
    </div>
  )
}
