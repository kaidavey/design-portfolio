/**
 * How the hero is framed, shared by every layer drawn in 3D (the volumetric
 * sky and the tree) so they line up. Pure.
 *
 * The view faces a fixed direction for the whole day: a little to the right
 * of where the sun will set. So the sun crosses the frame as the day goes on
 * and shadows swing with it, and the sunset lands just left of centre,
 * behind the tree, lighting its leaves from behind.
 */

const DEG = Math.PI / 180

/** The horizon sits this far down the screen (0 top, 1 bottom). */
export const HORIZON_Y = 0.8

/** Degrees the view is turned to the right of the sunset. */
export const SUNSET_OFFSET = 20

/** Vertical field of view: wider on portrait screens. */
export const verticalFov = (aspect) => (aspect < 1 ? 70 : 55)

/** Camera pitch (degrees, up) that puts the horizon at `horizonY`. */
export function pitchFor(verticalFovDeg, horizonY = HORIZON_Y) {
  const halfTan = Math.tan((verticalFovDeg / 2) * DEG)
  return Math.atan((horizonY - 0.5) * 2 * halfTan) / DEG
}

/** The sun's declination (degrees) on a date, to within about a degree. */
export function declination(date) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1)
  const day = (date.getTime() - start) / 86_400_000
  return -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10))
}

/**
 * Compass azimuth (degrees clockwise from north) of today's sunset. Where the
 * sun doesn't set (or rise), the nearest it comes: due north or south.
 */
export function sunsetAzimuth(date, lat) {
  const cosA = Math.sin(declination(date) * DEG) / Math.cos(Math.max(-89, Math.min(89, lat)) * DEG)
  return 360 - Math.acos(Math.max(-1, Math.min(1, cosA))) / DEG
}

/** Which way the hero looks today. */
export const viewAzimuth = (date, lat) => (sunsetAzimuth(date, lat) + SUNSET_OFFSET) % 360

/**
 * A compass direction as a unit vector in the view's frame: x right, y up,
 * z toward the viewer (three.js camera convention, looking down -z).
 */
export function viewDirection(azimuth, elevation, facing) {
  const rel = (azimuth - facing) * DEG
  const el = elevation * DEG
  return [Math.sin(rel) * Math.cos(el), Math.sin(el), -Math.cos(rel) * Math.cos(el)]
}
