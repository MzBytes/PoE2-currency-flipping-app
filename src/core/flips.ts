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
  /** Loops only pass through this many of the busiest currencies (plus the ones you hold). */
  loopNodeLimit: number
}

export const DEFAULT_FINDER_OPTIONS: FinderOptions = {
  capture: 0.5,
  maxSpread: 1.3,
  volumeShare: 0.1,
  stockShare: 0.25,
  minLiquidityDivine: 5,
  maxLoopDeviation: 1.15,
  maxLoopLength: 4,
  loopNodeLimit: 60,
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

/**
 * Sizes a route to what you hold and what the market can absorb, then works
 * out whole-unit amounts for every order. Returns null if nothing is left
 * after rounding.
 */
export function sizeFlip(kind: FlipKind, legs: Leg[], input: FinderInput, opts: FinderOptions): Flip | null {
  const start = legs[0].edge.from
  const held = Math.floor(input.holdings[start] ?? 0)
  if (held < 1) return null

  let limit = held
  let limitedBy: Flip['limitedBy'] = 'holdings'
  let factor = 1
  for (const leg of legs) {
    const cap = legCapacity(leg.edge, leg.rate, opts) / factor
    if (cap < limit) {
      limit = cap
      limitedBy = 'liquidity'
    }
    factor *= leg.rate
  }
  let startAmount = Math.floor(limit)
  if (startAmount < 1) return null
  // Whole units only: give no more than the first order needs for what it gets.
  const firstGet = Math.floor(startAmount * legs[0].rate + 1e-9)
  if (firstGet < 1) return null
  startAmount = Math.min(startAmount, Math.ceil(firstGet / legs[0].rate - 1e-9))

  const steps: Step[] = []
  let give = startAmount
  for (const leg of legs) {
    const get = Math.floor(give * leg.rate + 1e-9)
    if (get < 1) return null
    const valueDivine = give * (input.divineValue.get(leg.edge.from) ?? 0)
    steps.push({
      from: leg.edge.from,
      to: leg.edge.to,
      give,
      get,
      rate: leg.rate,
      gold: orderGold(input.gold, leg.edge.from, valueDivine),
      source: leg.edge.source,
    })
    give = get
  }
  const endAmount = give
  const profit = endAmount - startAmount
  if (profit <= 0) return null
  const baseValue = input.baseValue.get(start)
  if (!baseValue) return null

  const route = [start, ...legs.map((l) => l.edge.to)]
  return {
    key: `${kind}:${route.join('>')}`,
    kind,
    start,
    route,
    steps,
    startAmount,
    endAmount,
    profit,
    profitPct: profit / startAmount,
    profitBase: profit * baseValue,
    gold: steps.reduce((s, x) => s + x.gold, 0),
    limitedBy,
    dataTime: Math.min(...legs.map((l) => l.edge.windowEnd)),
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
 * it back at the other end. Only pairs with a real rate range qualify.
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
      if (!liquid(there, input, opts) || !liquid(back, input, opts)) continue
      const legs = [
        { edge: there, rate: targetRate(there, opts.capture) },
        { edge: back, rate: targetRate(back, opts.capture) },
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

/**
 * Loops of 3 or more trades, priced at each market's average rate, whose rates
 * multiply to more than 1. These come from markets disagreeing with each
 * other, not from waiting for a good price. Steps with a wide range or a rate
 * far from the rest of the market are left out.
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
    const gap = e.mid / implied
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
        if (path.length + 1 >= 3 && product * e.mid > 1) {
          const legs = [...path, e].map((edge) => ({ edge, rate: edge.mid }))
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
      visit(start, e.to, product * e.mid)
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
  return [...findTwoWay(input), ...findLoops(input)]
}
