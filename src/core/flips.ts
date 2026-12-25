import { orderGold, totalGold, type GoldFees } from './gold'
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
   * Rate each loop step is priced at. 'average' (the default) uses the hour's
   * volume-weighted rate: everything traded divided by everything given.
   * 'instant' uses the worst rate traded, which an order placed now should
   * match or beat straight away.
   */
  loopRate: 'instant' | 'average'
  /** Also list two-way flips, which need orders that wait for a fill. */
  includeTwoWay: boolean
  /** Two-way flips are only listed, and sized, so each order should fill within this many minutes. */
  twoWayMaxWaitMinutes: number
  /** Two-way flips only use markets trading at least this much per hour, in Divine. */
  twoWayMinVolumeDivine: number
  /** Smallest profit worth listing, as a fraction (0.03 = 3%). Routes that can't reach it are pruned early. */
  minGain: number
  /** Hours a loop's markets must have traded in; each step is priced at its worst rate across them. */
  loopHours: number
  /** Widest best/worst rate ratio a loop step may have across those hours. */
  loopMaxSpread: number
}

export const DEFAULT_FINDER_OPTIONS: FinderOptions = {
  capture: 0.5,
  maxSpread: 1.3,
  volumeShare: 0.25,
  stockShare: 0.25,
  minLiquidityDivine: 20,
  maxLoopDeviation: 1.15,
  maxLoopLength: 4,
  loopRate: 'average',
  includeTwoWay: true,
  twoWayMaxWaitMinutes: 15,
  twoWayMinVolumeDivine: 100,
  minGain: 0,
  loopHours: 1,
  loopMaxSpread: 1.6,
}

export interface FinderInput {
  market: Market
  holdings: Holdings
  /** Value of each item in Divine Orbs, for liquidity checks. */
  divineValue: Map<ItemId, number>
  /** Value of each item in the chosen base currency, for profit. */
  baseValue: Map<ItemId, number>
  /** Gold fee per unit of each currency received. Missing currencies show as unknown. */
  fees: GoldFees
  /** Market used for loops when it should differ from `market`, such as several hours combined. */
  loopMarket?: Market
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

export interface Run {
  start: number
  amounts: { give: number; get: number }[]
  end: number
}

/**
 * Follows a route at the given rates (`to` per `from`, one per step) from
 * `start` units, in whole numbers. Null if any order would get nothing.
 */
export function simulateRoute(rates: number[], start: number): Run | null {
  return simulate(rates.map((rate) => ({ edge: undefined as unknown as Edge, rate })), start)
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
  if (limit <= 1500) return Array.from({ length: limit }, (_, i) => limit - i)
  const out = new Set<number>()
  for (let i = 0; i < 500; i++) out.add(limit - i)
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
    gold: orderGold(input.fees, leg.edge.to, best.amounts[i].get),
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
    gold: totalGold(steps.map((x) => x.gold)),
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

/** The rate a loop step is priced at, `to` per `from`. */
export function loopStepRate(edge: Edge, opts: Pick<FinderOptions, 'loopRate'>): number {
  return opts.loopRate === 'average' ? edge.mid : edge.low
}

/**
 * A market graph packed into flat arrays for the cycle search. Items are
 * numbered 0..n-1; the edges leaving item v are `edgeStart[v]` up to
 * `edgeStart[v + 1]`, each with a target and the log of its rate.
 */
export interface CycleGraph {
  n: number
  edgeStart: Int32Array
  edgeTo: Int32Array
  edgeLog: Float64Array
}

export function buildCycleGraph(n: number, edges: { from: number; to: number; rate: number }[]): CycleGraph {
  const count = new Int32Array(n + 1)
  for (const e of edges) count[e.from + 1]++
  for (let v = 0; v < n; v++) count[v + 1] += count[v]
  const edgeStart = count.slice()
  const fill = count.slice()
  const edgeTo = new Int32Array(edges.length)
  const edgeLog = new Float64Array(edges.length)
  for (const e of edges) {
    const i = fill[e.from]++
    edgeTo[i] = e.to
    edgeLog[i] = Math.log(e.rate)
  }
  return { n, edgeStart, edgeTo, edgeLog }
}

export interface SearchStats {
  /** Partial routes the search stepped into. */
  visited: number
  /** Partial routes skipped because no ending could reach the threshold. */
  pruned: number
}

/**
 * Finds every simple cycle through `source` with `minLen` to `maxLen` edges
 * whose log rates add up to more than `threshold`, and calls `onCycle` with
 * its edge indexes.
 *
 * Exhaustive but pruned. A backward pass first works out, for every item and
 * every number of trades left, the best log return to `source` any walk could
 * get. Simple routes are a subset of walks, so that's an upper bound. A
 * partial route whose sum plus that bound can't beat the threshold has no
 * extension worth finding and is skipped. Because most market directions lose
 * a little at real rates, almost every branch dies within a step or two.
 */
export function searchCycles(
  g: CycleGraph,
  source: number,
  maxLen: number,
  threshold: number,
  onCycle: (edges: Int32Array, length: number, logSum: number) => void,
  minLen = 3,
  stats?: SearchStats,
): void {
  const { n, edgeStart, edgeTo, edgeLog } = g
  // best[r][v]: best log return from v to source in at most r trades.
  const best: Float64Array[] = [new Float64Array(n).fill(-Infinity)]
  best[0][source] = 0
  for (let r = 1; r < maxLen; r++) {
    const prev = best[r - 1]
    const cur = prev.slice()
    for (let v = 0; v < n; v++) {
      for (let i = edgeStart[v]; i < edgeStart[v + 1]; i++) {
        const t = prev[edgeTo[i]] + edgeLog[i]
        if (t > cur[v]) cur[v] = t
      }
    }
    best.push(cur)
  }

  const eps = 1e-12
  const onPath = new Uint8Array(n)
  const path = new Int32Array(maxLen)
  onPath[source] = 1

  const walk = (v: number, depth: number, sum: number) => {
    for (let i = edgeStart[v]; i < edgeStart[v + 1]; i++) {
      const u = edgeTo[i]
      const next = sum + edgeLog[i]
      if (u === source) {
        if (depth + 1 >= minLen && next > threshold + eps) {
          path[depth] = i
          onCycle(path, depth + 1, next)
        }
        continue
      }
      const left = maxLen - depth - 1
      if (onPath[u] || left < 1) continue
      if (next + best[left][u] <= threshold + eps) {
        if (stats) stats.pruned++
        continue
      }
      if (stats) stats.visited++
      onPath[u] = 1
      path[depth] = i
      walk(u, depth + 1, next)
      onPath[u] = 0
    }
  }
  walk(source, 0, 0)
}

/** Most loops sized per search; the rest are the ones with the smallest gain before rounding. */
const MAX_LOOP_CANDIDATES = 3000

/**
 * Loops of 3 or more trades that start and end with a currency you hold and
 * end with more of it. Every traded item is searched, with the route length
 * capped at `maxLoopLength`. Each currency you hold gets its own version of a
 * loop, sized to that stack. By default every step is priced at the hour's
 * average rate. Steps with too little volume, a wide rate range, or
 * a rate far from the rest of the market are left out, since those are almost
 * always one odd trade.
 */
export function findLoops(input: FinderInput, stats?: SearchStats): Flip[] {
  const opts = resolveOptions(input)
  const market = input.loopMarket ?? input.market
  const maxLen = Math.max(3, Math.floor(opts.maxLoopLength))

  const ids: ItemId[] = []
  const index = new Map<ItemId, number>()
  for (const item of market.items()) {
    if (input.allowed && !input.allowed.has(item)) continue
    if (!input.divineValue.get(item)) continue
    index.set(item, ids.length)
    ids.push(item)
  }

  const trusted = (e: Edge) => {
    if (e.high / e.low > opts.loopMaxSpread) return false
    const implied = input.divineValue.get(e.from)! / input.divineValue.get(e.to)!
    const gap = loopStepRate(e, opts) / implied
    return gap <= opts.maxLoopDeviation && gap >= 1 / opts.maxLoopDeviation
  }
  const edges: Edge[] = []
  const packed: { from: number; to: number; rate: number }[] = []
  for (const from of ids) {
    for (const e of market.out.get(from) ?? []) {
      const to = index.get(e.to)
      if (to === undefined || !liquid(e, input, opts) || !trusted(e)) continue
      edges.push(e)
      packed.push({ from: index.get(from)!, to, rate: loopStepRate(e, opts) })
    }
  }
  // buildCycleGraph groups edges by item; remember which Edge each slot holds.
  const graph = buildCycleGraph(ids.length, packed)
  const slotEdge: Edge[] = new Array(packed.length)
  const fill = graph.edgeStart.slice()
  packed.forEach((p, k) => (slotEdge[fill[p.from]++] = edges[k]))

  const threshold = Math.log1p(Math.max(0, opts.minGain))
  const flips: Flip[] = []
  for (const [start, amount] of Object.entries(input.holdings)) {
    const source = index.get(start)
    if (source === undefined || !(amount >= 1)) continue
    const found: { edges: number[]; logSum: number }[] = []
    searchCycles(graph, source, maxLen, threshold, (path, length, logSum) => found.push({ edges: Array.from(path.subarray(0, length)), logSum }), 3, stats)
    if (found.length > MAX_LOOP_CANDIDATES) found.sort((x, y) => y.logSum - x.logSum).length = MAX_LOOP_CANDIDATES
    for (const c of found) {
      const legs = c.edges.map((i) => ({ edge: slotEdge[i], rate: Math.exp(graph.edgeLog[i]) }))
      const flip = sizeFlip('loop', legs, input, opts)
      if (flip && flip.profitPct >= opts.minGain) flips.push(flip)
    }
  }
  return flips
}

export function findFlips(input: FinderInput): Flip[] {
  const opts = resolveOptions(input)
  return opts.includeTwoWay ? [...findTwoWay(input), ...findLoops(input)] : findLoops(input)
}
