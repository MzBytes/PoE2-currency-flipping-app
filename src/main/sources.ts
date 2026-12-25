import {
  lastCompleteHour,
  quotesFromNinja,
  snapshotsFromGgg,
  type GggResponse,
  type ItemId,
  type NinjaDetails,
  type NinjaOverview,
  type Snapshot,
  type SourceId,
  type TradeStatic,
  namesFromRepoe,
  type ItemNames,
} from '../core'
import { RateLimitedError, type Http } from './http'
import type { Store } from './db'

export interface UpdateContext {
  league: string
  /** Leagues worth storing. */
  leagues: string[]
  /** Maps item names to exchange ids, for sources that only give names. */
  idByName: Map<string, ItemId>
}

export interface UpdateResult {
  /** Snapshots that were fetched and stored. */
  saved: Snapshot[]
  /** Newest window end now held for the league, unix ms. */
  dataTime: number
}

/**
 * Anything that can supply exchange quotes. The flip finder only sees the
 * snapshots these produce, so it doesn't care where they came from.
 */
export interface MarketDataSource {
  readonly id: SourceId
  update(ctx: UpdateContext): Promise<UpdateResult>
}

const GGG_EXCHANGE = 'https://web.poecdn.com/api/currency-exchange/poe2'
const TRADE_API = 'https://www.pathofexile.com/api/trade2/data'
const NINJA_API = 'https://poe.ninja/poe2/api/economy/exchange/current'

function keepLeague(name: string, leagues: string[]): boolean {
  // Private leagues end in "(PL12345)" and nobody else can trade in them.
  return leagues.includes(name) || !/\(PL\d+\)$/.test(name)
}

/**
 * GGG's official hourly digests. One response covers every league, so all of
 * them are stored and league switches need no extra request.
 */
export class GggSource implements MarketDataSource {
  readonly id = 'ggg' as const

  constructor(
    private http: Http,
    private store: Store,
  ) {}

  /** Fetches one hour. Returns null if GGG hasn't published it yet. */
  async fetchHour(hourStart: number, ctx: UpdateContext): Promise<Snapshot[] | null> {
    const res = await this.http.json<GggResponse>(`${GGG_EXCHANGE}/${hourStart}`)
    if (res.markets.length === 0 && res.next_change_id <= hourStart) return null
    const snaps = snapshotsFromGgg(res, hourStart, Date.now()).filter((s) => keepLeague(s.league, ctx.leagues))
    for (const s of snaps) this.store.saveSnapshot(s)
    return snaps
  }

  async update(ctx: UpdateContext): Promise<UpdateResult> {
    const target = lastCompleteHour(Date.now())
    const haveUntil = this.store.latestWindowEnd('ggg')
    let saved: Snapshot[] = []
    if (haveUntil < (target + 3600) * 1000) saved = (await this.fetchHour(target, ctx)) ?? []
    return { saved, dataTime: this.store.latestSnapshot('ggg', ctx.league)?.windowEnd ?? 0 }
  }

  /** Fills in missing past hours for the history chart, oldest last. */
  async backfill(hours: number, ctx: UpdateContext, shouldStop: () => boolean) {
    const newest = lastCompleteHour(Date.now())
    for (let i = 1; i <= hours; i++) {
      if (shouldStop()) return
      const hour = newest - i * 3600
      if (this.store.hasBatch('ggg', ctx.league, hour * 1000)) continue
      await this.fetchHour(hour, ctx)
      // Past hours never change, so there is no hurry.
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
}

/**
 * poe.ninja's exchange prices. Unofficial, so it is off by default, polled at
 * most hourly, and every item's detail page is fetched slowly one at a time.
 */
export class NinjaSource implements MarketDataSource {
  readonly id = 'ninja' as const

  constructor(
    private http: Http,
    private store: Store,
  ) {}

  async update(ctx: UpdateContext): Promise<UpdateResult> {
    const q = `league=${encodeURIComponent(ctx.league)}&type=Currency`
    const overview = await this.http.json<NinjaOverview>(`${NINJA_API}/overview?${q}`)
    const idByNinja = new Map<string, ItemId>()
    for (const item of overview.items) {
      const id = ctx.idByName.get(item.name)
      if (id) idByNinja.set(item.id, id)
    }
    const details: NinjaDetails[] = []
    for (const item of overview.items) {
      if (!idByNinja.has(item.id) || !item.detailsId) continue
      try {
        details.push(await this.http.json<NinjaDetails>(`${NINJA_API}/details?${q}&id=${encodeURIComponent(item.detailsId)}`))
      } catch (e) {
        // One missing item shouldn't lose the rest; a rate limit should stop the run.
        if (e instanceof RateLimitedError) throw e
      }
    }
    const now = Date.now()
    const snap: Snapshot = {
      source: 'ninja',
      league: ctx.league,
      windowStart: now - 3_600_000,
      windowEnd: now,
      fetchedAt: now,
      quotes: quotesFromNinja(details, (id) => idByNinja.get(id)),
    }
    this.store.saveSnapshot(snap)
    return { saved: [snap], dataTime: now }
  }
}

export interface TradeLeague {
  id: string
  realm?: string
  text?: string
}

export async function fetchLeagues(http: Http): Promise<string[]> {
  const res = await http.json<{ result: TradeLeague[] }>(`${TRADE_API}/leagues`)
  return res.result.filter((l) => l.realm === 'poe2').map((l) => l.id)
}

export async function fetchTradeStatic(http: Http): Promise<TradeStatic> {
  return http.json<TradeStatic>(`${TRADE_API}/static`)
}

const REPOE_BASE_ITEMS = 'https://repoe-fork.github.io/poe2/base_items.min.json'

/** Names and art for every PoE2 base item, from RePoE's export of the game data. */
export async function fetchItemNames(http: Http): Promise<ItemNames> {
  return namesFromRepoe(await http.json(REPOE_BASE_ITEMS))
}
