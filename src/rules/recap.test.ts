import { describe, expect, it } from 'vitest'
import type { Board, Card, Lane, ProjectMeta, ReviewItem, RowKind, WorkItem } from '../domain/types'
import { buildScript, cleanTitle, recapStart, sayText, scriptText, sentenceTitle, type RecapData } from './recap'

// Invented repos, titles and logins. TZ is Asia/Bangkok (+07:00) for every test.
const meta = (id: string, title: string, colorIndex = 0): ProjectMeta => ({
  id, number: 1, title, owner: 'acme', url: `https://github.com/orgs/acme/projects/${id}`, colorIndex, statusFields: [],
  iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
})
const PROJECTS = [meta('P_app', 'the mobile app'), meta('P_ds', 'Design system', 1)]

function item(number: number, title: string, over: Partial<WorkItem> & { project?: string | null } = {}): WorkItem {
  const { project = 'P_app', ...rest } = over
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title, url: `https://github.com/acme/app/issues/${number}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
    projectValues: project === null ? [] : [{
      projectId: project, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
      targetDate: null, priority: null,
    }],
    ...rest,
  }
}
/** An issue closed as completed at `closedAt`. */
const closed = (n: number, title: string, closedAt: string, over: Parameters<typeof item>[2] = {}) =>
  item(n, title, { state: 'closed', closedReason: 'completed', closedAt, ...over })
const bug = (n: number, title: string, closedAt: string, over: Parameters<typeof item>[2] = {}) =>
  closed(n, title, closedAt, { issueType: 'Bug', ...over })
function pr(n: number, title: string, over: Parameters<typeof item>[2] = {}): WorkItem {
  const state = over.state ?? 'merged'
  const url = `https://github.com/acme/app/pull/${n}`
  return item(n, title, {
    kind: 'pr', url, reasons: ['created'], state,
    pulls: [{ number: n, url, state: state as 'open' | 'merged', isDraft: false, checks: 'pass', reviewDecision: 'review_required' }],
    ...over,
  })
}
const review = (n: number, dates: string[]): ReviewItem => ({
  pr: pr(n, `Review ${n}`, { reasons: ['review'], state: 'open' }), reviewState: 'submitted', requestedBy: 'sam-lee',
  submittedAt: dates[dates.length - 1] ?? null, submittedDates: dates,
})

function board(progress: WorkItem[] = []): Board {
  const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
  const cells: Record<RowKind, Record<Lane, Card[]>> = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const it of progress) {
    const row: RowKind = it.issueType === 'Bug' ? 'bugs' : 'work'
    cells[row].progress.push({
      key: it.id, item: it, row, lane: 'progress', isBug: row === 'bugs', project: null, alsoIn: 0, signal: null, parent: null,
    })
  }
  return {
    mode: { kind: 'week', weekdays: [], todayIndex: 2, doneSince: '2026-12-09' }, cells, needsYou: 0, generatedAt: '', day: null,
  }
}

const data = (over: Partial<RecapData> = {}): RecapData => ({ items: [], reviews: [], projects: PROJECTS, board: board(), ...over })

// Wednesday 16 December 2026, 15:00 in Bangkok: the week runs from Monday 14 December.
const WED = new Date('2026-12-16T15:00:00+07:00')

describe('sentenceTitle', () => {
  it.each([
    ['fix: Date picker clips on small screens', 'date picker clips on small screens'],
    ['feat(funding)!: New funding screen', 'new funding screen'],
    ['Chore(deps): Bump the date library.', 'bump the date library'],
    ['Arabic number formatting (ACME-1234)', 'Arabic number formatting'],
    ['I can\'t log in', 'I can\'t log in'],
    ['I\'m stuck on the sign-in screen', 'I\'m stuck on the sign-in screen'],
    ['Xcode build fails', 'Xcode build fails'],
    ['Add dark mode', 'add dark mode'],
    ['Monday digest is empty', 'Monday digest is empty'],
    ['Android: back button closes the app', 'Android: back button closes the app'],
    ['V2 importer', 'V2 importer'],
    ['GitHub sign-in loops', 'GitHub sign-in loops'],
    ['Export stays disabled [OPS-9]', 'export stays disabled'],
    ['Retry banner wording - APP-42', 'retry banner wording'],
    ['Paginate the feed (#433)', 'paginate the feed'],
    ['iOS keyboard covers the toast', 'iOS keyboard covers the toast'],
    ['API errors show twice', 'API errors show twice'],
    ['Support UTF-8', 'support UTF-8'],
    ['Ünicode first letter', 'ünicode first letter'],
    ['Ship it...', 'ship it'],
    ['ACME-12', 'ACME-12'],
    // Words that double as verbs or ordinary words are not kept as proper nouns.
    ['React to a revoked token', 'react to a revoked token'],
    ['Swift replies to reviews', 'swift replies to reviews'],
    ['Rust stains on the old icon', 'rust stains on the old icon'],
    ['May crash on launch', 'may crash on launch'],
    ['March the queue forward on retry', 'march the queue forward on retry'],
  ])('%s reads as "%s"', (title, expected) => {
    expect(sentenceTitle(title)).toBe(expected)
  })
})

describe('recapStart', () => {
  it('is the Sunday of the week when the week starts on Sunday', () => {
    expect(recapStart(WED, 'sunday')).toBe('2026-12-13')
    expect(recapStart(new Date('2026-12-20T10:00:00+07:00'), 'sunday')).toBe('2026-12-20')
  })

  it('is the Monday of the week, from its own midnight in the local zone', () => {
    expect(recapStart(WED)).toBe('2026-12-14')
    // 06:59 Monday in Bangkok is still Sunday in UTC.
    expect(recapStart(new Date('2026-12-14T06:59:00+07:00'))).toBe('2026-12-14')
  })

  it('on a weekend, is the Monday of the week just ended', () => {
    expect(recapStart(new Date('2026-12-19T10:00:00+07:00'))).toBe('2026-12-14')
    expect(recapStart(new Date('2026-12-20T23:00:00+07:00'))).toBe('2026-12-14')
  })

  it('crosses a month and a year', () => {
    expect(recapStart(new Date('2026-12-02T09:00:00+07:00'))).toBe('2026-11-30')
    expect(recapStart(new Date('2027-01-01T09:00:00+07:00'))).toBe('2026-12-28')
  })
})

/** The script as it pastes: one line per topic, "Label: what to say". */
const buildRecap = (d: RecapData, now: Date) => scriptText(buildScript(d, now))

describe('cleanTitle', () => {
  it('drops the prefix, a trailing ticket and period, and keeps the capital', () => {
    expect(cleanTitle('fix(ui): Toast hides behind the keyboard. (APP-12)')).toBe('Toast hides behind the keyboard')
  })
})

describe('buildScript', () => {
  it('tells the week by day: each day what closed and the PRs reviewed; today also what is going and waits', () => {
    const script = buildScript(data({
      items: [
        closed(412, 'feat: New funding screen', '2026-12-15T03:00:00Z', { issueType: 'Feature' }),
        bug(405, 'fix: Date picker clipping on small screens', '2026-12-14T02:00:00Z'),
        bug(406, 'Arabic number formatting', '2026-12-14T05:00:00Z'),
        bug(407, 'Toast hides behind the keyboard', '2026-12-15T05:00:00Z'),
        bug(408, 'Swipe gets stuck', '2026-12-16T01:00:00Z'),
        closed(410, 'Release checklist', '2026-12-16T02:00:00Z'),
        pr(433, 'Paginate the activity feed', { closedAt: '2026-12-15T08:00:00Z', project: 'P_ds' }),
        pr(420, 'Cache project fields', { state: 'open', project: 'P_ds' }),
      ],
      reviews: [review(500, ['2026-12-14T03:00:00Z', '2026-12-15T03:00:00Z']), review(501, ['2026-12-16T03:00:00Z']),
        review(502, ['2026-12-10T03:00:00Z'])],
      board: board([item(398, 'Onboarding refactor'), pr(420, 'Cache project fields', { state: 'open' })]),
    }), WED)
    expect(script.counts).toEqual({ done: 7, reviewed: 2, going: 1, waiting: 1 })
    expect(script.monday).toBe('2026-12-14')
    expect(script.today).toBe('2026-12-16')
    expect(script.topics.map((t) => [t.kind, t.label, t.date])).toEqual([
      ['day', 'Monday', '2026-12-14'], ['day', 'Tuesday', '2026-12-15'], ['today', 'Today', '2026-12-16'],
    ])
    const [mon, tue, today] = script.topics.map(sayText)
    expect(mon).toBe('Fixed date picker clipping on small screens #405 and Arabic number formatting #406, and reviewed 1 PR.')
    expect(tue).toMatch(/^Fixed toast hides behind the keyboard #407, (shipped|finished) new funding screen #412, and merged paginate the activity feed #433, and reviewed 1 PR\.$/)
    // #420 waits on review, so Still going leaves it out.
    expect(today).toMatch(/^Fixed swipe gets stuck #408, and (shipped|finished) release checklist #410, and reviewed 1 PR\. Still (working on|busy with) onboarding refactor #398\. Cache project fields #420 waits on a review\.$/)
    expect(script.topics[2].items.map((r) => r.number)).toEqual([408, 410, 398, 420])
    // Open work takes its project's colour too: #420 shows in Design system.
    expect(script.topics[2].items.map((r) => r.colorIndex)).toEqual([0, 0, 0, 1])
    // Each number carries its project's colour.
    expect(script.topics[1].items.map((r) => r.colorIndex)).toEqual([0, 0, 1])
  })

  it('leaves out past days with nothing, keeps today only when it has something, and adds a weekend day when used', () => {
    const quietMiddle = buildScript(data({ items: [closed(1, 'A', '2026-12-14T02:00:00Z')] }), WED)
    expect(quietMiddle.topics.map((t) => t.label)).toEqual(['Monday'])
    const sun = buildScript(data({ items: [closed(1, 'A', '2026-12-14T02:00:00Z'), closed(9, 'Sunday fix', '2026-12-20T02:00:00Z')] }),
      new Date('2026-12-20T18:00:00+07:00'))
    expect(sun.topics.map((t) => t.label)).toEqual(['Monday', 'Today'])
    const sat = buildScript(data({ items: [closed(8, 'Saturday fix', '2026-12-19T02:00:00Z')] }), new Date('2026-12-20T18:00:00+07:00'))
    expect(sat.topics.map((t) => t.label)).toEqual(['Saturday'])
  })

  it('gives each project its share of the done work, the busiest first, work in no project last', () => {
    const script = buildScript(data({
      projects: [...PROJECTS, meta('P_app2', 'the mobile app', 2)],
      items: [closed(1, 'A', '2026-12-14T02:00:00Z', { project: null }), closed(2, 'B', '2026-12-15T02:00:00Z', { project: 'P_ds' }),
        closed(3, 'C', '2026-12-15T01:00:00Z', { project: 'P_ds' }), closed(4, 'D', '2026-12-16T01:00:00Z'),
        closed(5, 'E', '2026-12-16T02:00:00Z', { project: 'P_app2' })],
    }), WED)
    // Two projects with one name stay two.
    expect(script.projects).toEqual([
      { id: 'P_ds', label: 'Design system', colorIndex: 1, done: 2 },
      { id: 'P_app', label: 'the mobile app', colorIndex: 0, done: 1 },
      { id: 'P_app2', label: 'the mobile app', colorIndex: 2, done: 1 },
      { id: null, label: 'Outside my projects', colorIndex: null, done: 1 },
    ])
  })

  it('keeps every item of a topic, the folded ones too, with its link, list title and kind', () => {
    const items = [bug(1, 'fix: Crash on launch', '2026-12-14T01:00:00Z'), ...[2, 3, 4].map((n) => closed(n, `Task ${n}`, `2026-12-14T0${n}:00:00Z`)),
      pr(5, 'revert: Add dark mode', { closedAt: '2026-12-14T06:00:00Z' })]
    const [app] = buildScript(data({ items }), WED).topics
    expect(app.label).toBe('Monday')
    expect(app.items.map((r) => [r.number, r.title, r.kind])).toEqual([
      [1, 'Crash on launch', 'bug'], [2, 'Task 2', 'done'], [3, 'Task 3', 'done'], [4, 'Task 4', 'done'], [5, 'Add dark mode', 'reverted'],
    ])
    expect(app.items[0].url).toBe(items[0].url)
    expect(app.items[0].colorIndex).toBe(0)
  })

  it('counts each day by kind for its heading, and keeps the count out of what is said', () => {
    const at = (n: number) => `2026-12-14T0${n}:00:00Z`
    const many = buildScript(data({ items: [1, 2, 3, 4].map((n) => closed(n, `T${n}`, at(n))) }), WED)
    expect(many.topics[0].tally).toBe('4 issues closed')
    expect(many.topics[0].say.some((p) => 'strong' in p)).toBe(false)
  })

  it('names a feature next to the bugs with its own verb', () => {
    const text = buildRecap(data({
      items: [bug(1, 'Crash on launch', '2026-12-14T02:00:00Z'), closed(2, 'Dark mode', '2026-12-14T03:00:00Z', { labels: ['enhancement'] })],
    }), WED)
    expect(text).toMatch(/^Monday: Fixed crash on launch #1, and (shipped|finished) dark mode #2\.$/)
  })

  it('folds what is left after three named as other things, or a verb of its own when only bugs were named', () => {
    const bugs = [1, 2, 3, 4].map((n) => bug(n, `Bug ${n}`, `2026-12-14T0${n}:00:00Z`))
    const text = buildRecap(data({ items: [...bugs, closed(9, 'Docs', '2026-12-14T06:00:00Z')] }), WED)
    expect(text).toMatch(/Fixed bug 1 #1, bug 2 #2, bug 3 #3, and 1 other bug, and (wrapped up|closed out) 1 other thing\.$/)
  })

  it('tells a merged PR through the issue it closed, and leaves out what is not done this week', () => {
    const merged = pr(50, 'Fix the export', { closedAt: '2026-12-15T02:00:00Z' })
    const text = buildRecap(data({
      items: [
        closed(40, 'Export broken', '2026-12-15T02:00:00Z', { pulls: merged.pulls }), merged,
        closed(41, 'Last week', '2026-12-13T16:59:00Z'), // Sunday 23:59 in Bangkok
        closed(42, 'Not planned', '2026-12-15T02:00:00Z', { closedReason: 'not_planned' }),
        closed(43, 'Someone else filed it', '2026-12-15T02:00:00Z', { reasons: ['created'] }),
        pr(44, 'Closed unmerged', { state: 'closed', closedAt: '2026-12-15T02:00:00Z' }),
        closed(45, 'Partly mine parent', '2026-12-15T02:00:00Z', { reasons: [] }),
      ],
    }), WED)
    expect(text).toMatch(/^Tuesday: (Shipped|Finished) export broken #40\.$/)
  })

  it('counts from Monday 00:00 local, not UTC', () => {
    // 17:30 UTC Sunday is 00:30 Monday in Bangkok.
    const script = buildScript(data({ items: [closed(1, 'Early start', '2026-12-13T17:30:00Z')] }), WED)
    expect(script.counts.done).toBe(1)
  })

  it('marks work in no project with no colour', () => {
    const script = buildScript(data({ items: [closed(1, 'Notes', '2026-12-14T02:00:00Z', { project: null })] }), WED)
    expect(script.topics[0].items[0].colorIndex).toBeNull()
  })

  it('tells a revert as reverted, with what it took back', () => {
    const text = buildRecap(data({
      items: [
        pr(60, 'revert: Add dark mode', { closedAt: '2026-12-14T02:00:00Z' }),
        pr(61, 'Revert "Cache project fields"', { closedAt: '2026-12-14T03:00:00Z' }),
      ],
    }), WED)
    expect(text).toMatch(/^Monday: Reverted add dark mode #60 and cache project fields #61\.$/)
  })

  it('takes an ordinary title starting with the word Revert as it is', () => {
    const text = buildRecap(data({ items: [closed(62, 'Revert button misplaced', '2026-12-14T02:00:00Z')] }), WED)
    expect(text).toMatch(/: (Shipped|Finished) revert button misplaced #62\.$/)
  })

  it('tells revert(scope): as reverted', () => {
    const text = buildRecap(data({ items: [pr(63, 'revert(sync): Batch the writes', { closedAt: '2026-12-14T02:00:00Z' })] }), WED)
    expect(text).toMatch(/: Reverted batch the writes #63\.$/)
  })

  it('counts reverts past the three named as other changes, in a clause of their own', () => {
    const bugs = [1, 2, 3].map((n) => bug(n, `Bug ${n}`, `2026-12-14T0${n}:00:00Z`))
    const reverts = [pr(60, 'revert: Add dark mode', { closedAt: '2026-12-14T05:00:00Z' }),
      pr(61, 'Revert "Cache project fields"', { closedAt: '2026-12-14T06:00:00Z' })]
    expect(buildRecap(data({ items: [...bugs, ...reverts] }), WED))
      .toMatch(/Fixed bug 1 #1, bug 2 #2, and bug 3 #3, and reverted 2 other changes\.$/)
    const docs = closed(9, 'Docs', '2026-12-14T04:00:00Z')
    expect(buildRecap(data({ items: [...bugs, docs, reverts[0]] }), WED))
      .toMatch(/Fixed bug 1 #1, bug 2 #2, and bug 3 #3, (wrapped up|closed out) 1 other thing, and reverted 1 other change\.$/)
  })

  it('folds reverts past the three named into a reverted clause that ends the list', () => {
    const reverts = [60, 61, 62, 63].map((n) => pr(n, `revert: Change ${n}`, { closedAt: `2026-12-14T0${n - 58}:00:00Z` }))
    const one = bug(1, 'Bug 1', '2026-12-14T01:00:00Z')
    expect(buildRecap(data({ items: [one, ...reverts] }), WED))
      .toMatch(/Fixed bug 1 #1, and reverted change 60 #60, change 61 #61, and 2 other reverts\.$/)
    expect(buildRecap(data({ items: reverts }), WED))
      .toMatch(/Reverted change 60 #60, change 61 #61, change 62 #62, and 1 other revert\.$/)
  })

  it('an empty week says so; what is still going makes today', () => {
    expect(buildRecap(data(), WED)).toBe('This week: Quiet week so far: nothing closed yet.')
    const text = buildRecap(data({ board: board([item(398, 'Onboarding refactor')]) }), WED)
    expect(text).toMatch(/^Today: Still (working on|busy with) onboarding refactor #398\.$/)
  })

  it('says a day of reviews on its own', () => {
    const script = buildScript(data({ reviews: [review(500, ['2026-12-15T03:00:00Z'])] }), WED)
    expect(script.topics.map((t) => t.label)).toEqual(['Tuesday'])
    expect(sayText(script.topics[0])).toMatch(/^Reviewed 1 PR for (the team|others)\.$/)
  })

  it('folds a long Still going and a long Waiting, keeping every item', () => {
    const going = [1, 2, 3, 4, 5].map((n) => item(n, `Task ${n}`))
    const waiting = [21, 22, 23, 24].map((n) => pr(n, `PR ${n}`, { state: 'open' }))
    const script = buildScript(data({ items: waiting, board: board(going) }), WED)
    const text = scriptText(script)
    expect(text).toContain('task 1 #1, task 2 #2, task 3 #3, and 2 other things.')
    expect(text).toContain('. PR 21 #21, PR 22 #22, PR 23 #23, and 1 other thing wait on a review.')
    const [today] = script.topics
    expect(today.items).toHaveLength(9)
    expect(today.items.slice(5).map((r) => r.kind)).toEqual(['review', 'review', 'review', 'review'])
  })

  it('leaves drafts, approved and changes-requested PRs out of Waiting', () => {
    const open = (n: number, over: Partial<WorkItem['pulls'][number]>) => {
      const p = pr(n, `PR ${n}`, { state: 'open' })
      return { ...p, pulls: [{ ...p.pulls[0], ...over }] }
    }
    const script = buildScript(data({
      items: [open(1, { isDraft: true }), open(2, { reviewDecision: 'approved' }), open(3, { reviewDecision: 'changes_requested' }),
        open(4, { reviewDecision: null })],
    }), WED)
    expect(script.topics[0].items.filter((r) => r.kind === 'review').map((r) => r.number)).toEqual([4])
  })

  it('on a weekend covers the week just ended, up to now', () => {
    const sat = new Date('2026-12-19T10:00:00+07:00')
    const script = buildScript(data({
      items: [closed(1, 'Monday', '2026-12-14T02:00:00Z'), closed(2, 'Saturday', '2026-12-19T02:00:00Z'),
        closed(3, 'Later today', '2026-12-19T05:00:00Z')],
    }), sat)
    expect(script.counts.done).toBe(2)
    expect(scriptText(script)).not.toContain('#3')
  })

  it('crosses a month and a year turn', () => {
    const fri = new Date('2027-01-01T18:00:00+07:00')
    const script = buildScript(data({
      items: [closed(1, 'December', '2026-12-28T02:00:00Z'), closed(2, 'New year', '2027-01-01T02:00:00Z'),
        closed(3, 'Week before', '2026-12-27T02:00:00Z')],
    }), fri)
    expect(script.counts.done).toBe(2)
    expect(script.monday).toBe('2026-12-28')
  })

  it('gives the same script for the same data, and plain text with #n references only', () => {
    const d = data({
      items: [bug(1, 'Crash', '2026-12-14T02:00:00Z'), closed(2, 'Screen', '2026-12-14T03:00:00Z')],
      reviews: [review(9, ['2026-12-15T01:00:00Z'])],
    })
    const text = buildRecap(d, WED)
    expect(buildRecap(d, new Date('2026-12-17T10:00:00+07:00'))).toBe(text)
    expect(buildRecap(structuredClone(d), WED)).toBe(text)
    expect(text).not.toMatch(/https?:|[*_`[\]]/)
  })

  it('varies its words from one week to another, deterministically', () => {
    const texts = new Set<string>()
    for (let week = 0; week < 8; week += 1) {
      const now = new Date(Date.parse('2026-12-16T15:00:00+07:00') + week * 7 * 86_400_000)
      const closedAt = new Date(now.getTime() - 3_600_000).toISOString()
      texts.add(buildRecap(data({ items: [closed(1, 'Screen', closedAt), closed(2, 'Docs', closedAt)] }), now))
    }
    expect(texts.size).toBeGreaterThan(1)
  })
})
