import type { FinderOptions, Flip, GoldModel, Holdings, ItemId, SortKey, SourceId } from '../core'

export interface Settings {
  league: string | null
  baseCurrency: ItemId
  /** Contact put in the User-Agent, as GGG asks. */
  contact: string
  ninjaEnabled: boolean
  finder: FinderOptions
  gold: GoldModel
  minProfitPct: number
  maxTrades: number
  sort: SortKey
  /** Which kinds of flip the list shows. */
  show: 'all' | 'loop' | 'two-way'
  notify: { enabled: boolean; minProfitPct: number }
  historyDays: number
  backfillHours: number
}

export interface ItemView {
  id: ItemId
  name: string
  /** `icon://` url served from the local cache. */
  icon: string
  tier: number
  category: string
}

export type FetchState = 'idle' | 'loading' | 'error' | 'rate-limited' | 'waiting'

export interface SourceStatus {
  source: SourceId
  state: FetchState
  message?: string
  /** When a rate limit or error retry runs, unix ms. */
  retryAt?: number
  /** Window end of the newest data held for the current league, unix ms. */
  dataTime?: number
  nextCheckAt?: number
}

export interface UpdateStatus {
  state: 'idle' | 'available' | 'dismissed' | 'downloading' | 'installing' | 'error'
  version?: string
  percent?: number
  message?: string
}

export interface AppView {
  now: number
  leagues: string[]
  league: string | null
  /** Set when the saved league is no longer listed. */
  endedLeague: string | null
  settings: Settings
  holdings: Holdings
  gold: number
  items: ItemView[]
  flips: Flip[]
  hiddenByGold: number
  ggg: SourceStatus
  ninja: SourceStatus
  /** Manual refresh is allowed again from this time, unix ms. */
  refreshReadyAt: number
  refreshMessage: string | null
  goldCalibration: { samples: number; perDivine: number; flat: number }
  divineValue: Record<ItemId, number>
  baseValue: Record<ItemId, number>
  version: string
  update: UpdateStatus
}

export interface HistoryPointView {
  time: number
  low: number
  high: number
}

export interface Api {
  getView(): Promise<AppView>
  onView(cb: (view: AppView) => void): () => void
  setLeague(league: string): Promise<void>
  setHolding(item: ItemId, amount: number | null): Promise<void>
  setGold(amount: number): Promise<void>
  updateSettings(patch: DeepPartial<Settings>): Promise<void>
  refresh(): Promise<void>
  recordGoldFee(item: ItemId, amount: number, gold: number): Promise<void>
  clearGoldFees(): Promise<void>
  pairHistory(a: ItemId, b: ItemId): Promise<HistoryPointView[]>
  installUpdate(): Promise<void>
  dismissUpdate(): Promise<void>
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }
