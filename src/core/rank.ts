import type { Flip } from './types'

export type SortKey = 'profit' | 'percent' | 'trades'

export interface RankOptions {
  /** Fraction, 0.03 = 3%. */
  minProfitPct: number
  maxTrades: number
  sort: SortKey
}

export const DEFAULT_RANK_OPTIONS: RankOptions = {
  minProfitPct: 0.01,
  maxTrades: 4,
  sort: 'profit',
}

/** Drops flips below the minimum profit or above the trade limit, then sorts what's left. */
export function rankFlips(flips: Flip[], opts: RankOptions): Flip[] {
  const passing = flips.filter((f) => f.profitPct >= opts.minProfitPct && f.steps.length <= opts.maxTrades)
  switch (opts.sort) {
    case 'percent':
      return passing.sort((a, b) => b.profitPct - a.profitPct || b.profitBase - a.profitBase)
    case 'trades':
      return passing.sort((a, b) => a.steps.length - b.steps.length || b.profitBase - a.profitBase)
    default:
      return passing.sort((a, b) => b.profitBase - a.profitBase || a.steps.length - b.steps.length)
  }
}
