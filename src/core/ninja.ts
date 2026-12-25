import type { ItemId, Quote } from './types'

/** https://poe.ninja/poe2/api/economy/exchange/current/overview?league=..&type=Currency */
export interface NinjaOverview {
  items: { id: string; name: string; image?: string; detailsId?: string }[]
  lines: { id: string; primaryValue: number }[]
}

/** https://poe.ninja/poe2/api/economy/exchange/current/details?league=..&type=Currency&id=<detailsId> */
export interface NinjaDetails {
  item: { id: string; name: string }
  pairs: { id: string; rate: number; volumePrimaryValue: number }[]
}

/**
 * poe.ninja prices each item against Divine and Exalted only, as one rate per
 * pair, so its quotes have no range (low = high). `rate` is units of the pair
 * currency for 1 of the item; volume is a day's trade valued in Divine.
 */
export function quotesFromNinja(details: NinjaDetails[], idOf: (ninjaId: string) => ItemId | undefined): Quote[] {
  const quotes: Quote[] = []
  for (const d of details) {
    const a = idOf(d.item.id)
    if (!a) continue
    const divinePair = d.pairs.find((p) => p.id === 'divine')
    const itemInDivine = d.item.id === 'divine' ? 1 : divinePair?.rate
    for (const p of d.pairs) {
      const b = idOf(p.id)
      if (!b || b === a || !(p.rate > 0)) continue
      const hourlyDivine = (p.volumePrimaryValue ?? 0) / 24
      const volumeA = itemInDivine ? hourlyDivine / itemInDivine : 0
      quotes.push({
        a,
        b,
        low: p.rate,
        high: p.rate,
        volumeA,
        volumeB: volumeA * p.rate,
        stockA: 0,
        stockB: 0,
        source: 'ninja',
      })
    }
  }
  return quotes
}
