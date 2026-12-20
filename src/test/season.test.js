import { describe, expect, it } from 'vitest'
import { ginkgoSeason } from '../lib/sky/season'

const at = (iso, lat) => ginkgoSeason(new Date(`${iso}T12:00:00Z`), lat)

describe('ginkgoSeason', () => {
  it('is bare in midwinter and full in midsummer', () => {
    expect(at('2026-01-20', 40).foliage).toBe(0)
    expect(at('2026-01-20', 40).name).toBe('winter')
    expect(at('2026-07-10', 40)).toMatchObject({ foliage: 1, gold: 0, name: 'summer' })
  })

  it('leafs out in spring with fresh green', () => {
    const s = at('2026-05-01', 40)
    expect(s.foliage).toBeGreaterThan(0.3)
    expect(s.foliage).toBeLessThan(1)
    expect(s.fresh).toBeGreaterThan(0.9)
    expect(s.name).toBe('spring')
  })

  it('turns gold, then drops fast and carpets the ground', () => {
    const gold = at('2026-11-08', 40)
    expect(gold.gold).toBeGreaterThan(0.8)
    expect(gold.foliage).toBe(1)
    const dropping = at('2026-11-20', 40)
    expect(dropping.foliage).toBeLessThan(0.6)
    expect(dropping.fallen).toBeGreaterThan(0.8)
    expect(at('2027-01-10', 40).fallen).toBe(0)
  })

  it('runs later in warmer places', () => {
    expect(at('2026-11-20', 34).foliage).toBeGreaterThan(at('2026-11-20', 45).foliage)
    expect(at('2026-04-20', 34).foliage).toBeGreaterThan(at('2026-04-20', 45).foliage)
  })

  it('flips the seasons south of the equator', () => {
    expect(at('2026-01-10', -35).foliage).toBe(1)
    expect(at('2026-07-20', -35).foliage).toBe(0)
  })

  it('stays within 0–1 every day of the year', () => {
    for (const lat of [-50, -20, 0, 20, 40, 65]) {
      for (let d = 0; d < 366; d += 3) {
        const s = ginkgoSeason(new Date(Date.UTC(2026, 0, 1 + d)), lat)
        for (const k of ['foliage', 'fresh', 'gold', 'fallen']) {
          expect(s[k]).toBeGreaterThanOrEqual(0)
          expect(s[k]).toBeLessThanOrEqual(1)
        }
      }
    }
  })
})
