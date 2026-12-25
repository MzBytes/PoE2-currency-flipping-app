import type { Flip } from './types'

export type SortKey = 'profit' | 'percent' | 'gold' | 'trades'

export interface RankOptions {
  goldBalance: number
  /** Fraction, 0.03 = 3%. */
  minProfitPct: number
  maxTrades: number
  sort: SortKey
  /** Flips whose profit is within this fraction of each other count as similar and are ordered by gold. */
  tieTolerance: number
}

export const DEFAULT_RANK_OPTIONS: Omit<RankOptions, 'goldBalance'> = {
  minProfitPct: 0.01,
  maxTrades: 4,
  sort: 'profit',
  tieTolerance: 0.05,
}

export interface Ranked {
  flips: Flip[]
  /** Flips that passed the filters but cost more gold than you have. */
  hiddenByGold: number
}

/**
 * Sorts by profit, then reorders runs of similar profit so the cheaper one in
 * gold comes first. Grouping walks down the list from each group's leader, so
 * the result doesn't depend on comparison order.
 */
export function orderByProfitWithGoldTiebreak(flips: Flip[], tolerance: number): Flip[] {
  const sorted = [...flips].sort((a, b) => b.profitBase - a.profitBase || a.gold - b.gold)
  const out: Flip[] = []
  let i = 0
  while (i < sorted.length) {
    const lead = sorted[i].profitBase
    let j = i + 1
    while (j < sorted.length && lead - sorted[j].profitBase <= Math.abs(lead) * tolerance) j++
    const group = sorted.slice(i, j).sort((a, b) => a.gold - b.gold || b.profitBase - a.profitBase)
    out.push(...group)
    i = j
  }
  return out
}

export function rankFlips(flips: Flip[], opts: RankOptions): Ranked {
  const passing = flips.filter((f) => f.profitPct >= opts.minProfitPct && f.steps.length <= opts.maxTrades)
  const affordable = passing.filter((f) => f.gold <= opts.goldBalance)
  let ordered: Flip[]
  switch (opts.sort) {
    case 'percent':
      ordered = [...affordable].sort((a, b) => b.profitPct - a.profitPct || a.gold - b.gold)
      break
    case 'gold':
      ordered = [...affordable].sort((a, b) => a.gold - b.gold || b.profitBase - a.profitBase)
      break
    case 'trades':
      ordered = [...affordable].sort((a, b) => a.steps.length - b.steps.length || b.profitBase - a.profitBase)
      break
    default:
      ordered = orderByProfitWithGoldTiebreak(affordable, opts.tieTolerance)
  }
  return { flips: ordered, hiddenByGold: passing.length - affordable.length }
}
