import { describe, expect, it } from 'vitest'
import type { Person, TeamHistory } from '../domain/types'
import { hourName, teamHours, usualHours } from './hours'

// Bangkok, as every test runs in. Invented people.
const NOW = new Date('2026-12-16T10:00:00+07:00')
const p = (login: string): Person => ({ login, avatarUrl: `https://avatars.githubusercontent.com/${login}` })
/** Something in each of the hours from `from` up to `to` (past 24: the next morning), on `days` days up to yesterday. */
const work = (from: number, to: number, days = 10) => Array.from({ length: days }, (_, d) => (
  Array.from({ length: to - from }, (_, h) => new Date(2026, 11, 15 - d, from + h, 20).toISOString()))).flat()
const history = (activity: [string, string[]][]): TeamHistory => ({
  repo: 'acme/app', since: '', fetchedAt: '', pulls: [], open: [], truncated: false, activity: activity.map(([login, at]) => ({ who: p(login), at })),
})
const rows = (activity: [string, string[]][], first: string[] = []) => teamHours(history(activity), 'jo-park', first, NOW)
const short = (activity: [string, string[]][]) => rows(activity).map((r) => [r.person.login, r.from, r.to, r.shared && [r.shared.from, r.shared.to]])

describe('usualHours', () => {
  it('is the shortest stretch that holds most of what someone does', () => {
    expect(usualHours(work(9, 18), NOW)).toEqual({ from: 9, to: 18 })
  })

  it('leaves out the odd late evening', () => {
    expect(usualHours([...work(9, 18), new Date(2026, 11, 10, 23).toISOString(), new Date(2026, 11, 8, 2).toISOString()], NOW)).toEqual({ from: 9, to: 18 })
  })

  it('counts an hour once a day, however much happens in it', () => {
    const burst = Array.from({ length: 500 }, (_, i) => new Date(2026, 11, 9, 22, 0, i % 60, i).toISOString())
    expect(usualHours([...work(9, 18), ...burst], NOW)).toEqual({ from: 9, to: 18 })
  })

  it('runs past midnight for someone far away', () => {
    expect(usualHours(work(20, 29), NOW)).toEqual({ from: 20, to: 29 })
  })

  it('says nothing of someone active around the clock', () => {
    expect(usualHours(work(8, 22), NOW)).toEqual({ from: 8, to: 22 })
    expect(usualHours(work(8, 23), NOW)).toBeNull()
  })

  it('says nothing with too few days, too little, or only older than four weeks', () => {
    expect(usualHours(work(9, 18, 4), NOW)).toBeNull()
    expect(usualHours(work(9, 10, 8), NOW)).toBeNull()
    expect(usualHours(work(9, 18).map((at) => new Date(Date.parse(at) - 40 * 86_400_000).toISOString()), NOW)).toBeNull()
  })
})

describe('teamHours', () => {
  it('puts you first, then the others by when they start, with what each shares with you', () => {
    expect(short([['ana', work(15, 24)], ['Jo-Park', work(9, 18)], ['ben', work(12, 21)]])).toEqual([
      ['Jo-Park', 9, 18, null], ['ben', 12, 21, [12, 18]], ['ana', 15, 24, [15, 18]],
    ])
  })

  it('shows a day that starts after yours has ended as the night after it, with nothing shared', () => {
    expect(short([['jo-park', work(9, 18)], ['ana', work(20, 29)]])).toEqual([['jo-park', 9, 18, null], ['ana', 20, 29, null]])
  })

  it('finds hours shared across midnight', () => {
    expect(short([['jo-park', work(20, 28)], ['ana', work(1, 9)]])[1]).toEqual(['ana', 25, 33, [25, 28]])
    expect(short([['jo-park', work(1, 9)], ['ana', work(20, 28)]])[1]).toEqual(['ana', -4, 4, [1, 4]])
  })

  it('leaves out who has too little to tell', () => {
    expect(short([['jo-park', work(9, 18)], ['ana', work(9, 18, 2)]])).toEqual([['jo-park', 9, 18, null]])
  })

  it('shows the others when yours are not known', () => {
    expect(short([['ana', work(9, 18)]])).toEqual([['ana', 9, 18, null]])
  })

  it('keeps to eight teammates, those you review with first', () => {
    const many = Array.from({ length: 10 }, (_, i): [string, string[]] => [`mate-${i}`, work(9, 18)])
    const shown = rows([['jo-park', work(9, 18)], ...many], ['mate-9']).map((r) => r.person.login)
    expect(shown).toHaveLength(9)
    expect(shown).toContain('mate-9')
    expect(shown).not.toContain('mate-8')
  })
})

describe('hourName', () => {
  it('names an hour of any day, and the end of one as 24', () => {
    expect([hourName(9), hourName(24), hourName(29), hourName(-4)]).toEqual(['09', '24', '05', '20'])
  })
})
