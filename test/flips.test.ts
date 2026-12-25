import { describe, expect, it } from 'vitest'
import { cycleKey, findFlips, findLoops, findTwoWay } from '../src/core'
import { A, C, D, E, input, market } from './helpers'

// Anchors so every currency has a Divine value: 1 D = 100 E, 1 D = 210 C.
const anchors = [market(D, E, 100, 100), market(D, C, 210, 210)]

describe('two-way flips', () => {
  // Last hour 1 E fetched between 2.0 and 2.205 C.
  const spread = market(E, C, 2.0, 2.205)

  it('captures half of the hour range by default', () => {
    const flips = findTwoWay(input([...anchors, spread], { [E]: 300 }))
    const f = flips.find((x) => x.route.join() === [E, C, E].join())!
    expect(f).toBeDefined()
    // mid 2.1, half of the way to 2.205 is 2.1 * sqrt(1.05)
    expect(f.steps[0].rate).toBeCloseTo(2.15186, 4)
    expect(f.steps[1].rate).toBeCloseTo(0.48795, 4)
    // 300 E -> 645 C -> 314 E is the best whole-unit result; a smaller start may match it.
    expect(f.profit).toBe(14)
    expect(f.startAmount).toBeLessThanOrEqual(300)
    expect(f.steps[0].get).toBe(Math.floor(f.startAmount * f.steps[0].rate))
    expect(f.endAmount).toBe(Math.floor(f.steps[0].get * f.steps[1].rate))
    expect(f.profitPct).toBeCloseTo(14 / f.startAmount)
    expect(f.profitBase).toBeCloseTo(0.14)
    expect(f.limitedBy).toBe('holdings')
  })

  it('takes the full range with capture 1', () => {
    const [f] = findTwoWay(input([...anchors, spread], { [E]: 1000 }, { options: { capture: 1 } }))
    expect(f.steps[0].rate).toBeCloseTo(2.205)
    expect(f.steps[1].rate).toBeCloseTo(0.5)
    expect(f.profit).toBe(102)
  })

  it('ignores pairs that traded at one rate', () => {
    expect(findTwoWay(input([...anchors, market(E, C, 2.1, 2.1)], { [E]: 300 }))).toEqual([])
  })

  it('ignores ranges wider than the spread limit', () => {
    expect(findTwoWay(input([...anchors, market(E, C, 2, 3)], { [E]: 300 }))).toEqual([])
  })

  it('only starts from currency you hold', () => {
    expect(findTwoWay(input([...anchors, spread], { [C]: 0 }))).toEqual([])
  })

  it('caps the size to a share of hourly volume', () => {
    // Only 3,000 E (30 Divine) traded last hour; 10% of that is 300.
    const thin = market(E, C, 2.0, 2.205, 3000, 1e9)
    const [f] = findTwoWay(input([...anchors, thin], { [E]: 500 }, { options: { volumeShare: 0.1, twoWayMinVolumeDivine: 0 } }))
    expect(f.startAmount).toBeLessThanOrEqual(300)
    expect(f.startAmount).toBeGreaterThan(250)
    expect(f.limitedBy).toBe('liquidity')
  })

  it('caps the size to a share of the stock on offer', () => {
    // 400 C on offer; 25% is 100 C, which 100 / 2.15 E buys.
    const shallow = market(E, C, 2.0, 2.205, 1e9, 1e9, 0, 400)
    const [f] = findTwoWay(input([...anchors, shallow], { [E]: 300 }))
    expect(f.startAmount).toBeLessThanOrEqual(46)
    expect(f.steps[0].get).toBeLessThanOrEqual(100)
    expect(f.limitedBy).toBe('liquidity')
  })

  it('sizes orders so they should fill within the wait limit', () => {
    // 40,000 E (400 Divine) trade an hour; half of that is 20,000 E an hour on
    // your side, so 15 minutes fills about 5,000 E.
    const busy = market(E, C, 2.0, 2.205, 40_000, 40_000 * 2.1)
    const [f] = findTwoWay(input([...anchors, busy], { [E]: 20_000 }, { options: { volumeShare: 1, stockShare: 1 } }))
    // The return order's limit (about 10,500 C) binds a little before 5,000 E does.
    expect(f.startAmount).toBeLessThanOrEqual(5000)
    expect(f.startAmount).toBeGreaterThan(4800)
    expect(f.limitedBy).toBe('liquidity')
    expect(f.steps[0].waitMinutes).toBeLessThanOrEqual(15)
    expect(f.steps[1].waitMinutes).toBeLessThanOrEqual(15)
    expect(f.waitMinutes).toBeCloseTo(f.steps[0].waitMinutes! + f.steps[1].waitMinutes!)
  })

  it('skips two-way flips in quiet markets', () => {
    // 5,000 E is 50 Divine an hour, under the default of 100 for two-way flips.
    const quiet = market(E, C, 2.0, 2.205, 5000, 5000 * 2.1)
    expect(findTwoWay(input([...anchors, quiet], { [E]: 300 }))).toEqual([])
    expect(findTwoWay(input([...anchors, quiet], { [E]: 300 }, { options: { twoWayMinVolumeDivine: 40 } }))).toHaveLength(1)
  })

  it('skips markets below the minimum liquidity', () => {
    // 100 E is 1 Divine of volume, under the default of 20.
    const dead = market(E, C, 2.0, 2.205, 100, 1e9)
    expect(findTwoWay(input([...anchors, dead], { [E]: 300 }))).toEqual([])
  })
})

describe('loops', () => {
  it('finds a 3-trade loop when markets disagree', () => {
    // D -> E at 100, E -> C at 2.1, C -> D at 1/200: 100 * 2.1 / 200 = 1.05
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    const flips = findLoops(input(m, { [D]: 100 }))
    expect(flips).toHaveLength(1)
    const [f] = flips
    expect(f.route).toEqual([D, E, C, D])
    expect(f.steps.map((s) => s.get)).toEqual([10000, 21000, 105])
    expect(f.profit).toBe(5)
    expect(f.profitPct).toBeCloseTo(0.05)
  })

  it('finds nothing in a consistent market', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2, 2), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100, [E]: 5000, [C]: 9000 }))).toEqual([])
  })

  it('drops loops that rounding wipes out', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    // 10 D -> 1000 E -> 2100 C -> 10.5 D, and only whole orbs can be bought.
    expect(findLoops(input(m, { [D]: 10 }))).toEqual([])
  })

  it('respects the loop length cap', () => {
    // Only a 4-trade cycle exists: 100 * 2 * 1 / 190 = 1.0526
    const m = [market(D, E, 100, 100), market(E, C, 2, 2), market(C, A, 1, 1), market(D, A, 190, 190)]
    expect(findLoops(input(m, { [D]: 100 }, { options: { maxLoopLength: 3 } }))).toEqual([])
    const flips = findLoops(input(m, { [D]: 100 }, { options: { maxLoopLength: 4 } }))
    expect(flips).toHaveLength(1)
    expect(flips[0].steps).toHaveLength(4)
    expect(flips[0].profit).toBe(5)
  })

  it('reports each cycle once even when you hold several of its currencies', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    const flips = findLoops(input(m, { [D]: 100, [E]: 20000, [C]: 40000 }))
    expect(flips).toHaveLength(1)
  })

  it('skips loop steps far from the rate the rest of the market implies', () => {
    // E -> C at 2.6 when D prices imply 2: a 30% gap, most likely a stray order.
    const m = [market(D, E, 100, 100), market(E, C, 2.6, 2.6), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }))).toEqual([])
  })

  it('skips loop steps with a wide rate range', () => {
    const m = [market(D, E, 100, 100), market(E, C, 1.7, 2.6), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }))).toEqual([])
  })

  it('keeps routes inside the allowed items', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }, { allowed: new Set([D, E]) }))).toEqual([])
  })

  it('finds longer loops only when more trades are allowed', () => {
    // Only a 5-trade cycle exists: 100 * 2 * 1 * 1 / 190 = 1.0526
    const X = 'Metadata/Items/Currency/CurrencyRemoveMod'
    const m = [market(D, E, 100, 100), market(E, C, 2, 2), market(C, A, 1, 1), market(A, X, 1, 1), market(D, X, 190, 190)]
    expect(findLoops(input(m, { [D]: 100 }, { options: { maxLoopLength: 4 } }))).toEqual([])
    const [f] = findLoops(input(m, { [D]: 100 }, { options: { maxLoopLength: 5 } }))
    expect(f.steps).toHaveLength(5)
  })

  it('prices steps at the worst rate traded by default', () => {
    // E -> C traded between 2.0 and 2.205. At the worst rate the loop loses
    // (100 * 2.0 / 200 = 1.0); at the average it gains (100 * 2.1 / 200 = 1.05).
    const m = [market(D, E, 100, 100), market(E, C, 2.0, 2.205), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }))).toEqual([])
    const [f] = findLoops(input(m, { [D]: 100 }, { options: { loopRate: 'average' } }))
    expect(f.route).toEqual([D, E, C, D])
    expect(f.steps[1].rate).toBeCloseTo(2.1)
  })

  it('uses the worst rate for each step of an instant loop', () => {
    // At the worst rates: 100 * 2.1 / 200 = 1.05 still gains.
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.2), market(D, C, 200, 200)]
    const [f] = findLoops(input(m, { [D]: 100 }))
    expect(f.steps[1].rate).toBeCloseTo(2.1)
    expect(f.endAmount).toBe(105)
  })

  it('picks the start amount that rounds best', () => {
    // A loop through an item worth 3.7 D: most stack sizes lose to rounding.
    const X = 'Metadata/Items/Currency/CurrencyRemoveMod'
    const m = [market(D, X, 1 / 3.7, 1 / 3.7), market(X, E, 390, 390), market(D, E, 100, 100)]
    const held = 60
    const [f] = findLoops(input(m, { [D]: held }))
    let best = 0
    for (let s0 = 1; s0 <= held; s0++) {
      const x = Math.floor(s0 / 3.7 + 1e-9)
      const back = Math.floor(Math.floor(x * 390 + 1e-9) / 100 + 1e-9)
      best = Math.max(best, back - Math.min(s0, Math.ceil(x * 3.7 - 1e-9)))
    }
    expect(best).toBeGreaterThan(0)
    expect(f.profit).toBe(best)
  })

  it('rotates cycles to a stable key', () => {
    expect(cycleKey(['b', 'c', 'a'])).toBe('a>b>c')
    expect(cycleKey(['a', 'c', 'b'])).toBe('a>c>b')
  })
})

describe('flip list', () => {
  const m = [market(D, E, 100, 100), market(E, C, 2.0, 2.205), market(D, C, 200, 200), market(E, A, 1, 1), market(A, C, 2.1, 2.1)]

  it('includes two-way flips unless turned off', () => {
    expect(findFlips(input(m, { [E]: 1000 })).some((f) => f.kind === 'two-way')).toBe(true)
    const loopsOnly = findFlips(input(m, { [E]: 1000 }, { options: { includeTwoWay: false } }))
    expect(loopsOnly.every((f) => f.kind === 'loop')).toBe(true)
  })

  it('only gives loop steps no wait time', () => {
    const flips = findFlips(input(m, { [E]: 1000 }))
    for (const f of flips) expect(f.steps.every((s) => (s.waitMinutes === undefined) === (f.kind === 'loop'))).toBe(true)
  })
})
