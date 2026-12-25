/** GGG base item id, e.g. `Metadata/Items/Currency/CurrencyModValues` (Divine Orb). */
export type ItemId = string

export type SourceId = 'ggg' | 'ninja'

/**
 * One currency pair from one data source over one time window.
 * Rates are always "units of B received for 1 unit of A".
 */
export interface Quote {
  a: ItemId
  b: ItemId
  /** Lowest B-per-A rate seen in the window. */
  low: number
  /** Highest B-per-A rate seen in the window. */
  high: number
  /** Units of A traded in the window. */
  volumeA: number
  /** Units of B traded in the window. */
  volumeB: number
  /** Typical units of A on offer, 0 when unknown. */
  stockA: number
  /** Typical units of B on offer, 0 when unknown. */
  stockB: number
  source: SourceId
}

/** All quotes one source produced for one league and one window. */
export interface Snapshot {
  source: SourceId
  league: string
  /** Window start, unix ms. */
  windowStart: number
  /** Window end, unix ms. Data age is measured from here. */
  windowEnd: number
  fetchedAt: number
  quotes: Quote[]
}

/** A directed market edge: give `from`, receive `to`. */
export interface Edge {
  from: ItemId
  to: ItemId
  /** `to` per `from`, worst rate seen. */
  low: number
  /** `to` per `from`, best rate seen. */
  high: number
  /** The hour's average rate (volume-weighted), or the middle of low and high. */
  mid: number
  /** Units of `from` traded per hour. */
  volumeFrom: number
  /** Units of `to` on offer, 0 when unknown. */
  stockTo: number
  source: SourceId
  /** Window end of the data behind this edge, unix ms. */
  windowEnd: number
}

export interface Step {
  from: ItemId
  to: ItemId
  give: number
  get: number
  /** Target rate, `to` per `from`. Taking a higher rate is fine. */
  rate: number
  /** Gold for this order, from the fee of the currency received. Null until that fee is entered. */
  gold: number | null
  source: SourceId
  /** Rough minutes for a waiting order to fill, for two-way flips. Loop steps fill straight away. */
  waitMinutes?: number
}

export type FlipKind = 'two-way' | 'loop'

export interface Flip {
  /** Stable key for the route, used for checkboxes and notifications. */
  key: string
  kind: FlipKind
  start: ItemId
  /** Items visited, starting and ending with `start`. */
  route: ItemId[]
  steps: Step[]
  startAmount: number
  endAmount: number
  /** Profit in units of `start`. */
  profit: number
  /** Profit as a fraction of `startAmount` (0.05 = 5%). */
  profitPct: number
  /** Profit valued in the chosen base currency. */
  profitBase: number
  /** Gold for every order together, or null if any order's fee is unknown. */
  gold: number | null
  /** What capped the size: the amount held or estimated market depth. */
  limitedBy: 'holdings' | 'liquidity'
  /** Oldest window end among the steps, unix ms. */
  dataTime: number
  /** Rough total minutes waiting for fills, for two-way flips. */
  waitMinutes?: number
}

export type Holdings = Record<ItemId, number>
