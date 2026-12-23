import { describe, expect, it } from 'vitest'
import type { Person, TeamHistory, TeamOpenPull, TeamPull, TeamReview } from '../domain/types'
import { teamMetrics } from './team'

// Invented people. Wednesday 16 December 2026, 10:00 in Bangkok.
const NOW = new Date('2026-12-16T10:00:00+07:00')
const HOUR = 3_600_000
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString()
const p = (login: string): Person => ({ login, avatarUrl: `https://avatars.githubusercontent.com/${login}` })
const review = (by: string, hours = 30, state: TeamReview['state'] = 'approved'): TeamReview => ({ by: p(by), at: ago(hours), state })
let n = 0
const pull = (author: string, by: string[], over: Partial<TeamPull> = {}): TeamPull => {
  n += 1
  return { url: `https://github.com/acme/app/pull/${n}`, number: n, title: `Change ${n}`, author: p(author), mergedAt: ago(24), reviews: by.map((b) => review(b)), discussed: by.length > 0, mergedBy: 'bot', lines: 10, ...over }
}
const open = (author: string, over: Partial<TeamOpenPull> = {}): TeamOpenPull => ({
  ...pull(author, []), mergedAt: null, isDraft: false, approved: false, pushedAt: ago(40), asked: [], ...over,
})
const history = (pulls: TeamPull[], opened: TeamOpenPull[] = []): TeamHistory => ({
  repo: 'acme/app', since: ago(28 * 24), fetchedAt: ago(0), pulls, open: opened, truncated: false, activity: [],
})
const measure = (pulls: TeamPull[], opened: TeamOpenPull[] = []) => teamMetrics(history(pulls, opened), 'jo-park', NOW)
const short = (pairs: { left: Person; right: Person; gave: number; got: number }[]) => pairs.map((x) => [x.left.login, x.gave, x.got, x.right.login])

describe('teamMetrics', () => {
  it('counts what you reviewed for each teammate and what they reviewed for you, busiest first', () => {
    const m = measure([pull('ana', ['jo-park']), pull('jo-park', ['ben']), pull('jo-park', ['ben']), pull('ben', ['jo-park'])])
    expect(short(m.yours)).toEqual([['jo-park', 1, 2, 'ben'], ['jo-park', 1, 0, 'ana']])
    expect(m).toMatchObject({ reviews: 4, people: 3 })
  })

  it('knows you whatever the capitals of your login', () => {
    expect(short(measure([pull('Jo-Park', ['ana'])]).yours)).toEqual([['Jo-Park', 0, 1, 'ana']])
  })

  it('counts a pull request once per reviewer, however often they reviewed it', () => {
    expect(short(measure([pull('jo-park', ['ana', 'ana', 'ben'])]).yours)).toEqual([['jo-park', 0, 1, 'ana'], ['jo-park', 0, 1, 'ben']])
  })

  it('leaves out your own reviews of your own, and reviews from before the four weeks', () => {
    const m = measure([pull('jo-park', ['jo-park']), pull('jo-park', [], { reviews: [review('ana', 29 * 24)] })])
    expect(m).toMatchObject({ reviews: 0, people: 0, yours: [], others: [] })
  })

  it('puts reviews between teammates under the busiest of them, each pair once', () => {
    const m = measure([pull('ben', ['ana']), pull('ana', ['ben']), pull('cleo', ['ana']), pull('eli', ['dev'])])
    expect(m.others.map((g) => [g.person.login, short(g.pairs)])).toEqual([
      ['ana', [['ana', 1, 1, 'ben'], ['ana', 1, 0, 'cleo']]], ['dev', [['dev', 1, 0, 'eli']]],
    ])
    expect(m.yours).toEqual([])
  })

  it('counts reviews of pull requests that are still open, and one in both lists once', () => {
    const one = open('jo-park', { reviews: [review('ana')] })
    expect(measure([one], [one]).reviews).toBe(1)
    expect(measure([], [one]).reviews).toBe(1)
  })

  it('says how many merged pull requests a teammate looked at', () => {
    const m = measure([
      pull('ana', ['ben']), pull('ana', [], { discussed: true }), pull('ana', []),
      pull('ana', ['ben'], { mergedAt: null }), pull('ana', ['ben'], { mergedAt: ago(29 * 24) }),
    ])
    expect(m).toMatchObject({ merged: 3, together: 2 })
  })

  it('tells apart how the others were merged, and lists those merged by their own author, biggest first', () => {
    const own = (lines: number, over: Partial<TeamPull> = {}) => pull('ana', [], { mergedBy: 'author', lines, ...over })
    const m = measure([
      own(12), own(640), own(90), own(5000, { discussed: true }), own(700, { mergedAt: ago(29 * 24) }), pull('ben', []), pull('ben', [], { mergedBy: 'other' }), pull('ben', ['ana'], { mergedBy: 'author' }),
    ])
    expect(m).toMatchObject({ merged: 7, together: 2, alone: { bot: 1, other: 1 } })
    expect(m.alone.author.map((x) => x.lines)).toEqual([640, 90, 12])
  })

  describe('what waits now', () => {
    const waits = (o: TeamOpenPull[]) => measure([], o).yours.flatMap((x) => x.waits)

    it('is a review asked of someone by name, even between two who have no reviews yet', () => {
      const m = measure([], [open('ben', { asked: [{ who: p('jo-park'), at: ago(3) }] })])
      expect(short(m.yours)).toEqual([['jo-park', 0, 0, 'ben']])
      expect(m.yours[0].waits).toEqual([{ author: 'ben', reviewer: 'jo-park', kind: 'asked', count: 1, ms: 3 * HOUR }])
      expect(m.waiting).toEqual({ anyone: 0, named: 1 })
    })

    it('is another look when commits came after a review', () => {
      const o = open('jo-park', { reviews: [review('ana', 30, 'dismissed')], pushedAt: ago(20) })
      expect(waits([o])).toEqual([{ author: 'jo-park', reviewer: 'ana', kind: 'again', count: 1, ms: 20 * HOUR }])
    })

    it('goes by the last review of each, and leaves an approval that still stands alone', () => {
      expect(waits([open('jo-park', { reviews: [review('ana', 30, 'changes'), review('ana', 10, 'commented')], pushedAt: ago(20) })])).toEqual([])
      expect(waits([open('jo-park', { reviews: [review('ana', 30, 'approved')], pushedAt: ago(20) })])).toEqual([])
    })

    it('counts a person asked again by name once, as asked', () => {
      const o = open('jo-park', { reviews: [review('ana', 30, 'changes')], pushedAt: ago(20), asked: [{ who: p('ana'), at: ago(5) }] })
      expect(waits([o])).toEqual([{ author: 'jo-park', reviewer: 'ana', kind: 'asked', count: 1, ms: 5 * HOUR }])
    })

    it('adds up several from one person to another, by the one that waits longest', () => {
      const asked = (h: number) => open('jo-park', { asked: [{ who: p('ana'), at: ago(h) }] })
      expect(waits([asked(4), asked(26), asked(1)])).toEqual([{ author: 'jo-park', reviewer: 'ana', kind: 'asked', count: 3, ms: 26 * HOUR }])
    })

    it('is for anyone in the team when nobody was named or has looked', () => {
      const m = measure([], [open('jo-park'), open('ana'), open('ana', { reviews: [review('ben', 5, 'changes')] })])
      expect(m.waiting).toEqual({ anyone: 2, named: 0 })
      expect(m.yours).toEqual([])
    })

    it('is nothing for a draft or one that is approved', () => {
      const asked = [{ who: p('ana'), at: ago(4) }]
      const m = measure([], [open('jo-park', { isDraft: true, asked }), open('jo-park', { approved: true, asked })])
      expect(m.waiting).toEqual({ anyone: 0, named: 0 })
      expect(m.yours).toEqual([])
    })

    it('counts pull requests, not people, at the top', () => {
      const m = measure([], [open('jo-park', { asked: [{ who: p('ana'), at: ago(4) }, { who: p('ben'), at: ago(4) }] })])
      expect(m.waiting).toEqual({ anyone: 0, named: 1 })
    })

    it('never waits less than nothing', () => {
      expect(waits([open('jo-park', { asked: [{ who: p('ana'), at: ago(-1) }] })])[0].ms).toBe(0)
    })
  })
})
