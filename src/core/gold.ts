import type { ItemId } from './types'

/**
 * Gold paid per order is estimated as `flat + perDivine * value`, where value
 * is what the sold currency is worth in Divine Orbs. GGG doesn't publish the
 * real formula, so both numbers are settings and `perDivine` is refined from
 * fees the player records.
 */
export interface GoldModel {
  flat: number
  perDivine: number
}

export const DEFAULT_GOLD_MODEL: GoldModel = { flat: 100, perDivine: 1000 }

export interface GoldRecord {
  item: ItemId
  amount: number
  /** Value of `amount` in Divine Orbs when it was recorded. */
  valueDivine: number
  gold: number
}

export interface GoldCalibration {
  flat: number
  perDivine: number
  perItem: Map<ItemId, number>
  samples: number
}

/** Minimum records for one currency before it gets its own rate. */
export const PER_ITEM_MIN_SAMPLES = 3

/** Least-squares slope through the origin of (value, gold - flat). */
function fitSlope(records: GoldRecord[], flat: number): number | null {
  let num = 0
  let den = 0
  for (const r of records) {
    if (!(r.valueDivine > 0) || !(r.gold >= 0)) continue
    num += r.valueDivine * (r.gold - flat)
    den += r.valueDivine * r.valueDivine
  }
  if (den === 0) return null
  return Math.max(0, num / den)
}

export function calibrate(model: GoldModel, records: GoldRecord[]): GoldCalibration {
  const perItem = new Map<ItemId, number>()
  const byItem = new Map<ItemId, GoldRecord[]>()
  for (const r of records) {
    const list = byItem.get(r.item) ?? []
    list.push(r)
    byItem.set(r.item, list)
  }
  for (const [item, list] of byItem) {
    if (list.length < PER_ITEM_MIN_SAMPLES) continue
    const k = fitSlope(list, model.flat)
    if (k !== null) perItem.set(item, k)
  }
  const global = fitSlope(records, model.flat)
  return {
    flat: model.flat,
    perDivine: global ?? model.perDivine,
    perItem,
    samples: records.length,
  }
}

export function orderGold(cal: GoldCalibration, item: ItemId, valueDivine: number): number {
  const k = cal.perItem.get(item) ?? cal.perDivine
  return Math.max(0, Math.round(cal.flat + k * Math.max(0, valueDivine)))
}
