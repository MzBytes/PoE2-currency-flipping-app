import { describe, expect, it } from 'vitest'
import {
  artPath,
  buildCatalog,
  formatAge,
  formatRatio,
  formatWait,
  parseRatio,
  parseRateLimits,
  quotesFromNinja,
  waitAfterResponse,
  nameKey,
  namesFromRepoe,
  readableId,
  type GggResponse,
  type ItemNames,
  type NinjaDetails,
  type TradeStatic,
} from '../src/core'
import bundledNames from '../src/core/data/item-names.json'
import hour from './fixtures/ggg-hour.json'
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

  it('never drops an item, falling back to a name made from the id', () => {
    expect(cat.get('Metadata/Items/Currency/Unknown')).toMatchObject({ name: 'Unknown', icon: '', category: 'Currency' })
    expect(readableId('Metadata/Items/Gems/SupportGemUncut5')).toBe('Support Gem Uncut 5')
  })
})

describe('catalog with item names', () => {
  const names = bundledNames as ItemNames
  const st = tradeStatic as TradeStatic

  it('takes the name from the item list and the icon from the trade site', () => {
    // The art for this one is named after a different item, so only the name links them.
    const id = 'Metadata/Items/Currency/CurrencyUpgradeRandomly'
    const cat = buildCatalog(st, [id], names)
    expect(cat.get(id)).toMatchObject({ name: 'Orb of Chance', tradeId: 'chance' })
    expect(cat.get(id)?.icon).toMatch(/^https:\/\/web\.poecdn\.com\//)
  })

  it('uses the exported art for items the trade site does not list', () => {
    const id = 'Metadata/Items/Gems/SupportGemAilithLineage'
    const cat = buildCatalog(st, [id], names)
    expect(cat.get(id)).toMatchObject({ name: "Ailith's Chimes", tradeId: '', category: 'Gems' })
    expect(cat.get(id)?.icon).toBe('https://repoe-fork.github.io/poe2/Art/2DItems/Gems/New/NewSupport/Lineage/Monastic.png')
  })

  it('still marks Greater and Perfect tiers', () => {
    const cat = buildCatalog(st, [`${C}2`, `${C}3`], names)
    expect(cat.get(`${C}2`)).toMatchObject({ name: 'Greater Chaos Orb', tier: 2 })
    expect(cat.get(`${C}3`)).toMatchObject({ name: 'Perfect Chaos Orb', tier: 3 })
  })

  it('names every item traded in the sample hour', () => {
    const ids = new Set<string>()
    for (const m of (hour as unknown as GggResponse).markets) for (const p of m.market_pair!) ids.add(p)
    const cat = buildCatalog(st, ids, names)
    expect(cat.size).toBe(ids.size)
    const unnamed = [...ids].filter((id) => !names[id] || cat.get(id)!.name === readableId(id))
    expect(unnamed).toEqual([])
  })

  it('matches names regardless of accents and punctuation', () => {
    expect(nameKey('Mórrigan’s Insight')).toBe(nameKey("Morrigan's Insight"))
  })

  it('reduces the RePoE export to names and art', () => {
    const out = namesFromRepoe({
      'Metadata/Items/Currency/CurrencyModValues': { name: 'Divine Orb', visual_identity: { dds_file: 'Art/2DItems/Currency/CurrencyModValues.dds' } },
      'Metadata/Items/Nameless': {},
    })
    expect(out).toEqual({ 'Metadata/Items/Currency/CurrencyModValues': { name: 'Divine Orb', art: 'Art/2DItems/Currency/CurrencyModValues' } })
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

  it('reads ratios typed the way the exchange shows them', () => {
    expect(parseRatio('10 : 1')).toBeCloseTo(0.1)
    expect(parseRatio('1:2.1')).toBeCloseTo(2.1)
    expect(parseRatio('1,000 : 3')).toBeCloseTo(0.003)
    expect(parseRatio('2.1')).toBeNull()
    expect(parseRatio('0 : 1')).toBeNull()
    expect(parseRatio(formatRatio(1 / 310))).toBeCloseTo(1 / 310)
  })

  it('writes fill times', () => {
    expect(formatWait(0.4)).toBe('under a minute')
    expect(formatWait(12.4)).toBe('12 min')
    expect(formatWait(70)).toBe('1 h 10 min')
  })

  it('writes data age', () => {
    expect(formatAge(35 * 60_000)).toBe('35 min ago')
    expect(formatAge(125 * 60_000)).toBe('2 h 5 min ago')
  })
})
