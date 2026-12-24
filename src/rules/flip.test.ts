import { describe, expect, it } from 'vitest'
import { flipPlan, FLIP_CAP, type Box } from './flip'

const at = (top: number, left = 0): Box => ({ left, top, width: 100, height: 40 })
const boxes = (entries: [string, Box][]) => new Map(entries)

describe('flipPlan', () => {
  it('has a card that changed column leave and arrive when asked to swap, never cross the board', () => {
    const plan = flipPlan(boxes([['a', at(0)], ['b', at(48)]]), boxes([['a', at(0, 300)], ['b', at(0)]]), FLIP_CAP, true)
    expect(plan).toMatchObject({ moves: [{ id: 'b', dx: 0, dy: 48 }], leave: ['a'], enter: ['a'] })
  })

  it('moves each staying element back by its delta, so it can slide to its new place', () => {
    const plan = flipPlan(boxes([['a', at(0)], ['b', at(48)]]), boxes([['a', at(48)], ['b', at(0, 300)]]))
    expect(plan.moves).toEqual([{ id: 'a', dx: 0, dy: -48 }, { id: 'b', dx: -300, dy: 48 }])
    expect(plan.enter).toEqual([])
    expect(plan.leave).toEqual([])
  })

  it('leaves out elements that did not move, and sub-pixel rounding', () => {
    const plan = flipPlan(boxes([['a', at(0)], ['b', at(48)]]), boxes([['a', at(0)], ['b', at(48.3)]]))
    expect(plan.moves).toEqual([])
  })

  it('says which elements left and which arrived', () => {
    const plan = flipPlan(boxes([['a', at(0)], ['gone', at(48)]]), boxes([['a', at(0)], ['new', at(48)]]))
    expect(plan.leave).toEqual(['gone'])
    expect(plan.enter).toEqual(['new'])
  })

  it('animates about sixty at most and snaps the rest, moves first', () => {
    const before = boxes(Array.from({ length: 70 }, (_, i): [string, Box] => [`m${i}`, at(i * 10)]))
    const after = boxes([
      ...Array.from({ length: 70 }, (_, i): [string, Box] => [`m${i}`, at(i * 10 + 5)]),
      ['n1', at(900)], ['n2', at(950)],
    ])
    const plan = flipPlan(before, after)
    expect(FLIP_CAP).toBe(60)
    expect(plan.moves).toHaveLength(60)
    expect(plan.enter).toEqual([])
    expect(plan.snapped).toBe(12)
  })

  it('fills the cap with leaving, then arriving, elements after the moves', () => {
    const plan = flipPlan(boxes([['a', at(0)], ['b', at(10)], ['c', at(20)]]), boxes([['a', at(5)], ['d', at(30)]]), 2)
    expect(plan.moves.map((m) => m.id)).toEqual(['a'])
    expect(plan.leave).toEqual(['b'])
    expect(plan.enter).toEqual([])
    expect(plan.snapped).toBe(2)
  })
})
