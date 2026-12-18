/** Small spherical-earth helpers. Accurate to well under a kilometre at the
 * distances the sky looks at (a few hundred km), which is plenty. */

const R_KM = 6371
const RAD = Math.PI / 180
const DEG = 180 / Math.PI

/** The point `distanceKm` from (lat, lon) heading `bearing` degrees from north. */
export function destination(lat, lon, bearing, distanceKm) {
  const d = distanceKm / R_KM
  const b = bearing * RAD
  const p1 = lat * RAD
  const l1 = lon * RAD
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b))
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  return { lat: p2 * DEG, lon: ((((l2 * DEG + 540) % 360) + 360) % 360) - 180 }
}

/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const dp = (b.lat - a.lat) * RAD
  const dl = (b.lon - a.lon) * RAD
  const h = Math.sin(dp / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dl / 2) ** 2
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Rounds a coordinate to `places` decimals (1 place ≈ 11 km). */
export const roundCoord = (v, places = 1) => Math.round(v * 10 ** places) / 10 ** places

export const isLatLon = (lat, lon) =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
