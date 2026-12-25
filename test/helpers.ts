import { calibrate, DEFAULT_GOLD_MODEL, Market, snapshotsFromGgg, valuate, DIVINE } from '../src/core'
import type { FinderInput, GggMarket, GggResponse, Holdings, ItemId } from '../src/core'

export const D = DIVINE
export const E = 'Metadata/Items/Currency/CurrencyAddModToRare'
export const C = 'Metadata/Items/Currency/CurrencyRerollRare'
export const A = 'Metadata/Items/Currency/CurrencyUpgradeToRare'

export const HOUR = 1798189200

/** A GGG market where 1 A got between `low` and `high` B last hour. */
export function market(
  a: ItemId,
  b: ItemId,
  low: number,
  high: number,
  volumeA = 1e9,
  volumeB = volumeA * Math.sqrt(low * high),
  stockA = 0,
  stockB = 0,
): GggMarket {
  return {
    league: 'Test',
    market_id: `${a}|${b}`,
    market_pair: [a, b],
    volume_traded: { [a]: volumeA, [b]: volumeB },
    lowest_stock: { [a]: stockA, [b]: stockB },
    highest_stock: { [a]: stockA, [b]: stockB },
    lowest_ratio: { [a]: 1, [b]: low },
    highest_ratio: { [a]: 1, [b]: high },
  }
}

export function input(markets: GggMarket[], holdings: Holdings, extra: Partial<FinderInput> = {}): FinderInput {
  const res: GggResponse = { next_change_id: HOUR + 3600, markets }
  const m = new Market(snapshotsFromGgg(res, HOUR, 0))
  const divineValue = valuate(m, D)
  return {
    market: m,
    holdings,
    divineValue,
    baseValue: divineValue,
    gold: calibrate(DEFAULT_GOLD_MODEL, []),
    ...extra,
  }
}
