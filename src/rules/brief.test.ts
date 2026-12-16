import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, PullSignal, RowKind, WorkItem } from '../domain/types'
import { briefText, shortTitle, writeBrief, type Brief } from './brief'
import { workingDaysSince } from './time'

// Invented data. Wednesday 16 December 2026, 09:41 local (the tests run at +07:00).
const now = new Date(2026, 11, 16, 9, 41)

const failingPull = (number: number): PullSignal => ({
  number, url: `https://github.com/acme/app/pull/${number}`, state: 'open', isDraft: false, checks: 'fail', reviewDecision: null,
})

function card(row: RowKind, lane: Lane, number: number, over: {
  due?: string; bug?: boolean; pulls?: PullSignal[]; kind?: 'issue' | 'pr'; requestedBy?: string
  updatedAt?: string; moved?: string; project?: boolean
} = {}): Card {
  const withProject = over.project ?? true
  const item: WorkItem = {
    id: `I_${number}`, kind: over.kind ?? 'issue', number, repo: 'acme/app', title: `Invented task ${number}`,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: over.updatedAt ?? '2026-12-15T10:00:00Z', issueType: over.bug ? 'Bug' : null, labels: [], reasons: ['assigned'],
    projectValues: withProject ? [{
      projectId: 'P_a', updatedAt: over.moved ?? '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null,
      estimate: null, targetDate: over.due ?? null, priority: null,
    }] : [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: over.pulls ?? [], people: [],
  }
  return {
    key: row === 'reviews' ? `review:${item.id}` : item.id, item, row, lane, isBug: over.bug ?? row === 'bugs',
    project: withProject ? { id: 'P_a', title: 'Acme App', colorIndex: 0 } : null, alsoIn: 0, parent: null,
    signal: null, requestedBy: row === 'reviews' ? over.requestedBy ?? null : undefined,
  }
}

const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
function board(cards: Card[]): Board {
  const cells: Board['cells'] = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 0, generatedAt: now.toISOString(),
  }
}

const text = (b: Brief) => briefText(b)

describe('writeBrief', () => {
  it('starts with an overdue bug, saying it is a bug and how overdue', () => {
    const b = writeBrief(board([
      card('work', 'next', 20, { due: '2026-12-10' }),
      card('bugs', 'next', 412, { due: '2026-12-15', bug: true }),
    ]), now)
    expect(text(b)[0]).toBe("Start with #412. It's a bug, and it was due yesterday.")
    // The other overdue item follows, with how overdue it is.
    expect(text(b)[1]).toBe('Then #20, which is overdue 6 days.')
    expect(b.writtenAt).toBe(now)
  })

  it('names a parent whose sub-issue of mine is overdue, saying which and how overdue', () => {
    const parent = card('work', 'progress', 400)
    const sub = card('work', 'next', 31, { due: '2026-12-14' }).item
    const withSub: Card = {
      ...parent, signal: { kind: 'overdue', text: '#31 overdue 2 days', tone: 'bad' },
      parent: { done: 0, progress: 0, next: 1, total: 1, bugCount: 0, unfetched: 0,
        children: [{ item: sub, lane: 'next', mine: true, checksFailing: false, targetDate: '2026-12-14' }] },
    }
    expect(text(writeBrief(board([withSub]), now))[0]).toBe('Start with #400. Its sub-issue #31 is overdue 2 days.')
    const b = writeBrief(board([card('bugs', 'next', 412, { due: '2026-12-15', bug: true }), withSub]), now)
    expect(text(b)[1]).toBe('Then #400, whose sub-issue #31 is overdue 2 days.')
  })

  it('names how overdue a non-bug is in the app\'s own words', () => {
    const b = writeBrief(board([card('work', 'progress', 7, { due: '2026-12-13' })]), now)
    expect(text(b)).toEqual(["Start with #7. It's overdue 3 days."])
  })

  it('combines several more overdue items into one sentence', () => {
    const b = writeBrief(board([
      card('work', 'next', 1, { due: '2026-12-15' }),
      card('work', 'next', 2, { due: '2026-12-14' }),
      card('work', 'next', 3, { due: '2026-12-11' }),
    ]), now)
    // Most overdue first.
    expect(text(b)).toEqual([
      "Start with #3. It's overdue 5 days.",
      'Then two more are overdue: #2 (2 days) and #1 (1 day).',
    ])
  })

  it('then failing checks on my open pull requests', () => {
    const b = writeBrief(board([
      card('work', 'progress', 525, { kind: 'pr', pulls: [failingPull(525)] }),
      card('work', 'next', 88, { pulls: [failingPull(90)] }),
    ]), now)
    // Board order: Next before In progress.
    expect(text(b)).toEqual([
      'Start with #88. Checks are failing on its pull request.',
      'Then fix the checks on #525.',
    ])
    const lone = writeBrief(board([card('work', 'progress', 525, { kind: 'pr', pulls: [failingPull(525)] })]), now)
    expect(text(lone)).toEqual(['Start with #525. Its checks are failing.'])
  })

  it('then reviews asked of me, oldest first, saying who asked, combined', () => {
    const b = writeBrief(board([
      card('work', 'next', 5, { due: '2026-12-14' }),
      card('reviews', 'next', 583, { kind: 'pr', requestedBy: 'aminghk', updatedAt: '2026-12-14T10:00:00Z' }),
      card('reviews', 'next', 1033, { kind: 'pr', requestedBy: 'savagesem', updatedAt: '2026-12-12T10:00:00Z' }),
    ]), now)
    expect(text(b)).toEqual([
      "Start with #5. It's overdue 2 days.",
      'Then two reviews are waiting: #1033 from savagesem and #583 from aminghk.',
    ])
  })

  it('says who asked when a review leads, never opening a sentence with a login, and copes without a name', () => {
    expect(text(writeBrief(board([card('reviews', 'next', 9, { kind: 'pr', requestedBy: 'sam-lee' })]), now)))
      .toEqual(['Start with #9. Review requested by sam-lee.'])
    expect(text(writeBrief(board([card('reviews', 'next', 9, { kind: 'pr' })]), now)))
      .toEqual(['Start with #9. Your review is waiting.'])
  })

  it('then items due today or tomorrow, not later in the week', () => {
    const b = writeBrief(board([
      card('work', 'next', 31, { due: '2026-12-17' }),
      card('work', 'next', 30, { due: '2026-12-16' }),
      card('work', 'next', 32, { due: '2026-12-18' }),
      card('work', 'next', 40, { pulls: [failingPull(41)] }),
    ]), now)
    expect(text(b)).toEqual([
      'Start with #40. Checks are failing on its pull request.',
      'Then #30 is due today and #31 is due tomorrow.',
    ])
    expect(b.rest).toBe(1) // #32, due Friday
  })

  it('then the oldest in-progress item that has not moved for three working days', () => {
    const b = writeBrief(board([
      card('work', 'progress', 60, { moved: '2026-12-14T03:00:00Z' }), // Monday: two working days
      card('work', 'progress', 61, { moved: '2026-12-10T03:00:00Z' }), // Thursday: four working days
      card('work', 'progress', 62, { moved: '2026-12-11T03:00:00Z' }), // Friday: three
      card('work', 'next', 70),
    ]), now)
    expect(text(b)).toEqual(["Start with #61. It hasn't moved in 4 working days."])
    expect(b.rest).toBe(3)
  })

  it('falls back on the item itself when it has no project', () => {
    const b = writeBrief(board([card('work', 'progress', 63, { project: false, updatedAt: '2026-12-09T03:00:00Z' })]), now)
    expect(text(b)).toEqual(["Start with #63. It hasn't moved in 5 working days."])
  })

  it('adds a stale item after the urgent ones', () => {
    const b = writeBrief(board([
      card('work', 'next', 1, { due: '2026-12-16' }),
      card('work', 'progress', 61, { moved: '2026-12-10T03:00:00Z' }),
    ]), now)
    expect(text(b)).toEqual([
      "Start with #1. It's due today.",
      "Then #61 hasn't moved in 4 working days.",
    ])
  })

  it('with nothing urgent, says so plainly and names the top of Next', () => {
    const b = writeBrief(board([
      card('work', 'next', 398), card('work', 'next', 399), card('work', 'progress', 300),
    ]), now)
    expect(text(b)).toEqual(['Nothing is on fire. Next up is #398.'])
    expect(b.rest).toBe(2)
  })

  it('puts a bug at the top of Next ahead of other work', () => {
    const b = writeBrief(board([card('work', 'next', 398), card('bugs', 'next', 12, { bug: true })]), now)
    expect(text(b)).toEqual(['Nothing is on fire. Next up is #12.'])
  })

  it('with only fresh work in progress, says nothing is on fire and the Next is empty', () => {
    const b = writeBrief(board([card('work', 'progress', 300)]), now)
    expect(text(b)).toEqual(['Nothing is on fire. Your Next is empty.'])
    expect(b.rest).toBe(1)
  })

  it('counts a stale item only on the bugs and work rows, never a review', () => {
    const b = writeBrief(board([
      card('reviews', 'progress', 77, { kind: 'pr', moved: '2026-12-01T03:00:00Z', updatedAt: '2026-12-01T03:00:00Z' }),
    ]), now)
    expect(text(b)).toEqual(['Nothing is on fire. Your Next is empty.'])
  })

  it('reads when an item moved as a local day: just after local midnight is the next day', () => {
    // 17:30 UTC on Thursday the 10th is 00:30 on Friday the 11th locally: three working days, not four.
    const b = writeBrief(board([card('work', 'progress', 64, { moved: '2026-12-10T17:30:00Z' })]), now)
    expect(text(b)).toEqual(["Start with #64. It hasn't moved in 3 working days."])
    // 16:30 UTC is still Thursday locally (23:30): four.
    const b2 = writeBrief(board([card('work', 'progress', 64, { moved: '2026-12-10T16:30:00Z' })]), now)
    expect(text(b2)).toEqual(["Start with #64. It hasn't moved in 4 working days."])
  })

  it('with no work at all, says the Next is empty', () => {
    const b = writeBrief(board([]), now)
    expect(text(b)).toEqual(['Your Next is empty.'])
    expect(b.rest).toBe(0)
    // Done work is not open work.
    expect(text(writeBrief(board([card('work', 'done', 5)]), now))).toEqual(['Your Next is empty.'])
  })

  it('keeps to four sentences with varied leads, and counts the rest', () => {
    const b = writeBrief(board([
      card('bugs', 'next', 1, { due: '2026-12-15', bug: true }),
      card('work', 'next', 2, { due: '2026-12-15' }),
      card('work', 'next', 3, { pulls: [failingPull(30)] }),
      card('reviews', 'next', 4, { kind: 'pr', requestedBy: 'sam-lee' }),
      card('work', 'next', 5, { due: '2026-12-17' }),
      card('work', 'progress', 6, { moved: '2026-12-01T03:00:00Z' }),
      card('work', 'next', 7),
    ]), now)
    expect(b.sentences).toHaveLength(4)
    expect(text(b)).toEqual([
      "Start with #1. It's a bug, and it was due yesterday.",
      'Then #2, which was due yesterday.',
      'After that, fix the checks on #3.',
      'Also, review #4 for sam-lee.',
    ])
    // #5 (due tomorrow), #6 (stale) and #7 are not mentioned.
    expect(b.rest).toBe(3)
  })

  it('lists at most three in one sentence and counts the others', () => {
    const reviews = [1, 2, 3, 4, 5].map((n) => card('reviews', 'next', 100 + n, {
      kind: 'pr', requestedBy: `user${n}`, updatedAt: `2026-12-0${n}T10:00:00Z`,
    }))
    const b = writeBrief(board([card('work', 'next', 9, { due: '2026-12-15' }), ...reviews]), now)
    expect(text(b)[1]).toBe('Then five reviews are waiting: #101 from user1, #102 from user2, #103 from user3 and two more.')
    expect(b.rest).toBe(2)
  })

  it('mentions each item once, even when it shows as a work card and a review card', () => {
    const work = card('work', 'next', 50, { kind: 'pr', pulls: [failingPull(50)] })
    const review = card('reviews', 'next', 50, { kind: 'pr', requestedBy: 'sam-lee' })
    const b = writeBrief(board([work, review]), now)
    expect(text(b)).toEqual(['Start with #50. Its checks are failing.'])
    expect(b.rest).toBe(0)
  })

  it('counts days locally: just after local midnight, yesterday\'s date is overdue by one day', () => {
    // 00:05 on the 16th in +07:00 is still the 15th in UTC.
    const early = new Date(2026, 11, 16, 0, 5)
    const b = writeBrief(board([card('work', 'next', 8, { due: '2026-12-15' }), card('work', 'next', 9, { due: '2026-12-16' })]), early)
    expect(text(b)).toEqual(["Start with #8. It was due yesterday.", 'Then #9 is due today.'])
    // Across local midnight: 23:55 on the 16th it is due today; at 00:05 on the 17th (still the 16th in UTC)
    // it was due yesterday.
    const due16 = () => board([card('work', 'next', 9, { due: '2026-12-16' })])
    expect(text(writeBrief(due16(), new Date(2026, 11, 16, 23, 55)))).toEqual(["Start with #9. It's due today."])
    const late = new Date(2026, 11, 17, 0, 5)
    expect(late.toISOString().slice(0, 10)).toBe('2026-12-16')
    expect(text(writeBrief(due16(), late))).toEqual(['Start with #9. It was due yesterday.'])
  })

  it('refers only to cards on the board, by key', () => {
    const cards = [
      card('bugs', 'next', 1, { due: '2026-12-15', bug: true }),
      card('work', 'next', 3, { pulls: [failingPull(30)] }),
      card('reviews', 'next', 4, { kind: 'pr', requestedBy: 'sam-lee' }),
      card('work', 'next', 5, { due: '2026-12-17' }),
      card('work', 'progress', 6, { moved: '2026-12-01T03:00:00Z' }),
    ]
    const b = writeBrief(board(cards), now)
    const keys = new Set(cards.map((c) => c.key))
    const refs = b.sentences.flat().flatMap((p) => ('ref' in p ? [p.ref] : []))
    // Four sentences: the stale #6 is left to the rest.
    expect(refs.map((r) => r.number)).toEqual([1, 3, 4, 5])
    for (const ref of refs) {
      expect(keys.has(ref.key)).toBe(true)
      expect(ref.card.item.number).toBe(ref.number)
    }
  })

  it('takes a smaller cap when asked', () => {
    const b = writeBrief(board([
      card('work', 'next', 1, { due: '2026-12-15' }), card('work', 'next', 3, { pulls: [failingPull(30)] }),
    ]), now, { maxSentences: 1 })
    expect(b.sentences).toHaveLength(1)
    expect(b.rest).toBe(1)
  })
})

describe('shortTitle', () => {
  it('keeps a short title whole and cuts a long one at a word, with an ellipsis', () => {
    expect(shortTitle('Export button')).toBe('Export button')
    expect(shortTitle('Export button stays disabled after the first save')).toBe('Export button stays…')
    expect(shortTitle('Supercalifragilisticexpialidocious-name')).toBe('Supercalifragilisticexp…')
  })
})

describe('workingDaysSince', () => {
  it('counts the weekdays after a date, up to today', () => {
    expect(workingDaysSince('2026-12-15', now)).toBe(1) // Tuesday to Wednesday
    expect(workingDaysSince('2026-12-11', now)).toBe(3) // Friday: Monday, Tuesday, Wednesday
    expect(workingDaysSince('2026-12-12', now)).toBe(3) // Saturday counts the same as Friday
    expect(workingDaysSince('2026-12-16', now)).toBe(0)
  })

  it('counts by the local day across midnight', () => {
    expect(workingDaysSince('2026-12-15', new Date(2026, 11, 16, 23, 59))).toBe(1)
    expect(workingDaysSince('2026-12-15', new Date(2026, 11, 17, 0, 1))).toBe(2)
  })
})
