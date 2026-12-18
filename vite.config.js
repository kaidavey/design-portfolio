import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { getNowPlaying } from './api/nowPlaying.js'
import { getWeather, CLEAR } from './api/weather.js'

// Local stand-in for Vercel's geolocation headers. Set DEV_GEO to
// "lat,lon,City,Time/Zone" to try the sky somewhere else; unset, the site
// falls back to its default location.
function geoDevApi(env) {
  return {
    name: 'geo-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/geo', (_req, res) => {
        const [lat, lon, city, timeZone] = (env.DEV_GEO || '').split(',')
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(lat ? { lat, lon, city, timeZone } : { lat: null, lon: null }))
      })
    },
  }
}

function weatherDevApi() {
  return {
    name: 'weather-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/weather', async (req, res) => {
        const params = new URL(req.url, 'http://localhost').searchParams
        res.setHeader('Content-Type', 'application/json')
        try {
          res.end(JSON.stringify(await getWeather(params.get('lat'), params.get('lon'))))
        } catch {
          res.end(JSON.stringify({ ...CLEAR, unavailable: true }))
        }
      })
    },
  }
}

function spotifyDevApi(env) {
  return {
    name: 'spotify-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/now-playing', async (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        try {
          res.end(JSON.stringify(await getNowPlaying(env)))
        } catch (err) {
          // Degrade quietly — the UI shouldn't break because Spotify hiccuped.
          console.error('[spotify]', err.message)
          res.end(JSON.stringify({ isPlaying: false, track: null, error: true }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Empty prefix loads unprefixed vars into config scope only —
  // they never reach the client bundle.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      react(),
      tailwindcss(),
      babel({ presets: [reactCompilerPreset()] }),
      spotifyDevApi(env),
      geoDevApi(env),
      weatherDevApi(),
    ],
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/test/setup.js',
      css: true,
    },
  }
})