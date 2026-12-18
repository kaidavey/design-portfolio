/**
 * Sun and moon math for the live sky. Low-precision formulas (good to a
 * fraction of a degree), which is far finer than a gradient can show.
 */

const RAD = Math.PI / 180
const DEG = 180 / Math.PI
const DAY_MS = 86400000

function daysSinceJ2000(date) {
  return date.getTime() / DAY_MS + 2440587.5 - 2451545.0
}

/**
 * Where the sun is, in degrees: altitude above the horizon (negative =
 * below) and azimuth clockwise from true north (90 = east, 270 = west).
 */
export function sunPosition(date, lat, lon) {
  const d = daysSinceJ2000(date)
  const g = (357.529 + 0.98560028 * d) * RAD
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const e = (23.439 - 0.00000036 * d) * RAD

  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * DEG
  const dec = Math.asin(Math.sin(e) * Math.sin(L))

  const gmst = (18.697374558 + 24.06570982441908 * d) % 24
  const hourAngle = (gmst * 15 + lon - ra) * RAD
  const phi = lat * RAD

  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle)
  )
  // Measured from south, westward; shift to the usual from-north convention.
  const fromSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)
  )
  const azimuth = (((fromSouth * DEG + 180) % 360) + 360) % 360

  return { altitude: altitude * DEG, azimuth }
}

/** Sun altitude above the horizon in degrees (negative = below). */
export function sunAltitude(date, lat, lon) {
  return sunPosition(date, lat, lon).altitude
}

/**
 * Moon phase as a fraction of the synodic month:
 * 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter.
 */
export function moonPhase(date) {
  const SYNODIC = 29.530588853
  const REFERENCE_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14)
  const days = (date.getTime() - REFERENCE_NEW_MOON) / DAY_MS
  return (((days / SYNODIC) % 1) + 1) % 1
}

/** Minutes a time zone is ahead of UTC at a given moment. */
export function tzOffsetMinutes(timeZone, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (type) => Number(parts.find((p) => p.type === type).value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  const whole = Math.floor(date.getTime() / 1000) * 1000
  return Math.round((asUtc - whole) / 60000)
}

/** The UTC timestamp of midnight, local to `timeZone`, on the day `date` falls in. */
export function localMidnight(timeZone, date) {
  const offset = tzOffsetMinutes(timeZone, date)
  const local = new Date(date.getTime() + offset * 60000)
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset * 60000
}

/**
 * The sun's altitude across one local day, sampled every `stepMinutes`.
 * Returns { start, points: [{ t, alt }], sunrise, sunset } where times are
 * UTC timestamps and sunrise/sunset may be null (polar day or night).
 */
export function sunDay(date, lat, lon, timeZone, stepMinutes = 10) {
  const start = localMidnight(timeZone, date)
  const points = []
  for (let m = 0; m <= 1440; m += stepMinutes) {
    const t = start + m * 60000
    points.push({ t, alt: sunAltitude(new Date(t), lat, lon) })
  }

  const HORIZON = -0.833
  let sunrise = null
  let sunset = null
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if ((a.alt - HORIZON) * (b.alt - HORIZON) > 0) continue
    const f = (HORIZON - a.alt) / (b.alt - a.alt || 1)
    const t = a.t + f * (b.t - a.t)
    if (b.alt > a.alt && sunrise === null) sunrise = t
    if (b.alt < a.alt) sunset = t
  }

  return { start, points, sunrise, sunset }
}

/** A plain-language name for where the sun is. */
export function skyPhaseName(alt) {
  if (alt < -18) return 'night'
  if (alt < -6) return 'twilight'
  if (alt < 0) return 'blue hour'
  if (alt < 8) return 'golden hour'
  return 'daylight'
}
