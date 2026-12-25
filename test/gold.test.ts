import { describe, expect, it } from 'vitest'
import { feePerUnit, findLoops, findTwoWay, orderGold, rankFlips, totalGold, DEFAULT_RANK_OPTIONS } from '../src/core'
import { A, C, D, E, input, market } from './helpers'

describe('gold fees', () => {
  it('charges the fee of the currency received, per unit', () => {
    const fees = { [D]: 800 }
    expect(orderGold(fees, D, 1)).toBe(800)
    expect(orderGold(fees, D, 3)).toBe(2400)
  })

  it('is unknown until that currency has a fee', () => {
    expect(orderGold({ [D]: 800 }, E, 10)).toBeNull()
    expect(orderGold({ [E]: 0 }, E, 10)).toBe(0)
  })

  it('totals a flip only when every order is known', () => {
    expect(totalGold([800, 1200])).toBe(2000)
    expect(totalGold([800, null])).toBeNull()
  })

  it('turns the total the game shows into a per-unit fee', () => {
    expect(feePerUnit(2400, 3)).toBe(800)
  })
})

describe('gold on flips', () => {
  const anchors = [market(D, E, 100, 100), market(D, C, 210, 210)]

  it('prices each step by what it receives', () => {
    const [f] = findTwoWay(input([...anchors, market(E, C, 2, 2.205)], { [E]: 300 }, { fees: { [C]: 2, [E]: 5 } }))
    // Step 1 gets Chaos, step 2 gets Exalted back.
    expect(f.steps[0].gold).toBe(2 * f.steps[0].get)
    expect(f.steps[1].gold).toBe(5 * f.steps[1].get)
    expect(f.gold).toBe(f.steps[0].gold! + f.steps[1].gold!)
  })

  it('shows gold as unknown when a step has no fee', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200)]
    const [f] = findLoops(input(m, { [D]: 100 }, { fees: { [E]: 1, [D]: 800 } }))
    // D -> E -> C -> D: the Chaos step has no fee.
    expect(f.steps.map((s) => s.gold === null)).toEqual([false, true, false])
    expect(f.gold).toBeNull()
  })

  it('never hides or reorders flips because of gold', () => {
    const m = [market(D, E, 100, 100), market(E, C, 2.1, 2.1), market(D, C, 200, 200), market(C, A, 1, 1), market(A, D, 1 / 195, 1 / 195)]
    const expensive = { [D]: 1e9, [E]: 1e9, [C]: 1e9, [A]: 1e9 }
    const withFees = rankFlips(findLoops(input(m, { [D]: 100 }, { fees: expensive })), DEFAULT_RANK_OPTIONS)
    const without = rankFlips(findLoops(input(m, { [D]: 100 })), DEFAULT_RANK_OPTIONS)
    expect(withFees.map((f) => f.key)).toEqual(without.map((f) => f.key))
    expect(withFees.length).toBeGreaterThan(0)
  })
})
