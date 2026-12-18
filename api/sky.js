/**
 * GET /api/sky?lat=..&lon=.. — the SkyState for that place right now (see
 * src/lib/sky/state.js). Callers round coordinates to one decimal (~10 km),
 * which keeps locations coarse and lets Vercel's cache share one answer
 * between nearby visitors for ten minutes.
 */

import { isLatLon, roundCoord } from '../src/lib/sky/geo.js'
import { buildSky } from './_sky/build.js'

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const lat = Number(params.get('lat'))
  const lon = Number(params.get('lon'))

  if (!params.get('lat') || !params.get('lon') || !isLatLon(lat, lon)) {
    return Response.json({ error: 'lat and lon are required' }, { status: 400 })
  }

  const sky = await buildSky(roundCoord(lat), roundCoord(lon))
  return Response.json(sky, {
    headers: {
      'Cache-Control': sky.unavailable
        ? 'no-store'
        : 'public, s-maxage=600, stale-while-revalidate=1200',
    },
  })
}
