/**
 * GET /api/geo — the visitor's approximate location, from the geolocation
 * headers Vercel adds to every request. Nothing is stored or logged, and the
 * IP address itself is never sent back.
 */

function header(headers, name) {
  const value = headers.get(name)
  if (!value) return null
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function readGeo(headers) {
  const lat = Number(header(headers, 'x-vercel-ip-latitude'))
  const lon = Number(header(headers, 'x-vercel-ip-longitude'))
  const known = Number.isFinite(lat) && Number.isFinite(lon) && headers.get('x-vercel-ip-latitude')

  return {
    city: header(headers, 'x-vercel-ip-city'),
    region: header(headers, 'x-vercel-ip-country-region'),
    country: header(headers, 'x-vercel-ip-country'),
    timeZone: header(headers, 'x-vercel-ip-timezone'),
    lat: known ? lat : null,
    lon: known ? lon : null,
  }
}

export function GET(request) {
  return Response.json(readGeo(request.headers), {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}
