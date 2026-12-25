import { describe, expect, it } from 'vitest'
import { DEFAULT_RANK_OPTIONS, orderByProfitWithGoldTiebreak, rankFlips, type Flip } from '../src/core'

function flip(key: string, profitBase: number, gold: number, trades = 2, profitPct = 0.05): Flip {
  return {
    key,
    kind: trades === 2 ? 'two-way' : 'loop',
    start: 'x',
    route: [],
    steps: Array.from({ length: trades }, () => ({ from: 'x', to: 'y', give: 1, get: 1, rate: 1, gold: 0, source: 'ggg' as const })),
    startAmount: 100,
    endAmount: 100 + profitPct * 100,
    profit: profitPct * 100,
    profitPct,
    profitBase,
    gold,
    limitedBy: 'holdings',
    dataTime: 0,
  }
}

const opts = { ...DEFAULT_RANK_OPTIONS, goldBalance: 1e9 }

describe('ranking', () => {
  it('sorts by profit', () => {
    const r = rankFlips([flip('a', 1, 0), flip('b', 3, 0), flip('c', 2, 0)], opts)
    expect(r.flips.map((f) => f.key)).toEqual(['b', 'c', 'a'])
  })

  it('puts the cheaper flip first when profits are close', () => {
    const list = [flip('pricey', 1.0, 5000), flip('cheap', 0.98, 1200), flip('small', 0.5, 100)]
    expect(orderByProfitWithGoldTiebreak(list, 0.05).map((f) => f.key)).toEqual(['cheap', 'pricey', 'small'])
  })

  it('does not let gold beat a clearly bigger profit', () => {
    const list = [flip('big', 1.0, 5000), flip('cheap', 0.8, 100)]
    expect(orderByProfitWithGoldTiebreak(list, 0.05).map((f) => f.key)).toEqual(['big', 'cheap'])
  })

  it('filters by minimum profit and trade count', () => {
    const list = [flip('low', 1, 0, 2, 0.005), flip('long', 1, 0, 4), flip('ok', 1, 0, 3)]
    const r = rankFlips(list, { ...opts, minProfitPct: 0.01, maxTrades: 3 })
    expect(r.flips.map((f) => f.key)).toEqual(['ok'])
  })

  it('can sort by gold, percent or trades', () => {
    const list = [flip('a', 3, 900, 4, 0.02), flip('b', 1, 100, 2, 0.09), flip('c', 2, 500, 3, 0.04)]
    expect(rankFlips(list, { ...opts, sort: 'gold' }).flips.map((f) => f.key)).toEqual(['b', 'c', 'a'])
    expect(rankFlips(list, { ...opts, sort: 'percent' }).flips.map((f) => f.key)).toEqual(['b', 'c', 'a'])
    expect(rankFlips(list, { ...opts, sort: 'trades' }).flips.map((f) => f.key)).toEqual(['b', 'c', 'a'])
  })
})
