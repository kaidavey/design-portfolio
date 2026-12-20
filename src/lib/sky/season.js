/**
 * Where a ginkgo is in its year, for a date and latitude. Pure.
 *
 * Timing is set for a temperate tree at 40° (Beijing, New York, Seoul):
 * buds break in mid April, leaves are full by mid May, turn gold through
 * early November, and drop within about two weeks; the gold carpet lasts a
 * few weeks more. Warmer places run later in autumn and earlier in spring
 * (Tokyo and Los Angeles peak around late November to early December). The
 * southern hemisphere is half a year off.
 */

const REFERENCE_LAT = 40
/** Days later per degree toward the equator (autumn) and earlier (spring). */
const AUTUMN_DAYS_PER_DEGREE = 3.5
const SPRING_DAYS_PER_DEGREE = 3

// Day of year at the reference latitude.
const BUD_BREAK = 105
const LEAF_FULL = 130
const FRESH_UNTIL = 165
const GOLD_START = 295
const GOLD_FULL = 316
const DROP_START = 314
const DROP_END = 330
const CARPET_END = 352

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function dayOfYear(date) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1)
  return (date.getTime() - start) / 86_400_000
}

/**
 * @returns {{ foliage: number, fresh: number, gold: number, fallen: number, name: string }}
 *   foliage: share of leaves on the tree; fresh: young spring green;
 *   gold: autumn colour; fallen: leaves carpeting the ground (all 0–1).
 */
export function ginkgoSeason(date, lat) {
  let day = dayOfYear(date)
  if (lat < 0) day = (day + 182.5) % 365
  // Beyond about 30° toward the equator ginkgos don't keep shifting much,
  // and the clamp keeps autumn inside the calendar year.
  const warmth = REFERENCE_LAT - Math.min(60, Math.max(30, Math.abs(lat)))
  const spring = day + warmth * SPRING_DAYS_PER_DEGREE
  // Early in the year, autumn is last year's: measure it from then.
  const autumn = (day < 180 ? day + 365 : day) - warmth * AUTUMN_DAYS_PER_DEGREE

  // The first half of the year grows this year's leaves; the second half
  // turns and drops them. Only last year's carpet crosses over.
  const firstHalf = day < 180
  const foliage = firstHalf ? smoothstep(BUD_BREAK, LEAF_FULL, spring) : 1 - smoothstep(DROP_START, DROP_END, autumn)
  const fresh = firstHalf ? 1 - smoothstep(LEAF_FULL - 5, FRESH_UNTIL, spring) : 0
  const gold = firstHalf ? 0 : smoothstep(GOLD_START, GOLD_FULL, autumn)
  const fallen = smoothstep(DROP_START - 4, DROP_END - 4, autumn) * (1 - smoothstep(DROP_END + 6, CARPET_END, autumn))

  let name = 'summer'
  if (foliage < 0.05) name = 'winter'
  else if (gold > 0.3) name = 'autumn'
  else if (firstHalf && fresh > 0.3) name = 'spring'
  return { foliage, fresh, gold, fallen, name }
}
