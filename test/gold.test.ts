import { describe, expect, it } from 'vitest'
import { calibrate, findTwoWay, orderGold, rankFlips, DEFAULT_RANK_OPTIONS } from '../src/core'
import { C, D, E, input, market } from './helpers'

const model = { flat: 100, perDivine: 1000 }

describe('gold estimate', () => {
  it('uses the configured numbers with no recorded fees', () => {
    const cal = calibrate(model, [])
    expect(cal.samples).toBe(0)
    expect(orderGold(cal, E, 3)).toBe(3100)
    expect(orderGold(cal, E, 0)).toBe(100)
  })

  it('fits the per-Divine rate to recorded fees', () => {
    // Fees of 100 + 1500 per Divine.
    const records = [
      { item: C, amount: 210, valueDivine: 1, gold: 1600 },
      { item: E, amount: 400, valueDivine: 4, gold: 6100 },
    ]
    const cal = calibrate(model, records)
    expect(cal.perDivine).toBeCloseTo(1500)
    expect(orderGold(cal, D, 2)).toBe(3100)
  })

  it('gives a currency its own rate once it has enough records', () => {
    const records = [
      { item: C, amount: 1, valueDivine: 1, gold: 600 },
      { item: C, amount: 1, valueDivine: 2, gold: 1100 },
      { item: C, amount: 1, valueDivine: 3, gold: 1600 },
      { item: E, amount: 1, valueDivine: 1, gold: 2100 },
    ]
    const cal = calibrate(model, records)
    expect(cal.perItem.get(C)).toBeCloseTo(500)
    expect(cal.perItem.has(E)).toBe(false)
    expect(orderGold(cal, C, 4)).toBe(2100)
  })

  it('charges every step of a flip', () => {
    const anchors = [market(D, E, 100, 100), market(D, C, 210, 210)]
    const [f] = findTwoWay(input([...anchors, market(E, C, 2, 2.205)], { [E]: 300 }))
    // Each order costs 100 plus 1,000 per Divine of what it sells (1 E = 0.01 D, 1 C = 1/210 D).
    expect(f.steps[0].gold).toBe(Math.round(100 + 1000 * f.steps[0].give * 0.01))
    expect(f.steps[1].gold).toBe(Math.round(100 + (1000 * f.steps[1].give) / 210))
    expect(f.gold).toBe(f.steps[0].gold + f.steps[1].gold)
  })
})

describe('affordability', () => {
  const anchors = [market(D, E, 100, 100), market(D, C, 210, 210)]
  const flips = findTwoWay(input([...anchors, market(E, C, 2, 2.205)], { [E]: 300 }))

  it('hides flips that cost more gold than you have', () => {
    const r = rankFlips(flips, { ...DEFAULT_RANK_OPTIONS, goldBalance: 1000 })
    expect(r.flips).toEqual([])
    expect(r.hiddenByGold).toBe(1)
  })

  it('shows them once you have the gold', () => {
    const r = rankFlips(flips, { ...DEFAULT_RANK_OPTIONS, goldBalance: 10_000 })
    expect(r.flips).toHaveLength(1)
    expect(r.hiddenByGold).toBe(0)
  })
})
