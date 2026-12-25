import { describe, expect, it } from 'vitest'
import { DEFAULT_RANK_OPTIONS, rankFlips, type Flip } from '../src/core'

function flip(key: string, profitBase: number, trades = 2, profitPct = 0.05): Flip {
  return {
    key,
    kind: trades === 2 ? 'two-way' : 'loop',
    start: 'x',
    route: [],
    steps: Array.from({ length: trades }, () => ({ from: 'x', to: 'y', give: 1, get: 1, rate: 1, gold: null, source: 'ggg' as const })),
    startAmount: 100,
    endAmount: 100 + profitPct * 100,
    profit: profitPct * 100,
    profitPct,
    profitBase,
    gold: null,
    limitedBy: 'holdings',
    dataTime: 0,
  }
}

const opts = DEFAULT_RANK_OPTIONS

describe('ranking', () => {
  it('sorts by profit', () => {
    const r = rankFlips([flip('a', 1), flip('b', 3), flip('c', 2)], opts)
    expect(r.map((f) => f.key)).toEqual(['b', 'c', 'a'])
  })

  it('puts the flip with fewer trades first when profit is equal', () => {
    const r = rankFlips([flip('long', 1, 4), flip('short', 1, 3)], opts)
    expect(r.map((f) => f.key)).toEqual(['short', 'long'])
  })

  it('filters by minimum profit and trade count', () => {
    const list = [flip('low', 1, 2, 0.005), flip('long', 1, 4), flip('ok', 1, 3)]
    const r = rankFlips(list, { ...opts, minProfitPct: 0.01, maxTrades: 3 })
    expect(r.map((f) => f.key)).toEqual(['ok'])
  })

  it('can sort by percent or trades', () => {
    const list = [flip('a', 3, 4, 0.02), flip('b', 1, 2, 0.09), flip('c', 2, 3, 0.04)]
    expect(rankFlips(list, { ...opts, sort: 'percent' }).map((f) => f.key)).toEqual(['b', 'c', 'a'])
    expect(rankFlips(list, { ...opts, sort: 'trades' }).map((f) => f.key)).toEqual(['b', 'c', 'a'])
  })
})
