import { describe, expect, it } from 'vitest'
import {
  artPath,
  buildCatalog,
  formatAge,
  formatRatio,
  parseRateLimits,
  quotesFromNinja,
  waitAfterResponse,
  type NinjaDetails,
  type TradeStatic,
} from '../src/core'
import tradeStatic from './fixtures/trade-static.json'
import chaosDetails from './fixtures/ninja-details-chaos.json'
import { C, D, E } from './helpers'

describe('catalog', () => {
  const ids = [D, C, E, `${C}2`, `${C}3`, 'Metadata/Items/Currency/CurrencyCorrupt', 'Metadata/Items/Currency/Unknown']
  const cat = buildCatalog(tradeStatic as TradeStatic, ids)

  it('reads the art path from a generated image url', () => {
    const img = (tradeStatic as TradeStatic).result[0].entries.find((e) => e.id === 'divine')!.image!
    expect(artPath(img)).toBe('2DItems/Currency/CurrencyModValues')
  })

  it('matches ids to names and icons', () => {
    expect(cat.get(D)?.name).toBe('Divine Orb')
    expect(cat.get(D)?.icon).toMatch(/^https:\/\/web\.poecdn\.com\/gen\/image\//)
    expect(cat.get(C)).toMatchObject({ name: 'Chaos Orb', tier: 1 })
  })

  it('uses the id suffix for Greater and Perfect tiers', () => {
    expect(cat.get(`${C}2`)).toMatchObject({ name: 'Greater Chaos Orb', tier: 2 })
    expect(cat.get(`${C}3`)).toMatchObject({ name: 'Perfect Chaos Orb', tier: 3 })
  })

  it('uses the hand-checked table where art names differ', () => {
    expect(cat.get('Metadata/Items/Currency/CurrencyCorrupt')?.name).toBe('Vaal Orb')
  })

  it('leaves unknown items out', () => {
    expect(cat.has('Metadata/Items/Currency/Unknown')).toBe(false)
  })
})

describe('poe.ninja', () => {
  it('turns pair rates into single-rate quotes', () => {
    const ids: Record<string, string> = { chaos: C, divine: D, exalted: E }
    const quotes = quotesFromNinja([chaosDetails as NinjaDetails], (id) => ids[id])
    const toDiv = quotes.find((q) => q.b === D)!
    expect(toDiv.a).toBe(C)
    expect(toDiv.low).toBe(toDiv.high)
    expect(toDiv.low).toBeCloseTo(0.04121)
    // a day's 244,669 Divine of volume, per hour, in Chaos
    expect(toDiv.volumeA).toBeCloseTo(244669 / 24 / 0.04121, 0)
    expect(quotes.find((q) => q.b === E)?.low).toBeCloseTo(13.53)
  })
})

describe('rate limits', () => {
  const headers = (h: Record<string, string>) => (name: string) => h[name.toLowerCase()] ?? null

  it('parses rules and states', () => {
    const w = parseRateLimits(
      headers({
        'x-rate-limit-rules': 'ip',
        'x-rate-limit-ip': '10:5:10,30:60:300',
        'x-rate-limit-ip-state': '1:5:0,29:60:0',
      }),
    )
    expect(w).toEqual([
      { rule: 'ip', max: 10, period: 5, hits: 1, restricted: 0 },
      { rule: 'ip', max: 30, period: 60, hits: 29, restricted: 0 },
    ])
  })

  it('waits a full period when a window is nearly full', () => {
    const get = headers({ 'x-rate-limit-rules': 'ip', 'x-rate-limit-ip': '30:60:300', 'x-rate-limit-ip-state': '29:60:0' })
    expect(waitAfterResponse(200, get)).toBe(60_000)
  })

  it('honours Retry-After and active penalties on 429', () => {
    expect(waitAfterResponse(429, headers({ 'retry-after': '10' }))).toBe(10_000)
    const get = headers({ 'x-rate-limit-rules': 'ip', 'x-rate-limit-ip': '10:5:10', 'x-rate-limit-ip-state': '11:5:120' })
    expect(waitAfterResponse(429, get)).toBe(120_000)
    expect(waitAfterResponse(429, headers({}))).toBe(60_000)
  })

  it('does not wait when there is room', () => {
    expect(waitAfterResponse(200, headers({}))).toBe(0)
  })
})

describe('formatting', () => {
  it('writes ratios the way the exchange shows them', () => {
    expect(formatRatio(2.1)).toBe('1 : 2.1')
    expect(formatRatio(0.5)).toBe('2 : 1')
    expect(formatRatio(1 / 310)).toBe('310 : 1')
  })

  it('writes data age', () => {
    expect(formatAge(35 * 60_000)).toBe('35 min ago')
    expect(formatAge(125 * 60_000)).toBe('2 h 5 min ago')
  })
})
