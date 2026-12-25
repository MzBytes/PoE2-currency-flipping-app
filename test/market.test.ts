import { describe, expect, it } from 'vitest'
import { Market, middleRate, quoteFromGgg, snapshotsFromGgg, valuate, type GggResponse } from '../src/core'
import hour from './fixtures/ggg-hour.json'
import { C, D, E, HOUR } from './helpers'

const res = hour as unknown as GggResponse
const cow = 'Conquerors of Wraeclast'

describe('GGG markets', () => {
  it('reads ratios as B received per A', () => {
    const m = res.markets.find((x) => x.league === cow && x.market_id === `${C}|${D}`)!
    // lowest {chaos: 23, divine: 1}, highest {chaos: 25, divine: 1}
    const q = quoteFromGgg(m)!
    expect(q.a).toBe(C)
    expect(q.b).toBe(D)
    expect(q.low).toBeCloseTo(1 / 25)
    expect(q.high).toBeCloseTo(1 / 23)
    expect(q.volumeA).toBe(6574810)
  })

  it('uses the volume-weighted rate as the middle', () => {
    const m = res.markets.find((x) => x.league === cow && x.market_id === `${C}|${D}`)!
    const q = quoteFromGgg(m)!
    // 273,777 Divine for 6,574,810 Chaos is 24.02 Chaos per Divine.
    expect(1 / middleRate(q)).toBeCloseTo(6574810 / 273777, 4)
    expect(middleRate({ ...q, volumeB: q.volumeA * 10 })).toBeCloseTo(Math.sqrt(q.low * q.high))
  })

  it('skips markets without trades', () => {
    const m = { ...res.markets[0], lowest_ratio: {}, highest_ratio: {} }
    expect(quoteFromGgg(m)).toBeNull()
  })

  it('splits one hour into one snapshot per league', () => {
    const snaps = snapshotsFromGgg(res, HOUR, 0)
    expect(snaps.map((s) => s.league).sort()).toEqual([cow, `HC ${cow}`])
    const s = snaps.find((x) => x.league === cow)!
    expect(s.windowEnd - s.windowStart).toBe(3_600_000)
    expect(s.quotes.length).toBeGreaterThan(10)
  })

  it('values currencies against Divine', () => {
    const snap = snapshotsFromGgg(res, HOUR, 0).find((x) => x.league === cow)!
    const v = valuate(new Market([snap]), D)
    expect(v.get(D)).toBe(1)
    // ~24 chaos and ~310 exalted per divine that hour
    expect(1 / v.get(C)!).toBeGreaterThan(22)
    expect(1 / v.get(C)!).toBeLessThan(26)
    expect(1 / v.get(E)!).toBeGreaterThan(290)
    expect(1 / v.get(E)!).toBeLessThan(330)
  })

  it('adds both directions with inverted rates', () => {
    const snap = snapshotsFromGgg(res, HOUR, 0).find((x) => x.league === cow)!
    const m = new Market([snap])
    const there = m.edge(C, D)!
    const back = m.edge(D, C)!
    expect(back.low).toBeCloseTo(1 / there.high)
    expect(back.high).toBeCloseTo(1 / there.low)
    expect(there.mid * back.mid).toBeCloseTo(1)
  })
})
