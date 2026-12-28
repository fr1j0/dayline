import { describe, expect, it } from 'vitest'
import type { Board, Card } from '../domain/types'
import { splitDone } from './doneDays'

const today = new Date(2026, 11, 16, 10)
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString()
const card = (key: string, doneAt?: string) => ({ key, doneAt }) as Card
const cells = (bugs: Card[], work: Card[] = [], reviews: Card[] = []): Board['cells'] => {
  const lane = (done: Card[]) => ({ next: [], progress: [], done })
  return { bugs: lane(bugs), work: lane(work), reviews: lane(reviews) }
}

describe('splitDone', () => {
  it("keeps today's in their groups and the rest by day, latest first, whatever their group", () => {
    const { now, earlier } = splitDone(cells([card('a', at(16)), card('b', at(14))], [card('c', at(15, 8)), card('d', at(16))], [card('e', at(15, 11))]), today)
    expect(now.bugs.map((c) => c.key)).toEqual(['a'])
    expect(now.work.map((c) => c.key)).toEqual(['d'])
    expect(now.reviews).toEqual([])
    expect(earlier.map((d) => [d.day, d.cards.map((c) => c.key)])).toEqual([['2026-12-15', ['e', 'c']], ['2026-12-14', ['b']]])
  })
  it('counts one without a date as of today, so nothing goes missing', () => {
    const { now, earlier } = splitDone(cells([card('a')]), today)
    expect(now.bugs).toHaveLength(1)
    expect(earlier).toEqual([])
  })
})
