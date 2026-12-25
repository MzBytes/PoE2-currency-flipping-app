import { describe, expect, it } from 'vitest'
import { buildCycleGraph, combineHours, findFlips, findLoops, findTwoWay, Market, searchCycles, simulateRoute, snapshotsFromGgg, valuate, type SearchStats } from '../src/core'
import { A, C, D, E, HOUR, input, market } from './helpers'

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

  it('lists a loop once for each currency you hold on it', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    const flips = findLoops(input(m, { [D]: 100, [E]: 20000, [C]: 40000 }))
    expect(flips.map((f) => f.route.join('>')).sort()).toEqual([[C, D, E, C], [D, E, C, D], [E, C, D, E]].map((r) => r.join('>')).sort())
    for (const f of flips) expect(f.profitPct).toBeCloseTo(0.05, 2)
  })

  it('leaves out loops below the minimum profit', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }, { options: { minGain: 0.04 } }))).toHaveLength(1)
    expect(findLoops(input(m, { [D]: 100 }, { options: { minGain: 0.06 } }))).toEqual([])
  })

  it('skips loop steps far from the rate the rest of the market implies', () => {
    // E -> C at 2.6 when D prices imply 2: a 30% gap, most likely a stray order.
    const m = [market(D, E, 100, 100), market(E, C, 2.6, 2.6), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }))).toEqual([])
  })

  it('skips loop steps with a wide rate range', () => {
    // E -> C averaged 2.2 (a 10% gain) but swung between 1.5 and 2.6, a 73% range.
    const m = [market(D, E, 100, 100), market(E, C, 1.5, 2.6, 1e9, 2.2e9), market(D, C, 200, 200)]
    expect(findLoops(input(m, { [D]: 100 }))).toEqual([])
    expect(findLoops(input(m, { [D]: 100 }, { options: { loopMaxSpread: 2 } }))).toHaveLength(1)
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

  it('prices steps at the average rate by default', () => {
    // E -> C traded between 2.0 and 2.205, averaging 2.1. At the average the loop
    // gains (100 * 2.1 / 200 = 1.05); at the worst rate it doesn't (100 * 2.0 / 200 = 1.0).
    const m = [market(D, E, 100, 100), market(E, C, 2.0, 2.205), market(D, C, 200, 200)]
    const [f] = findLoops(input(m, { [D]: 100 }))
    expect(f.route).toEqual([D, E, C, D])
    expect(f.steps[1].rate).toBeCloseTo(2.1)
    expect(findLoops(input(m, { [D]: 100 }, { options: { loopRate: 'instant' } }))).toEqual([])
  })

  it('uses the worst rate for each step when asked', () => {
    // At the worst rates: 100 * 2.1 / 200 = 1.05 still gains.
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.2), market(D, C, 200, 200)]
    const [f] = findLoops(input(m, { [D]: 100 }, { options: { loopRate: 'instant' } }))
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

describe('cycle search', () => {
  /** Small seeded random number generator so failures can be reproduced. */
  function rng(seed: number) {
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
  }

  /** Every simple cycle through `source`, found the slow way. */
  function bruteForce(n: number, edges: { from: number; to: number; rate: number }[], source: number, maxLen: number, threshold: number) {
    const out: string[] = []
    const walk = (v: number, path: number[], used: Set<number>, sum: number) => {
      edges.forEach((e, i) => {
        if (e.from !== v) return
        const next = sum + Math.log(e.rate)
        if (e.to === source) {
          if (path.length + 1 >= 3 && next > threshold + 1e-12) out.push([...path, i].join(','))
          return
        }
        if (used.has(e.to) || path.length + 1 >= maxLen) return
        used.add(e.to)
        walk(e.to, [...path, i], used, next)
        used.delete(e.to)
      })
    }
    walk(source, [], new Set([source]), 0)
    return out.sort()
  }

  it('finds exactly the cycles a brute-force search finds', () => {
    const random = rng(7)
    for (let trial = 0; trial < 60; trial++) {
      const n = 4 + Math.floor(random() * 6)
      // Prices that roughly agree, with some noise, like a real market.
      const value = Array.from({ length: n }, () => 0.5 + random() * 100)
      const edges: { from: number; to: number; rate: number }[] = []
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++)
          if (a !== b && random() < 0.6) edges.push({ from: a, to: b, rate: (value[a] / value[b]) * (0.9 + random() * 0.2) })
      const g = buildCycleGraph(n, edges)
      // Map the graph's edge slots back to the input order.
      const slot: number[] = []
      const fill = g.edgeStart.slice()
      edges.forEach((e, i) => (slot[fill[e.from]++] = i))
      for (const maxLen of [3, 4, 5, 6]) {
        for (const threshold of [0, Math.log(1.05)]) {
          const source = Math.floor(random() * n)
          const found: string[] = []
          searchCycles(g, source, maxLen, threshold, (path, len) => found.push(Array.from(path.subarray(0, len)).map((k) => slot[k]).join(',')))
          expect(found.sort()).toEqual(bruteForce(n, edges, source, maxLen, threshold))
        }
      }
    }
  })

  it('skips most of a large consistent market without visiting it', () => {
    // 300 items all trading against 3 hubs at fair prices minus a small fee:
    // nothing is profitable, so the bound should cut nearly everything.
    const n = 303
    const value = Array.from({ length: n }, (_, i) => (i < 3 ? 1 : 0.01 + (i % 17) * 0.05))
    const edges: { from: number; to: number; rate: number }[] = []
    for (let a = 3; a < n; a++)
      for (let hub = 0; hub < 3; hub++) {
        edges.push({ from: a, to: hub, rate: (value[a] / value[hub]) * 0.99 })
        edges.push({ from: hub, to: a, rate: (value[hub] / value[a]) * 0.99 })
      }
    const stats: SearchStats = { visited: 0, pruned: 0 }
    let cycles = 0
    searchCycles(buildCycleGraph(n, edges), 0, 6, 0, () => cycles++, 3, stats)
    expect(cycles).toBe(0)
    // Without pruning a 6-trade search here walks over 200 million partial routes.
    expect(stats.visited).toBeLessThan(1000)
    expect(stats.pruned).toBeGreaterThan(0)
  })
})

describe('several hours', () => {
  const hour = (markets: ReturnType<typeof market>[], start: number) =>
    snapshotsFromGgg({ next_change_id: start + 3600, markets }, start, 0)[0]

  it('keeps pairs that traded every hour, at their worst rate and smallest volume', () => {
    const now = hour([market(D, E, 100, 104, 5000), market(E, C, 2, 2)], HOUR)
    const before = hour([market(D, E, 98, 103, 3000)], HOUR - 3600)
    const merged = combineHours([now, before])!
    expect(merged.quotes).toHaveLength(1)
    expect(merged.quotes[0]).toMatchObject({ a: D, b: E, low: 98, high: 104, volumeA: 3000 })
    // The newest hour's average rate survives the merge.
    expect(merged.quotes[0].volumeB / merged.quotes[0].volumeA).toBeCloseTo(now.quotes[0].volumeB / now.quotes[0].volumeA)
    expect(merged.windowEnd).toBe(now.windowEnd)
  })

  it('drops a loop that only worked in the newest hour', () => {
    // Newest hour: 100 * 2.1 / 200 = 1.05. Hour before, E -> C only got 1.9.
    const now = hour([market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)], HOUR)
    const before = hour([market(D, E, 100, 100), market(E, C, 1.9, 1.9), market(D, C, 200, 200)], HOUR - 3600)
    const single = new Market([now])
    const both = new Market([combineHours([now, before])!])
    const value = valuate(single, D)
    const base = { ...input([], { [D]: 100 }, { options: { loopRate: 'instant' } }), divineValue: value, baseValue: value }
    expect(findLoops({ ...base, market: single, loopMarket: single })).toHaveLength(1)
    expect(findLoops({ ...base, market: single, loopMarket: both })).toEqual([])
  })
})

describe('checking a loop at the rates you see', () => {
  it('reruns the orders at new rates from the same start', () => {
    const run = simulateRoute([100, 2.1, 1 / 200], 100)!
    expect(run.amounts.map((a) => a.get)).toEqual([10000, 21000, 105])
    const worse = simulateRoute([100, 1.9, 1 / 200], 100)!
    expect(worse.end).toBe(95)
  })

  it('reports nothing when an order would get nothing', () => {
    expect(simulateRoute([0.001, 2], 100)).toBeNull()
  })
})
