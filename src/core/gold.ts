import type { ItemId } from './types'

/**
 * Gold fee per unit of each currency, keyed by the currency you receive (the
 * "I want" side of the order). The exchange charges the same fee for every
 * unit, so 1 Divine Orb at 800 gold means 3 cost 2,400.
 */
export type GoldFees = Record<ItemId, number>

/** Gold for an order that receives `amount` of `item`, or null if that currency's fee isn't known yet. */
export function orderGold(fees: GoldFees, item: ItemId, amount: number): number | null {
  const perUnit = fees[item]
  if (perUnit === undefined || !(perUnit >= 0)) return null
  return Math.round(perUnit * amount)
}

/** Adds up order fees; null if any of them is unknown. */
export function totalGold(fees: (number | null)[]): number | null {
  let sum = 0
  for (const f of fees) {
    if (f === null) return null
    sum += f
  }
  return sum
}

/** Per-unit fee from the total gold the game showed for an order receiving `amount` units. */
export function feePerUnit(totalGold: number, amount: number): number {
  return totalGold / amount
}
