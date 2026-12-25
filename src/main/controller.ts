import {
  buildCatalog,
  combineHours,
  DEFAULT_FINDER_OPTIONS,
  DEFAULT_RANK_OPTIONS,
  DIVINE,
  findFlips,
  formatPct,
  lastCompleteHour,
  Market,
  nextGggCheck,
  nextNinjaCheck,
  rankFlips,
  valuate,
  type CatalogItem,
  type ItemNames,
  type Flip,
  type ItemId,
  type Snapshot,
  type TradeStatic,
} from '../core'
import type { AppView, DeepPartial, ItemView, Settings, SourceStatus, UpdateStatus } from '../shared/types'
import type { Store } from './db'
import { Http, RateLimitedError } from './http'
import bundledNames from '../core/data/item-names.json'
import { fetchItemNames, fetchLeagues, fetchTradeStatic, GggSource, NinjaSource, type UpdateContext } from './sources'

export const DEFAULT_SETTINGS: Settings = {
  league: null,
  baseCurrency: DIVINE,
  contact: '',
  ninjaEnabled: false,
  finder: DEFAULT_FINDER_OPTIONS,
  goldFees: {},
  minProfitPct: DEFAULT_RANK_OPTIONS.minProfitPct,
  maxTrades: DEFAULT_RANK_OPTIONS.maxTrades,
  sort: DEFAULT_RANK_OPTIONS.sort,
  show: 'all',
  notify: { enabled: false, minProfitPct: 0.05 },
  historyDays: 7,
  backfillHours: 12,
}

const MIN = 60_000
const SETTINGS_VERSION = 5
const DAY = 86_400_000
const REFRESH_COOLDOWN = MIN
const NINJA_MANUAL_GAP = 10 * MIN
const NINJA_MAX_AGE = 2 * 3_600_000

function merge<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (!patch) return base
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(patch)) {
    const cur = out[k]
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object'
        ? merge(cur, v as DeepPartial<typeof cur>)
        : v
  }
  return out as T
}

export function iconUrl(url: string): string {
  return `icon://cache/${encodeURIComponent(url)}`
}

interface MarketState {
  key: string
  market: Market
  catalog: Map<ItemId, CatalogItem>
  divineValue: Map<ItemId, number>
  baseValue: Map<ItemId, number>
  items: ItemView[]
  ggg?: Snapshot
  /** Several hours combined, so loop steps are priced at their worst rate across them. */
  loopMarket: Market
}

export class Controller {
  settings: Settings
  readonly http: Http
  private ggg: GggSource
  private ninja: NinjaSource
  private leagues: string[] = []
  private leaguesFromTrade = false
  private tradeStatic: TradeStatic | null = null
  private names: ItemNames = bundledNames as ItemNames
  private namesVersion = 0
  private gggStatus: SourceStatus = { source: 'ggg', state: 'idle' }
  private ninjaStatus: SourceStatus = { source: 'ninja', state: 'idle' }
  private gggTimer?: NodeJS.Timeout
  private ninjaTimer?: NodeJS.Timeout
  private gggErrors = 0
  private ninjaErrors = 0
  private lastNinjaFetch = 0
  private refreshReadyAt = 0
  private refreshMessage: string | null = null
  private marketState: MarketState | null = null
  private listeners = new Set<(v: AppView) => void>()
  private backfilling = false
  private stopped = false
  private update: UpdateStatus = { state: 'idle' }

  constructor(
    private store: Store,
    private version: string,
    private notify: (title: string, body: string) => void,
  ) {
    const saved = store.getSetting<DeepPartial<Settings>>('settings')
    this.settings = merge(DEFAULT_SETTINGS, saved)
    const savedVersion = store.getSetting<number>('settingsVersion') ?? 1
    if (saved && savedVersion < SETTINGS_VERSION) {
      // 0.1.2 changed how flips are found; old saved numbers would hide most loops.
      this.settings = merge(this.settings, {
        finder: { minLiquidityDivine: 20, volumeShare: 0.25, loopRate: 'instant', includeTwoWay: true },
        maxTrades: Math.min(6, Math.max(2, this.settings.maxTrades)),
      })
      store.setSetting('settings', this.settings)
    }
    if (saved && savedVersion < 4) {
      // 0.1.5 replaced the gold estimate with fees entered per currency.
      const old = this.settings as unknown as { gold?: unknown; sort: string }
      delete old.gold
      if (old.sort === 'gold') this.settings.sort = 'profit'
      store.setSetting('settings', this.settings)
    }
    if (saved && savedVersion < 5) {
      // 0.1.7 prices loops at the average rate from the latest hour by default.
      this.settings = merge(this.settings, { finder: { loopRate: 'average', loopHours: 1 } })
      store.setSetting('settings', this.settings)
    }
    store.setSetting('settingsVersion', SETTINGS_VERSION)
    this.lastNinjaFetch = store.getSetting<number>('lastNinjaFetch') ?? 0
    this.http = new Http(this.userAgent, (host) => (host === 'poe.ninja' ? 1500 : 1000))
    this.ggg = new GggSource(this.http, store)
    this.ninja = new NinjaSource(this.http, store)
  }

  readonly userAgent = () =>
    `OAuth poe2-flip-finder/${this.version} (contact: ${this.settings.contact.trim() || 'not set'})`

  // lifecycle ---------------------------------------------------------------

  async start() {
    this.store.pruneBatches(Date.now() - this.settings.historyDays * DAY)
    await Promise.all([this.loadLeagues(), this.loadStatic(), this.loadNames()])
    this.broadcast()
    void this.runGgg()
    this.scheduleNinja()
    setInterval(() => {
      void this.loadLeagues().then(() => this.broadcast())
      void this.loadStatic()
      void this.loadNames()
      this.store.pruneBatches(Date.now() - this.settings.historyDays * DAY)
    }, 6 * 3_600_000)
  }

  stop() {
    this.stopped = true
    clearTimeout(this.gggTimer)
    clearTimeout(this.ninjaTimer)
  }

  onView(cb: (v: AppView) => void) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  setUpdate(status: UpdateStatus) {
    this.update = status
    this.broadcast()
  }

  private broadcast() {
    if (this.listeners.size === 0) return
    const view = this.view()
    for (const cb of this.listeners) cb(view)
  }

  // reference data ----------------------------------------------------------

  private async cached<T>(key: string, maxAge: number, load: () => Promise<T>): Promise<T | null> {
    const hit = this.store.getCache<T>(key)
    if (hit && Date.now() - hit.fetchedAt < maxAge) return hit.value
    try {
      const value = await load()
      this.store.setCache(key, value)
      return value
    } catch {
      return hit?.value ?? null
    }
  }

  private async loadLeagues() {
    const fromTrade = await this.cached('leagues', DAY, () => fetchLeagues(this.http))
    if (fromTrade?.length) {
      this.leagues = fromTrade
      this.leaguesFromTrade = true
    } else {
      // Trade site unreachable: offer the leagues the exchange data covers.
      this.leagues = this.store.gggLeagues()
      this.leaguesFromTrade = false
    }
    if (!this.settings.league && this.leagues.length) this.saveSettings({ league: this.leagues[0] })
  }

  private async loadStatic() {
    const data = await this.cached('trade-static', DAY, () => fetchTradeStatic(this.http))
    if (data) {
      this.tradeStatic = data
      this.marketState = null
    }
  }

  private async loadNames() {
    const remote = await this.cached('item-names', DAY, () => fetchItemNames(this.http))
    if (remote) {
      // The bundled list covers items the download might not have yet, and the other way round.
      this.names = { ...(bundledNames as ItemNames), ...remote }
      this.namesVersion++
      this.marketState = null
    }
  }

  // league ------------------------------------------------------------------

  private activeLeague(): { league: string | null; ended: string | null } {
    const saved = this.settings.league
    if (!saved) return { league: null, ended: null }
    if (this.leaguesFromTrade && this.leagues.length && !this.leagues.includes(saved)) return { league: null, ended: saved }
    return { league: saved, ended: null }
  }

  private context(league: string): UpdateContext {
    const idByName = new Map<string, ItemId>()
    for (const item of this.market(league)?.catalog.values() ?? []) idByName.set(item.name, item.id)
    return { league, leagues: this.leagues, idByName }
  }

  // fetching ----------------------------------------------------------------

  private scheduleGgg(at: number) {
    clearTimeout(this.gggTimer)
    if (this.stopped) return
    this.gggStatus.nextCheckAt = at
    this.gggTimer = setTimeout(() => void this.runGgg(), Math.max(1000, at - Date.now()))
  }

  private async runGgg() {
    const { league } = this.activeLeague()
    const target = league ?? this.leagues[0]
    if (!target) {
      this.scheduleGgg(Date.now() + 5 * MIN)
      return
    }
    this.gggStatus = { ...this.gggStatus, state: 'loading', message: undefined, retryAt: undefined }
    this.broadcast()
    try {
      const result = await this.ggg.update(this.context(target))
      this.gggErrors = 0
      const haveUntil = this.store.latestWindowEnd('ggg')
      const newest = (lastCompleteHour(Date.now()) + 3600) * 1000
      this.gggStatus.state = haveUntil >= newest ? 'idle' : 'waiting'
      this.gggStatus.message =
        this.gggStatus.state === 'waiting' ? 'GGG has not published the last hour yet.' : undefined
      if (result.saved.length) this.marketState = null
      this.scheduleGgg(nextGggCheck(Date.now(), haveUntil))
      if (result.saved.length) this.checkNotifications()
      void this.backfill(target)
    } catch (e) {
      this.handleError(this.gggStatus, e, ++this.gggErrors, (at) => this.scheduleGgg(at))
    }
    this.broadcast()
  }

  private async backfill(league: string) {
    if (this.backfilling || this.settings.backfillHours <= 0) return
    this.backfilling = true
    try {
      await this.ggg.backfill(this.settings.backfillHours, this.context(league), () => this.stopped)
    } catch {
      // History is a nice-to-have; the next hourly run tries again.
    } finally {
      this.backfilling = false
    }
  }

  private scheduleNinja() {
    clearTimeout(this.ninjaTimer)
    if (this.stopped || !this.settings.ninjaEnabled) {
      this.ninjaStatus = { source: 'ninja', state: 'idle' }
      return
    }
    const at = nextNinjaCheck(Date.now(), this.lastNinjaFetch)
    this.ninjaStatus.nextCheckAt = at
    this.ninjaTimer = setTimeout(() => void this.runNinja(), Math.max(1000, at - Date.now()))
  }

  private async runNinja() {
    const { league } = this.activeLeague()
    if (!league || !this.settings.ninjaEnabled) return
    this.ninjaStatus = { ...this.ninjaStatus, state: 'loading', message: undefined, retryAt: undefined }
    this.broadcast()
    try {
      await this.ninja.update(this.context(league))
      this.ninjaErrors = 0
      this.lastNinjaFetch = Date.now()
      this.store.setSetting('lastNinjaFetch', this.lastNinjaFetch)
      this.ninjaStatus.state = 'idle'
      this.marketState = null
      this.scheduleNinja()
      this.checkNotifications()
    } catch (e) {
      this.handleError(this.ninjaStatus, e, ++this.ninjaErrors, (at) => {
        clearTimeout(this.ninjaTimer)
        this.ninjaStatus.nextCheckAt = at
        this.ninjaTimer = setTimeout(() => void this.runNinja(), Math.max(1000, at - Date.now()))
      })
    }
    this.broadcast()
  }

  private handleError(status: SourceStatus, e: unknown, attempt: number, retry: (at: number) => void) {
    if (e instanceof RateLimitedError) {
      status.state = 'rate-limited'
      status.retryAt = e.retryAt
      status.message = 'Rate limited by the server.'
      retry(e.retryAt + 1000)
      return
    }
    const wait = Math.min(30, 5 * 2 ** (attempt - 1)) * MIN
    status.state = 'error'
    status.message = (e as Error)?.message || 'Request failed.'
    status.retryAt = Date.now() + wait
    retry(status.retryAt)
  }

  /** Manual refresh: checks both sources now, within their limits. */
  async refresh() {
    const now = Date.now()
    if (now < this.refreshReadyAt) return
    this.refreshReadyAt = now + REFRESH_COOLDOWN
    const tasks: Promise<void>[] = []
    const haveUntil = this.store.latestWindowEnd('ggg')
    const newest = (lastCompleteHour(now) + 3600) * 1000
    if (this.gggStatus.state === 'rate-limited' && (this.gggStatus.retryAt ?? 0) > now) {
      this.refreshMessage = 'GGG asked us to wait. Retrying when the countdown ends.'
    } else if (haveUntil >= newest) {
      const next = new Date(newest + 3_600_000 + 2 * MIN)
      this.refreshMessage = `You have the newest hour. The next one is out around ${next.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    } else {
      this.refreshMessage = null
      tasks.push(this.runGgg())
    }
    if (this.settings.ninjaEnabled && now - this.lastNinjaFetch >= NINJA_MANUAL_GAP) tasks.push(this.runNinja())
    this.broadcast()
    await Promise.all(tasks)
    setTimeout(() => this.broadcast(), REFRESH_COOLDOWN + 50)
  }

  // computation -------------------------------------------------------------

  private market(league: string): MarketState | null {
    const ggg = this.store.latestSnapshot('ggg', league)
    let ninja = this.settings.ninjaEnabled ? this.store.latestSnapshot('ninja', league) : undefined
    if (ninja && Date.now() - ninja.windowEnd > NINJA_MAX_AGE) ninja = undefined
    const loopHours = Math.max(1, Math.round(this.settings.finder.loopHours))
    const key = [league, ggg?.windowEnd, ggg?.fetchedAt, ninja?.fetchedAt, this.settings.baseCurrency, !!this.tradeStatic, this.namesVersion, loopHours].join('|')
    if (this.marketState?.key === key) return this.marketState
    const snaps = [ggg, ninja].filter((s): s is Snapshot => !!s)
    const market = new Market(snaps)
    const catalog = buildCatalog(this.tradeStatic, market.items(), this.names)
    const divineValue = valuate(market, DIVINE)
    const baseValue = this.settings.baseCurrency === DIVINE ? divineValue : valuate(market, this.settings.baseCurrency)
    const traded = new Map<ItemId, number>()
    for (const e of market.edges.values()) traded.set(e.from, (traded.get(e.from) ?? 0) + e.volumeFrom * (divineValue.get(e.from) ?? 0))
    const items = [...catalog.values()]
      .sort((a, b) => (traded.get(b.id) ?? 0) - (traded.get(a.id) ?? 0))
      .map((c) => ({ id: c.id, name: c.name, icon: c.icon ? iconUrl(c.icon) : '', tier: c.tier, category: c.category }))
    const combined = loopHours > 1 ? combineHours(this.store.recentSnapshots('ggg', league, loopHours)) : ggg
    const loopMarket = new Market([combined, ninja].filter((s): s is Snapshot => !!s))
    this.marketState = { key, market, catalog, divineValue, baseValue, items, ggg, loopMarket }
    return this.marketState
  }

  private flipCache: { key: string; flips: Flip[] } | null = null

  private computeFlips(league: string): { flips: Flip[]; state: MarketState | null } {
    const state = this.market(league)
    if (!state || state.market.edges.size === 0) return { flips: [], state }
    const holdings = this.store.holdings(league)
    const s = this.settings
    // The search only depends on these, so reuse the last result until one changes.
    const key = JSON.stringify([state.key, holdings, s.finder, s.goldFees, s.minProfitPct, s.maxTrades, s.sort, s.show])
    if (this.flipCache?.key === key) return { flips: this.flipCache.flips, state }
    const found = findFlips({
      market: state.market,
      loopMarket: state.loopMarket,
      holdings,
      divineValue: state.divineValue,
      baseValue: state.baseValue,
      fees: this.settings.goldFees,
      allowed: new Set(state.catalog.keys()),
      // The "up to N trades" filter is also how long a loop the search looks for.
      options: { ...this.settings.finder, maxLoopLength: Math.max(3, this.settings.maxTrades), minGain: this.settings.minProfitPct },
    })
    const shown = this.settings.show === 'all' ? found : found.filter((f) => f.kind === this.settings.show)
    const ranked = rankFlips(shown, {
      minProfitPct: this.settings.minProfitPct,
      maxTrades: this.settings.maxTrades,
      sort: this.settings.sort,
    })
    const flips = ranked.slice(0, 100)
    this.flipCache = { key, flips }
    return { flips, state }
  }

  private checkNotifications() {
    if (!this.settings.notify.enabled) return
    const { league } = this.activeLeague()
    if (!league) return
    const { flips, state } = this.computeFlips(league)
    const top = flips.find((f) => f.profitPct >= this.settings.notify.minProfitPct)
    if (!top || !state) return
    const key = `${league}|${top.key}|${top.dataTime}`
    if (this.store.wasNotified(key)) return
    this.store.markNotified(key)
    const names = top.route.map((id) => state.catalog.get(id)?.name ?? '?').join(' → ')
    this.notify('New flip found', `${names}: +${formatPct(top.profitPct)}`)
  }

  view(): AppView {
    const { league, ended } = this.activeLeague()
    const { flips, state } = league ? this.computeFlips(league) : { flips: [], state: null }
    const values = (m?: Map<ItemId, number>) => {
      const out: Record<ItemId, number> = {}
      if (m && state) for (const id of state.catalog.keys()) if (m.has(id)) out[id] = m.get(id)!
      return out
    }
    const ninjaSnap = league && this.settings.ninjaEnabled ? this.store.latestSnapshot('ninja', league) : undefined
    return {
      now: Date.now(),
      leagues: this.leagues,
      league,
      endedLeague: ended,
      settings: this.settings,
      holdings: league ? this.store.holdings(league) : {},
      items: state?.items ?? [],
      flips,
      ggg: { ...this.gggStatus, dataTime: state?.ggg?.windowEnd },
      ninja: { ...this.ninjaStatus, dataTime: ninjaSnap?.windowEnd },
      refreshReadyAt: this.refreshReadyAt,
      refreshMessage: Date.now() < this.refreshReadyAt ? this.refreshMessage : null,
      divineValue: values(state?.divineValue),
      baseValue: values(state?.baseValue),
      version: this.version,
      update: this.update,
    }
  }

  // user actions ------------------------------------------------------------

  saveSettings(patch: DeepPartial<Settings>) {
    const before = this.settings
    this.settings = merge(this.settings, patch)
    // Loops need at least 3 trades; 2 only makes sense with two-way flips on.
    if (!this.settings.finder.includeTwoWay && this.settings.maxTrades < 3) this.settings.maxTrades = 3
    if (!this.settings.finder.includeTwoWay && this.settings.show === 'two-way') this.settings.show = 'all'
    this.store.setSetting('settings', this.settings)
    if (before.ninjaEnabled !== this.settings.ninjaEnabled || before.league !== this.settings.league) this.scheduleNinja()
    this.marketState = null
    this.broadcast()
  }

  setLeague(league: string) {
    this.saveSettings({ league })
    // Every league comes in the same GGG download, so only fetch if nothing is stored yet.
    if (!this.store.latestSnapshot('ggg', league)) void this.runGgg()
  }

  setHolding(item: ItemId, amount: number | null) {
    const { league } = this.activeLeague()
    if (!league) return
    this.store.setHolding(league, item, amount === null ? null : Math.max(0, amount))
    this.broadcast()
  }

  /** Sets the gold fee per unit for a currency, or clears it with null. */
  setGoldFee(item: ItemId, perUnit: number | null) {
    const fees = { ...this.settings.goldFees }
    if (perUnit === null || !(perUnit >= 0)) delete fees[item]
    else fees[item] = perUnit
    this.settings = { ...this.settings, goldFees: fees }
    this.store.setSetting('settings', this.settings)
    this.broadcast()
  }

  pairHistory(a: ItemId, b: ItemId) {
    const { league } = this.activeLeague()
    if (!league) return []
    return this.store.pairHistory(league, a, b, Date.now() - this.settings.historyDays * DAY)
  }
}
