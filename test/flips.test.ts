import { describe, expect, it } from 'vitest'
import { cycleKey, findLoops, findTwoWay } from '../src/core'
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
    expect(f.steps[0].give).toBe(300)
    expect(f.steps[0].get).toBe(645)
    expect(f.steps[1].rate).toBeCloseTo(0.48795, 4)
    expect(f.steps[1].get).toBe(314)
    expect(f.profit).toBe(14)
    expect(f.profitPct).toBeCloseTo(14 / 300)
    expect(f.profitBase).toBeCloseTo(0.14)
    expect(f.limitedBy).toBe('holdings')
  })

  it('takes the full range with capture 1', () => {
    const [f] = findTwoWay(input([...anchors, spread], { [E]: 1000 }, { options: { capture: 1 } }))
    expect(f.steps[0].rate).toBeCloseTo(2.205)
    expect(f.steps[1].rate).toBeCloseTo(0.5)
    expect(f.endAmount).toBe(1102)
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
    // Only 1,000 E traded last hour; 10% of that is 100.
    const thin = market(E, C, 2.0, 2.205, 1000, 1e9)
    const [f] = findTwoWay(input([...anchors, thin], { [E]: 300 }))
    expect(f.startAmount).toBe(100)
    expect(f.limitedBy).toBe('liquidity')
  })

  it('caps the size to a share of the stock on offer', () => {
    // 400 C on offer; 25% is 100 C, which 100 / 2.15 E buys.
    const shallow = market(E, C, 2.0, 2.205, 1e9, 1e9, 0, 400)
    const [f] = findTwoWay(input([...anchors, shallow], { [E]: 300 }))
    expect(f.startAmount).toBe(46)
    expect(f.limitedBy).toBe('liquidity')
  })

  it('skips markets below the minimum liquidity', () => {
    // 100 E is 1 Divine of volume, under the default of 2.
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
    expect(flips[0].endAmount).toBe(105)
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

  it('rotates cycles to a stable key', () => {
    expect(cycleKey(['b', 'c', 'a'])).toBe('a>b>c')
    expect(cycleKey(['a', 'c', 'b'])).toBe('a>c>b')
  })
})
