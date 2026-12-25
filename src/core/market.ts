import type { Edge, ItemId, Quote, Snapshot, SourceId } from './types'

/** One market from https://web.poecdn.com/api/currency-exchange/poe2/<id> */
export interface GggMarket {
  league: string
  market_id: string
  market_pair?: [ItemId, ItemId]
  volume_traded: Record<ItemId, number>
  lowest_stock: Record<ItemId, number>
  highest_stock: Record<ItemId, number>
  lowest_ratio: Record<ItemId, number>
  highest_ratio: Record<ItemId, number>
}

export interface GggResponse {
  next_change_id: number
  markets: GggMarket[]
}

/**
 * Turns one GGG market into a quote.
 *
 * A ratio like `{ A: 23, B: 1 }` means 23 A traded for 1 B. `lowest_ratio` and
 * `highest_ratio` are the hour's lowest and highest A-per-B ratios. Markets with
 * no trades report zeros and are skipped.
 */
export function quoteFromGgg(m: GggMarket): Quote | null {
  const pair = m.market_pair ?? (m.market_id.split('|') as [ItemId, ItemId])
  const [a, b] = pair
  if (!a || !b || a === b) return null
  const ratios = [m.lowest_ratio, m.highest_ratio]
    .map((r) => (r && r[a] > 0 && r[b] > 0 ? r[b] / r[a] : 0))
    .filter((r) => r > 0)
  if (ratios.length === 0) return null
  const volumeA = m.volume_traded?.[a] ?? 0
  const volumeB = m.volume_traded?.[b] ?? 0
  if (volumeA <= 0 && volumeB <= 0) return null
  const stock = (side: ItemId) => ((m.lowest_stock?.[side] ?? 0) + (m.highest_stock?.[side] ?? 0)) / 2
  return {
    a,
    b,
    low: Math.min(...ratios),
    high: Math.max(...ratios),
    volumeA,
    volumeB,
    stockA: stock(a),
    stockB: stock(b),
    source: 'ggg',
  }
}

/** Splits one hourly GGG response into one snapshot per league. */
export function snapshotsFromGgg(res: GggResponse, hourStartSec: number, fetchedAt: number): Snapshot[] {
  const byLeague = new Map<string, Snapshot>()
  for (const m of res.markets) {
    const q = quoteFromGgg(m)
    if (!q) continue
    let snap = byLeague.get(m.league)
    if (!snap) {
      snap = {
        source: 'ggg',
        league: m.league,
        windowStart: hourStartSec * 1000,
        windowEnd: (hourStartSec + 3600) * 1000,
        fetchedAt,
        quotes: [],
      }
      byLeague.set(m.league, snap)
    }
    snap.quotes.push(q)
  }
  return [...byLeague.values()]
}

/**
 * The hour's average rate: units of B traded divided by units of A traded.
 * Falls back to the middle of the range when volumes don't fit inside it.
 */
export function middleRate(q: Quote): number {
  const geometric = Math.sqrt(q.low * q.high)
  if (!(q.volumeA > 0) || !(q.volumeB > 0)) return geometric
  const average = q.volumeB / q.volumeA
  return average >= q.low * 0.999 && average <= q.high * 1.001 ? average : geometric
}

const SOURCE_PRIORITY: Record<SourceId, number> = { ggg: 0, ninja: 1 }

/**
 * Directed edges for every quote, both ways. When two sources quote the same
 * pair, the GGG data wins because it has a real rate range and stock.
 */
export class Market {
  readonly edges = new Map<string, Edge>()
  readonly out = new Map<ItemId, Edge[]>()

  constructor(snapshots: Snapshot[]) {
    const sorted = [...snapshots].sort((x, y) => SOURCE_PRIORITY[x.source] - SOURCE_PRIORITY[y.source])
    for (const snap of sorted) {
      for (const q of snap.quotes) {
        if (!(q.low > 0) || !(q.high >= q.low)) continue
        const mid = middleRate(q)
        this.add({
          from: q.a,
          to: q.b,
          low: q.low,
          high: q.high,
          mid,
          volumeFrom: q.volumeA,
          stockTo: q.stockB,
          source: q.source,
          windowEnd: snap.windowEnd,
        })
        this.add({
          from: q.b,
          to: q.a,
          low: 1 / q.high,
          high: 1 / q.low,
          mid: 1 / mid,
          volumeFrom: q.volumeB,
          stockTo: q.stockA,
          source: q.source,
          windowEnd: snap.windowEnd,
        })
      }
    }
  }

  private add(e: Edge) {
    const key = `${e.from}>${e.to}`
    if (this.edges.has(key)) return
    this.edges.set(key, e)
    const list = this.out.get(e.from) ?? []
    list.push(e)
    this.out.set(e.from, list)
  }

  edge(from: ItemId, to: ItemId): Edge | undefined {
    return this.edges.get(`${from}>${to}`)
  }

  items(): ItemId[] {
    return [...this.out.keys()]
  }
}

/**
 * Values every reachable item in `base` units, walking outward from `base`
 * one hop at a time and always taking the busiest market at each hop.
 */
export function valuate(market: Market, base: ItemId): Map<ItemId, number> {
  const value = new Map<ItemId, number>([[base, 1]])
  let frontier: ItemId[] = [base]
  while (frontier.length) {
    const best = new Map<ItemId, { v: number; weight: number }>()
    for (const known of frontier) {
      const kv = value.get(known)!
      for (const e of market.out.get(known) ?? []) {
        if (value.has(e.to)) continue
        // e goes known -> other: 1 known buys e.mid of other, so other = kv / mid.
        const weight = e.volumeFrom * kv
        const prev = best.get(e.to)
        if (!prev || weight > prev.weight) best.set(e.to, { v: kv / e.mid, weight })
      }
    }
    frontier = []
    for (const [item, { v }] of best) {
      value.set(item, v)
      frontier.push(item)
    }
  }
  return value
}

/**
 * Merges several hours of one source into a cautious snapshot for loops. A
 * pair is kept only if it traded in every hour; its worst rate is the worst
 * of all of them, its best rate the best, its average rate the newest hour's,
 * and its volume and stock the smallest seen, so a step has to have been busy
 * each hour. Most loops that
 * show up in a single hour are gone an hour later; ones that hold up at
 * several hours' worst rates last much more often.
 *
 * `hours` is newest first. The result keeps the newest hour's window.
 */
export function combineHours(hours: Snapshot[]): Snapshot | undefined {
  const [newest, ...older] = hours
  if (!newest) return undefined
  if (older.length === 0) return newest
  const lookup = older.map((s) => new Map(s.quotes.map((q) => [`${q.a}|${q.b}`, q])))
  const quotes: Quote[] = []
  for (const q of newest.quotes) {
    const past = lookup.map((m) => m.get(`${q.a}|${q.b}`))
    if (past.some((p) => !p)) continue
    const all = [q, ...(past as Quote[])]
    // Scale both volumes by the same factor so the newest hour's average rate
    // (volume B / volume A) is kept, while the size reflects the quietest hour.
    const scale = q.volumeA > 0 ? Math.min(1, ...all.map((x) => x.volumeA / q.volumeA)) : 1
    quotes.push({
      ...q,
      low: Math.min(...all.map((x) => x.low)),
      high: Math.max(...all.map((x) => x.high)),
      volumeA: q.volumeA * scale,
      volumeB: q.volumeB * scale,
      stockA: Math.min(...all.map((x) => x.stockA)),
      stockB: Math.min(...all.map((x) => x.stockB)),
    })
  }
  return { ...newest, quotes }
}
