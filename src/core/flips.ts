import { orderGold, type GoldCalibration } from './gold'
import type { Market } from './market'
import type { Edge, Flip, FlipKind, Holdings, ItemId, Step } from './types'

export interface FinderOptions {
  /**
   * How much of last hour's rate range a two-way flip aims to capture, from 0
   * (middle rate, no profit) to 1 (the hour's best rates on both legs).
   */
  capture: number
  /** Skip two-way pairs whose best/worst rate ratio is above this; wide ranges are usually one-off trades. */
  maxSpread: number
  /** Share of a market's hourly traded volume one order may take. */
  volumeShare: number
  /** Share of the currency on offer one order may take. */
  stockShare: number
  /** Minimum hourly volume, in Divine Orbs, on the selling side of every step. */
  minLiquidityDivine: number
  /**
   * Loop steps must trade within this factor of the rate implied by the rest
   * of the market. Bigger gaps are almost always a stale or mistyped order.
   */
  maxLoopDeviation: number
  /** Most trades in a loop. */
  maxLoopLength: number
  /**
   * Rate each loop step is priced at. 'instant' uses the worst rate traded
   * last hour, which an order placed now should match or beat straight away.
   * 'average' uses the hour's volume-weighted rate.
   */
  loopRate: 'instant' | 'average'
  /** Also list two-way flips, which need orders that wait for a fill. */
  includeTwoWay: boolean
  /** Two-way flips are only listed, and sized, so each order should fill within this many minutes. */
  twoWayMaxWaitMinutes: number
  /** Two-way flips only use markets trading at least this much per hour, in Divine. */
  twoWayMinVolumeDivine: number
  /** Loops only pass through this many of the busiest currencies (plus the ones you hold). */
  loopNodeLimit: number
}

export const DEFAULT_FINDER_OPTIONS: FinderOptions = {
  capture: 0.5,
  maxSpread: 1.3,
  volumeShare: 0.25,
  stockShare: 0.25,
  minLiquidityDivine: 20,
  maxLoopDeviation: 1.15,
  maxLoopLength: 4,
  loopRate: 'instant',
  includeTwoWay: true,
  twoWayMaxWaitMinutes: 15,
  twoWayMinVolumeDivine: 100,
  loopNodeLimit: 150,
}

export interface FinderInput {
  market: Market
  holdings: Holdings
  /** Value of each item in Divine Orbs, for gold and liquidity. */
  divineValue: Map<ItemId, number>
  /** Value of each item in the chosen base currency, for profit. */
  baseValue: Map<ItemId, number>
  gold: GoldCalibration
  /** Only these items may appear in a route, usually the ones with a known name. */
  allowed?: Set<ItemId>
  options?: Partial<FinderOptions>
}

interface Leg {
  edge: Edge
  rate: number
  /** Extra cap on what this order may give, on top of the usual liquidity caps. */
  maxGive?: number
}

/**
 * Share of a market's hourly volume that fills orders on one side. Every
 * trade moves both currencies, and roughly half of them come from people on
 * the other side of yours.
 */
export const FILL_SHARE = 0.5

/** Rough minutes for a waiting order giving `give` units to fill. */
export function waitMinutes(edge: Edge, give: number): number {
  if (!(edge.volumeFrom > 0)) return Infinity
  return (60 * give) / (FILL_SHARE * edge.volumeFrom)
}

/** Rate for a patient order inside last hour's range: `capture` of the way from the middle to the best rate. */
export function targetRate(edge: Edge, capture: number): number {
  return edge.mid * Math.pow(edge.high / edge.mid, capture)
}

/** Largest amount of the leg's input currency the market can likely absorb. */
export function legCapacity(edge: Edge, rate: number, opts: FinderOptions): number {
  let cap = opts.volumeShare * edge.volumeFrom
  if (edge.stockTo > 0) cap = Math.min(cap, (opts.stockShare * edge.stockTo) / rate)
  return cap
}

interface Run {
  start: number
  amounts: { give: number; get: number }[]
  end: number
}

/** Follows a route from `start` units in whole numbers. Null if any order would get nothing. */
function simulate(legs: Leg[], start: number): Run | null {
  // Give no more than the first order needs for what it gets.
  const firstGet = Math.floor(start * legs[0].rate + 1e-9)
  if (firstGet < 1) return null
  start = Math.min(start, Math.ceil(firstGet / legs[0].rate - 1e-9))
  const amounts: Run['amounts'] = []
  let give = start
  for (const leg of legs) {
    const get = Math.floor(give * leg.rate + 1e-9)
    if (get < 1) return null
    amounts.push({ give, get })
    give = get
  }
  return { start, amounts, end: give }
}

/** Start amounts worth trying: every amount when the cap is small, otherwise the top of the range plus a spread below it. */
function startCandidates(limit: number): number[] {
  if (limit <= 3000) return Array.from({ length: limit }, (_, i) => limit - i)
  const out = new Set<number>()
  for (let i = 0; i < 1000; i++) out.add(limit - i)
  for (let x = limit; x >= 1; x = Math.floor(x / 1.03)) out.add(x)
  return [...out]
}

/**
 * Sizes a route to what you hold and what the market can absorb. Every order
 * is in whole units, and routes through expensive items lose a lot to
 * rounding at some sizes, so several start amounts are tried and the one
 * with the most profit wins (the smaller one on a tie). Null if no size makes
 * a profit.
 */
export function sizeFlip(kind: FlipKind, legs: Leg[], input: FinderInput, opts: FinderOptions): Flip | null {
  const start = legs[0].edge.from
  const held = Math.floor(input.holdings[start] ?? 0)
  if (held < 1) return null

  let limit = held
  let factor = 1
  for (const leg of legs) {
    limit = Math.min(limit, legCapacity(leg.edge, leg.rate, opts) / factor)
    if (leg.maxGive !== undefined) limit = Math.min(limit, leg.maxGive / factor)
    factor *= leg.rate
  }
  limit = Math.floor(limit)
  if (limit < 1) return null
  const limitedBy: Flip['limitedBy'] = limit < held ? 'liquidity' : 'holdings'

  let best: Run | null = null
  for (const s of startCandidates(limit)) {
    const run = simulate(legs, s)
    if (!run) continue
    const profit = run.end - run.start
    if (!best || profit > best.end - best.start || (profit === best.end - best.start && run.start < best.start)) best = run
  }
  if (!best || best.end <= best.start) return null
  const baseValue = input.baseValue.get(start)
  if (!baseValue) return null

  const steps: Step[] = legs.map((leg, i) => ({
    from: leg.edge.from,
    to: leg.edge.to,
    give: best.amounts[i].give,
    get: best.amounts[i].get,
    rate: leg.rate,
    gold: orderGold(input.gold, leg.edge.from, best.amounts[i].give * (input.divineValue.get(leg.edge.from) ?? 0)),
    source: leg.edge.source,
    ...(kind === 'two-way' ? { waitMinutes: waitMinutes(leg.edge, best.amounts[i].give) } : {}),
  }))
  const profit = best.end - best.start
  const route = [start, ...legs.map((l) => l.edge.to)]
  return {
    key: `${kind}:${route.join('>')}`,
    kind,
    start,
    route,
    steps,
    startAmount: best.start,
    endAmount: best.end,
    profit,
    profitPct: profit / best.start,
    profitBase: profit * baseValue,
    gold: steps.reduce((sum, x) => sum + x.gold, 0),
    limitedBy,
    dataTime: Math.min(...legs.map((l) => l.edge.windowEnd)),
    ...(kind === 'two-way' ? { waitMinutes: steps.reduce((sum, x) => sum + (x.waitMinutes ?? 0), 0) } : {}),
  }
}

function resolveOptions(input: FinderInput): FinderOptions {
  return { ...DEFAULT_FINDER_OPTIONS, ...input.options }
}

function liquid(edge: Edge, input: FinderInput, opts: FinderOptions): boolean {
  const v = input.divineValue.get(edge.from)
  if (!v) return false
  return edge.volumeFrom * v >= opts.minLiquidityDivine
}

/**
 * A → B → A flips. Sell A at the better end of last hour's A/B range and buy
 * it back at the other end. These orders wait for someone to fill them, so
 * only busy markets qualify, and each order is sized so it should fill within
 * `twoWayMaxWaitMinutes`.
 */
export function findTwoWay(input: FinderInput): Flip[] {
  const opts = resolveOptions(input)
  const flips: Flip[] = []
  for (const [start, amount] of Object.entries(input.holdings)) {
    if (!(amount >= 1)) continue
    for (const there of input.market.out.get(start) ?? []) {
      if (input.allowed && !input.allowed.has(there.to)) continue
      const back = input.market.edge(there.to, start)
      if (!back || back.source !== there.source) continue
      const spread = there.high / there.low
      if (!(spread > 1) || spread > opts.maxSpread) continue
      const busy = { ...opts, minLiquidityDivine: Math.max(opts.minLiquidityDivine, opts.twoWayMinVolumeDivine) }
      if (!liquid(there, input, busy) || !liquid(back, input, busy)) continue
      const quick = (e: Edge) => (FILL_SHARE * e.volumeFrom * opts.twoWayMaxWaitMinutes) / 60
      const legs = [
        { edge: there, rate: targetRate(there, opts.capture), maxGive: quick(there) },
        { edge: back, rate: targetRate(back, opts.capture), maxGive: quick(back) },
      ]
      const flip = sizeFlip('two-way', legs, input, opts)
      if (flip) flips.push(flip)
    }
  }
  return flips
}

/** Rotates a cycle so its smallest id comes first, keeping direction. */
export function cycleKey(nodes: ItemId[]): string {
  let best = 0
  for (let i = 1; i < nodes.length; i++) if (nodes[i] < nodes[best]) best = i
  return [...nodes.slice(best), ...nodes.slice(0, best)].join('>')
}

/** The rate a loop step is priced at, `to` per `from`. */
export function loopStepRate(edge: Edge, opts: Pick<FinderOptions, 'loopRate'>): number {
  return opts.loopRate === 'average' ? edge.mid : edge.low
}

/**
 * Loops of 3 or more trades whose rates multiply to more than 1, so you end
 * with more of the currency you started with. These come from markets
 * disagreeing with each other. By default every step is priced at the worst
 * rate traded last hour. Steps with a wide range, too little volume, or a rate
 * far from the rest of the market are left out, since those are almost always
 * one odd trade.
 */
export function findLoops(input: FinderInput): Flip[] {
  const opts = resolveOptions(input)
  const { market } = input
  const maxLen = Math.max(3, Math.floor(opts.maxLoopLength))

  // Keep the search small: the busiest currencies plus the ones you hold.
  const busy = new Map<ItemId, number>()
  for (const item of market.items()) {
    if (input.allowed && !input.allowed.has(item)) continue
    const v = input.divineValue.get(item)
    if (!v) continue
    const traded = (market.out.get(item) ?? []).reduce((s, e) => s + e.volumeFrom * v, 0)
    busy.set(item, traded)
  }
  const nodes = new Set(
    [...busy.entries()]
      .sort((x, y) => y[1] - x[1])
      .slice(0, opts.loopNodeLimit)
      .map(([id]) => id),
  )
  const starts = Object.entries(input.holdings)
    .filter(([id, n]) => n >= 1 && busy.has(id))
    .map(([id]) => id)
  for (const s of starts) nodes.add(s)

  const trusted = (e: Edge) => {
    if (e.high / e.low > opts.maxSpread) return false
    const implied = input.divineValue.get(e.from)! / input.divineValue.get(e.to)!
    const gap = loopStepRate(e, opts) / implied
    return gap <= opts.maxLoopDeviation && gap >= 1 / opts.maxLoopDeviation
  }
  const adj = new Map<ItemId, Edge[]>()
  for (const n of nodes) {
    adj.set(
      n,
      (market.out.get(n) ?? []).filter((e) => nodes.has(e.to) && liquid(e, input, opts) && trusted(e)),
    )
  }

  const best = new Map<string, Flip>()
  const path: Edge[] = []
  const onPath = new Set<ItemId>()

  const visit = (start: ItemId, at: ItemId, product: number) => {
    for (const e of adj.get(at) ?? []) {
      if (e.to === start) {
        if (path.length + 1 >= 3 && product * loopStepRate(e, opts) > 1) {
          const legs = [...path, e].map((edge) => ({ edge, rate: loopStepRate(edge, opts) }))
          const flip = sizeFlip('loop', legs, input, opts)
          if (flip) {
            const key = cycleKey(flip.route.slice(0, -1))
            const prev = best.get(key)
            if (!prev || flip.profitBase > prev.profitBase) best.set(key, flip)
          }
        }
        continue
      }
      // Taking e and then closing the loop adds two trades.
      if (onPath.has(e.to) || path.length + 2 > maxLen) continue
      path.push(e)
      onPath.add(e.to)
      visit(start, e.to, product * loopStepRate(e, opts))
      onPath.delete(e.to)
      path.pop()
    }
  }

  for (const s of starts) {
    onPath.add(s)
    visit(s, s, 1)
    onPath.delete(s)
  }
  return [...best.values()]
}

export function findFlips(input: FinderInput): Flip[] {
  const opts = resolveOptions(input)
  return opts.includeTwoWay ? [...findTwoWay(input), ...findLoops(input)] : findLoops(input)
}
