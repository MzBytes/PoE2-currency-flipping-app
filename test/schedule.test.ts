import { describe, expect, it } from 'vitest'
import { lastCompleteHour, nextGggCheck, nextNinjaCheck } from '../src/core/schedule'

const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 25, h, m, s)

describe('fetch schedule', () => {
  it('knows the newest hour GGG can have published', () => {
    expect(lastCompleteHour(at(12, 1)) * 1000).toBe(at(11, 0))
  })

  it('waits for the next hour when the newest hour is stored', () => {
    expect(nextGggCheck(at(12, 30), at(12, 0))).toBe(at(13, 2))
  })

  it('tries again later in the hour when the hour is not out yet', () => {
    expect(nextGggCheck(at(12, 1), at(11, 0))).toBe(at(12, 2))
    expect(nextGggCheck(at(12, 2, 5), at(11, 0))).toBe(at(12, 5))
    expect(nextGggCheck(at(12, 12), at(11, 0))).toBe(at(12, 20))
    expect(nextGggCheck(at(12, 25), at(11, 0))).toBe(at(12, 35))
  })

  it('checks poe.ninja once an hour', () => {
    expect(nextNinjaCheck(at(12, 3), at(11, 10))).toBe(at(12, 10))
    expect(nextNinjaCheck(at(12, 30), at(12, 10))).toBe(at(13, 10))
    expect(nextNinjaCheck(at(12, 30), at(11, 10))).toBe(at(12, 30))
  })
})
