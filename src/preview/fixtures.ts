import type {
  Board, BoardDay, Card, HistoryIssue, HistoryPull, Lane, MetricsHistory, OpenPull, ParentSummary, Person, ProjectMeta, ProjectValues, PullSignal, ReviewItem, ReviewRequestRecord, Signal, WorkItem, TeamHistory, TeamOpenPull, TeamPull } from '../domain/types'
import type { RecapData } from '../rules/recap'

// Invented data for the dev preview. Repos, titles and logins are made up.
export const today = new Date(2026, 11, 16, 9, 30)

function meta(id: string, title: string, colorIndex: number): ProjectMeta {
  return {
    id, number: colorIndex + 1, title, owner: 'acme', url: `https://github.com/orgs/acme/projects/${colorIndex + 1}`,
    colorIndex,
    // Field names and sprints for the command bar's filter suggestions (status:, sprint:@current, due-date:).
    statusFields: [{ id: `${id}-st`, name: 'Status', options: ['Backlog', 'Ready', 'In progress', 'In review', 'Done'] }],
    // No sprints here: the header and week bar read these as boards without sprints (filterProjects adds them).
    iteration: null,
    size: { fieldName: 'Size', kind: 'tshirt' }, estimateFieldName: null, targetDateFieldName: 'Target date',
    priority: { fieldName: 'Priority', options: ['Urgent', 'High', 'Medium', 'Low'] },
  }
}
export const projects = [meta('P_app', 'Acme App', 0), meta('P_ds', 'Design system', 1), meta('P_plat', 'Platform', 2)]
/** The same projects with a Sprint field, only for the command bar's filters: sprint:@current and its values. */
export const filterProjects: ProjectMeta[] = projects.map((p) => ({ ...p, iteration: { fieldName: 'Sprint', iterations: [
  { id: 'it-13', title: 'Sprint 13', startDate: '2026-11-23', durationDays: 14 },
  { id: 'it-14', title: 'Sprint 14', startDate: '2026-12-07', durationDays: 14 },
  { id: 'it-15', title: 'Sprint 15', startDate: '2026-12-21', durationDays: 14 },
] } }))
const tag = (i: number) => ({ id: projects[i].id, title: projects[i].title, colorIndex: i })

// Placeholder avatars: the login's initials on a flat colour, drawn as SVG data URIs. Never real photos.
const AVATAR_COLOURS = ['#5B6FD6', '#D9813F', '#2F9C8F', '#8A5BC9', '#C2508A', '#4A8A3F']
function person(login: string): Person {
  const initials = login.split('-').map((w) => w[0].toUpperCase()).join('').slice(0, 2)
  const fill = AVATAR_COLOURS[[...login].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_COLOURS.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">`
    + `<rect width="40" height="40" fill="${fill}"/>`
    + `<text x="20" y="25.5" text-anchor="middle" font-family="-apple-system, Helvetica, sans-serif" font-size="13" font-weight="600" fill="#fff">${initials}</text></svg>`
  return { login, avatarUrl: `data:image/svg+xml,${encodeURIComponent(svg)}` }
}
const who = (...logins: string[]) => logins.map(person)

function item(number: number, title: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: who('jo-park'), ...over,
  }
}

/** One project entry: status option, size, priority, target date. */
function pv(
  project: number, status: string | null, size: string | number | null = null, priority: string | null = null,
  targetDate: string | null = null,
): ProjectValues[] {
  return [{
    projectId: projects[project].id, updatedAt: '2026-12-15T10:00:00Z',
    status: status ? { fieldName: 'Status', option: status } : null, iterationId: status && status !== 'Backlog' ? 'it-14' : null, size, estimate: null,
    targetDate, priority,
  }]
}

function pr(number: number, checks: PullSignal['checks'], state: PullSignal['state'] = 'open'): PullSignal[] {
  return [{
    number, url: `https://github.com/acme/ui/pull/${number}`, state, isDraft: false, checks, reviewDecision: null,
  }]
}

function card(
  it: WorkItem, row: Card['row'], lane: Lane, project: Card['project'], signal: Signal | null, over: Partial<Card> = {},
): Card {
  return { key: it.id, item: it, row, lane, isBug: row === 'bugs', project, alsoIn: 0, signal, parent: null, ...over }
}

const merged: Signal = { kind: 'merged', text: 'Merged', tone: 'merged' }

const kids: [number, string, Lane, boolean, boolean, Partial<WorkItem>?][] = [
  [310, 'TextField', 'progress', true, true, { projectValues: pv(1, 'In review', 'M', null, '2026-12-18'), pulls: pr(525, 'fail') }],
  [318, 'Page layouts', 'progress', true, false, { projectValues: pv(1, 'In progress', 'L', null, '2026-12-23'), pulls: pr(531, 'pending') }],
  [319, 'Dialog and sheet', 'progress', true, false, { projectValues: pv(1, 'In progress', 'L', null, '2027-01-09') }],
  [311, 'Select menu', 'next', true, false, { projectValues: pv(1, 'Ready', 'M') }],
  [312, 'Search field', 'next', true, false, { projectValues: pv(1, 'Ready', 'S') }],
  [313, 'Checkbox group', 'next', true, false, { projectValues: pv(1, 'Backlog', 'S') }],
  [314, 'Radio group', 'next', false, false, { projectValues: pv(1, 'Backlog', 'S') }],
  [315, 'Toggle switch', 'next', true, false, { projectValues: pv(1, 'Backlog', 'S') }],
  [316, 'Slider', 'next', true, false, { projectValues: pv(1, 'Backlog', 'M') }],
  [317, 'Date field', 'next', true, false, { projectValues: pv(1, 'Backlog', 'L') }],
  [320, 'Stepper', 'next', true, false, { projectValues: pv(1, 'Backlog', 'S') }],
  [321, 'Tooltip', 'next', true, false, { projectValues: pv(1, 'Backlog', 'S') }],
  [308, 'Button', 'done', true, false, { projectValues: pv(1, 'Done', 'M'), state: 'closed' }],
  [309, 'Icon button', 'done', true, false, { projectValues: pv(1, 'Done', 'S'), state: 'closed' }],
]
const parent: ParentSummary = {
  done: 2, progress: 3, next: 9, total: 14, bugCount: 0, unfetched: 0,
  children: kids.map(([n, title, lane, mine, checksFailing, over]) => ({
    item: item(n, title, { repo: 'acme/ui', url: `https://github.com/acme/ui/issues/${n}`, ...over }), lane, mine,
    checksFailing, targetDate: over?.projectValues?.[0]?.targetDate ?? null,
  })),
}

export const board: Board = {
  mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
  needsYou: 3,
  generatedAt: today.toISOString(),
  cells: {
    bugs: {
      next: [card(item(412, 'Export button stays disabled after an error', {
        issueType: 'Bug', projectValues: pv(0, 'Ready', 'M', 'High', '2026-12-17'), people: who('jo-park', 'ria-ng'),
      }), 'bugs', 'next', tag(0),
        { kind: 'due_soon', text: 'Due tomorrow', tone: 'warn' })],
      progress: [card(item(418, 'Date picker opens on the wrong month after a time zone change', {
        issueType: 'Bug', projectValues: pv(0, 'In progress', 'S', 'High', '2026-12-19'),
      }),
        'bugs', 'progress', tag(0), { kind: 'size', text: 'Size S', tone: 'muted' })],
      done: [card(item(340, 'Swipe action gets stuck halfway', {
        issueType: 'Bug', state: 'closed', projectValues: pv(0, 'Done', 'S', 'High', '2026-12-11'),
      }), 'bugs', 'done',
        tag(0), merged)],
    },
    work: {
      next: [
        card(item(398, 'Onboarding checklist copy', { projectValues: pv(0, 'Ready', 'S', 'Medium', '2026-12-15') }), 'work', 'next', tag(0),
          { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' }),
        card(item(401, 'Invite teammates screen', {
          projectValues: pv(0, 'Backlog', 'M', 'Medium', '2026-12-18'), people: who('jo-park', 'tom-ek', 'ada-vo'),
        }), 'work', 'next', tag(0),
          { kind: 'due_soon', text: 'Due Friday', tone: 'warn' }, { alsoIn: 1 }),
        card(item(77, 'Write the release checklist', { repo: 'acme/notes' }), 'work', 'next', null,
          { kind: 'size', text: '2 points', tone: 'muted' }),
      ],
      progress: [
        card(item(264, 'Component library: form controls', {
          repo: 'acme/ui', subIssuesTotal: 14, projectValues: pv(1, 'In progress', 'XL', null, '2027-01-29'),
          people: who('jo-park', 'ria-ng', 'tom-ek', 'sam-lee', 'ada-vo'),
        }), 'work', 'progress',
          tag(1), { kind: 'checks_failing', text: 'Checks failing on #310', tone: 'bad' }, { parent }),
        card(item(427, 'Cache project fields between refreshes', {
          kind: 'pr', repo: 'acme/api', projectValues: pv(2, 'In review', 3, 'Low', '2026-12-18'),
        }), 'work', 'progress',
          tag(2), { kind: 'awaiting_approval', text: 'Waiting on approval', tone: 'muted' }),
      ],
      done: [
        card(item(350, 'Empty state translations', { state: 'closed', projectValues: pv(0, 'Done', 'S') }), 'work', 'done', tag(0), merged),
        card(item(359, 'Top bar spec', { state: 'closed', repo: 'acme/ui', projectValues: pv(1, 'Done', 'M') }), 'work', 'done', tag(1), merged),
      ],
    },
    reviews: {
      next: [card(item(383, 'Seed data for the staging tests', { kind: 'pr', repo: 'acme/api', people: who('sam-lee') }), 'reviews', 'next',
        tag(2), { kind: 'from', text: 'From sam-lee', tone: 'review' })],
      progress: [],
      done: [card(item(362, 'Pricing page copy', { kind: 'pr', state: 'merged', people: who('ria-ng') }), 'reviews', 'done', tag(0),
        { kind: 'approved', text: 'Approved', tone: 'ok' })],
    },
  },
}

// Browsing another day. Tuesday 15 December's finishes, all invented.
const tuesday: Pick<Board['cells'][keyof Board['cells']], 'done'>[] = [
  {
    done: [card(item(405, 'Toast hides behind the keyboard', {
      issueType: 'Bug', state: 'closed', closedAt: '2026-12-15T08:10:00Z', projectValues: pv(0, 'Done', 'S', 'Medium'),
    }), 'bugs', 'done', tag(0), merged)],
  },
  {
    done: [
      card(item(371, 'Retry banner wording', { state: 'closed', closedAt: '2026-12-15T04:20:00Z', projectValues: pv(0, 'Done', 'XS') }),
        'work', 'done', tag(0), null),
      card(item(433, 'Paginate the activity feed', {
        kind: 'pr', state: 'merged', repo: 'acme/api', closedAt: '2026-12-15T10:45:00Z', projectValues: pv(2, 'Done', 2),
        people: who('jo-park', 'tom-ek'),
      }), 'work', 'done', tag(2), merged),
    ],
  },
  {
    done: [card(item(368, 'Rate limiter for search', { kind: 'pr', repo: 'acme/api', people: who('tom-ek') }), 'reviews', 'done',
      tag(2), { kind: 'approved', text: 'Approved', tone: 'ok' })],
  },
]

const ROW_KINDS = ['bugs', 'work', 'reviews'] as const
/** The fixture board as it shows a past day, holding Tuesday's finishes; today or later is today's board. */
export function boardFor(date: string | null): Board {
  if (date === null || date >= '2026-12-16') return board
  const day: BoardDay = { date }
  const cells = Object.fromEntries(ROW_KINDS.map((row, i) => [row, { ...board.cells[row], done: tuesday[i].done }])) as Board['cells']
  return { ...board, day, cells }
}


const REVIEW_TITLES = ['Retry the flaky upload test', 'Bump the date library', 'Trim the settings payload', 'Fix the footer copy',
  'Log slow queries', 'Drop the old feature flag', 'Rename the sync worker']

/**
 * The board after a refresh that landed more work, for the layout guard. 'more': seven more reviews at the foot of
 * each lane, so every count changes (to two digits) while each column's first card stays where it was. 'top': a new
 * bug, shaped like the first one, lands first in Next and pushes the column's cards down. 'needs': a new in-progress
 * bug whose checks fail, which the collapsed dropdown puts first in its In progress column.
 */
export function refreshedBoard(kind: 'more' | 'top' | 'needs' = 'more'): Board {
  if (kind === 'needs') {
    const failing = item(499, 'Sync stops after the laptop sleeps', {
      issueType: 'Bug', pulls: pr(540, 'fail'), projectValues: pv(0, 'In progress', 'S', 'High'),
    })
    const arrived = card(failing, 'bugs', 'progress', tag(0), { kind: 'checks_failing', text: 'Checks failing', tone: 'bad' })
    return { ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, progress: [arrived, ...board.cells.bugs.progress] } } }
  }
  if (kind === 'top') {
    const [first, ...rest] = board.cells.bugs.next
    const url = first.item.url.replace(/\d+$/, '499')
    const arrived: Card = { ...first, key: 'I_499', item: { ...first.item, id: 'I_499', number: 499, url } }
    return { ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, next: [arrived, first, ...rest] } } }
  }
  const more = (lane: Lane, from: number) => REVIEW_TITLES.map((title, i) => card(
    item(from + i, title, { kind: 'pr', repo: 'acme/api', people: who('sam-lee') }), 'reviews', lane, tag(2),
    { kind: 'from', text: 'From sam-lee', tone: 'review' },
  ))
  const { reviews } = board.cells
  return {
    ...board,
    cells: {
      ...board.cells,
      reviews: {
        next: [...reviews.next, ...more('next', 600)], progress: [...reviews.progress, ...more('progress', 620)],
        done: [...reviews.done, ...more('done', 640)],
      },
    },
  }
}

// The week so far for "Copy week" (Monday 14 to Wednesday 16 December), all invented: closed issues and merged pulls
// of mine, reviews, and an open pull of mine waiting on review. Today's board says what is still going.
const weekItems: WorkItem[] = [
  item(405, 'fix: Toast hides behind the keyboard', {
    issueType: 'Bug', state: 'closed', closedReason: 'completed', closedAt: '2026-12-15T08:10:00Z', projectValues: pv(0, 'Done', 'S'),
  }),
  item(340, 'Swipe action gets stuck halfway', {
    issueType: 'Bug', state: 'closed', closedReason: 'completed', closedAt: '2026-12-14T03:00:00Z', projectValues: pv(0, 'Done', 'S'),
  }),
  item(371, 'Retry banner wording (APP-118)', {
    state: 'closed', closedReason: 'completed', closedAt: '2026-12-15T04:20:00Z', projectValues: pv(0, 'Done', 'XS'),
  }),
  item(350, 'Empty state translations.', {
    state: 'closed', closedReason: 'completed', closedAt: '2026-12-16T01:30:00Z', projectValues: pv(0, 'Done', 'S'),
  }),
  item(352, 'feat(funding): New funding screen', {
    issueType: 'Feature', state: 'closed', closedReason: 'completed', closedAt: '2026-12-16T02:00:00Z', projectValues: pv(0, 'Done', 'L'),
  }),
  item(359, 'Top bar spec', {
    state: 'closed', closedReason: 'completed', closedAt: '2026-12-14T09:00:00Z', repo: 'acme/ui', projectValues: pv(1, 'Done', 'M'),
  }),
  item(433, 'Paginate the activity feed', {
    kind: 'pr', state: 'merged', repo: 'acme/api', reasons: ['created'], closedAt: '2026-12-15T10:45:00Z', projectValues: pv(2, 'Done', 2),
    pulls: [{ number: 433, url: 'https://github.com/acme/api/pull/433', state: 'merged', isDraft: false, checks: 'pass', reviewDecision: 'approved' }],
  }),
  item(427, 'Cache project fields between refreshes', {
    kind: 'pr', repo: 'acme/api', reasons: ['created'], projectValues: pv(2, 'In review', 3),
    pulls: [{ number: 427, url: 'https://github.com/acme/api/pull/427', state: 'open', isDraft: false, checks: 'pass', reviewDecision: 'review_required' }],
  }),
]
const weekReview = (number: number, title: string, dates: string[]): ReviewItem => ({
  pr: item(number, title, { kind: 'pr', repo: 'acme/api', reasons: ['review'], people: who('sam-lee') }),
  reviewState: 'submitted', requestedBy: 'sam-lee', submittedAt: dates[dates.length - 1], submittedDates: dates,
})
export const weekData: RecapData = {
  items: weekItems,
  reviews: [
    weekReview(368, 'Rate limiter for search', ['2026-12-14T06:00:00Z', '2026-12-15T02:00:00Z']),
    weekReview(362, 'Pricing page copy', ['2026-12-15T07:00:00Z']),
    weekReview(383, 'Seed data for the staging tests', ['2026-12-16T01:00:00Z']),
  ],
  projects,
  board,
}

// Metrics' history for the preview, all invented. Wednesday 16 December 09:30; this week began Monday the 14th.
/** A local time on a day of December 2026 (or November, below the 1st), as an ISO string. */
const at = (day: number, hour: number, minute = 0, month = 11) => new Date(2026, month, day, hour, minute).toISOString()
const hoursAgo = (h: number) => new Date(today.getTime() - h * 3_600_000).toISOString()
const pullUrl = (repo: string, n: number) => `https://github.com/${repo}/pull/${n}`
const mergedPull = (repo: string, number: number, title: string, mergedAt: string, cycleHours: number): HistoryPull => ({
  url: pullUrl(repo, number), repo, number, title, mergedAt, createdAt: new Date(Date.parse(mergedAt) - cycleHours * 3_600_000).toISOString(),
})
const closedIssue = (number: number, closedAt: string, pullUrls: string[] = [], repo = 'acme/app'): HistoryIssue => ({
  url: `https://github.com/${repo}/issues/${number}`, closedAt, closedReason: 'completed', pullUrls,
})

// The four weeks before this one: 3, 5, 4 and 4 pull requests and an issue each, all by Wednesday morning, so the
// same point of each week holds what the whole week does. Their cycle times have a median of 2d 1h.
const EARLIER_CYCLE_HOURS = [44, 26, 72, 48, 100, 36, 54, 20, 120, 50, 40, 84, 30, 66, 46, 60]
const EARLIER_PULLS = [3, 5, 4, 4]
const earlierWeek = (w: number) => {
  const monday = 16 + 7 * w
  const first = EARLIER_PULLS.slice(0, w).reduce((n, c) => n + c, 0)
  const slots = [[0, 10], [0, 15], [1, 11], [1, 16], [2, 8]]
  const pulls = Array.from({ length: EARLIER_PULLS[w] }, (_, k) => mergedPull(
    'acme/app', 300 + w * 10 + k, `Earlier change ${first + k + 1}`,
    at(monday + slots[k][0], slots[k][1], 0, 10), EARLIER_CYCLE_HOURS[first + k],
  ))
  return { pulls, issue: closedIssue(200 + w, at(monday + 1, 14, 0, 10)) }
}
const earlier = [0, 1, 2, 3].map(earlierWeek)

// Review requests: the earlier weeks' answered ones (turnarounds with a median of 5h 40m, the slowest 10h), then this week's, three still waiting.
const EARLIER_TURNAROUND_MIN = [120, 200, 260, 320, 360, 420, 480, 600]
const request = (number: number, title: string, author: string, requestedAt: string, reviewedAt: string | null, ...teams: string[]): ReviewRequestRecord => ({
  url: pullUrl('acme/api', number), repo: 'acme/api', number, title, author, requestedAt, reviewedAt, byName: teams.length === 0, teams,
})
const earlierRequests = EARLIER_TURNAROUND_MIN.map((min, k) => {
  const asked = new Date(2026, 10, 17 + 7 * (k % 4), 9 + (k >> 2)).getTime()
  return request(330 + k, `Earlier review ${k + 1}`, 'ria-ng', new Date(asked).toISOString(), new Date(asked + min * 60_000).toISOString())
})

const thisWeekPulls = [
  mergedPull('acme/api', 433, 'Paginate the activity feed', at(15, 10, 45), 6),
  mergedPull('jo-park/recipes', 428, 'Retry banner on a failed refresh', at(16, 8, 0), 28),
  mergedPull('acme/ui', 424, 'Focus ring on the new TextField', at(15, 12, 0), 74),
]

export const previewHistory: MetricsHistory = {
  since: at(9, 0, 0, 10), fetchedAt: at(16, 9, 12),
  merged: [...earlier.flatMap((e) => e.pulls), ...thisWeekPulls],
  closedIssues: [
    ...earlier.map((e) => e.issue),
    closedIssue(405, at(15, 10, 10), [thisWeekPulls[2].url]), closedIssue(340, at(14, 11, 0)), closedIssue(371, at(15, 6, 20)),
    closedIssue(350, at(16, 3, 30), [], 'jo-park/recipes'), closedIssue(352, at(16, 4, 0)),
  ],
  requests: [
    ...earlierRequests,
    request(362, 'Pricing page copy', 'sam-lee', at(14, 9, 40), at(14, 11, 5)),
    request(366, 'Invoice export', 'ria-ng', at(15, 10, 12), at(15, 13, 22), 'acme/platform'),
    request(371, 'Drop legacy auth', 'tom-ek', at(15, 16, 30), at(16, 9, 15), 'acme/platform', 'acme/web-owners'),
    request(374, 'Webhook retries', 'sam-lee', hoursAgo(2), null),
    request(368, 'Seat limits per plan', 'tom-ek', at(15, 10, 0), null, 'acme/platform'), request(365, 'Rate cards by region', 'ria-ng', at(11, 10, 0), null),
  ],
  openPulls: [
    {
      url: pullUrl('acme/api', 418), repo: 'acme/api', number: 418, title: 'Retry board fetch on 502', createdAt: hoursAgo(51),
      additions: 142, deletions: 38, isDraft: false, checks: 'pass', reviewDecision: 'review_required', requestedReviewers: ['sam-lee'],
    },
    {
      url: pullUrl('acme/app', 421), repo: 'acme/app', number: 421, title: 'Cache project metadata between refreshes', createdAt: hoursAgo(5),
      additions: 61, deletions: 12, isDraft: false, checks: 'fail', reviewDecision: null, requestedReviewers: [],
    },
    {
      url: pullUrl('acme/ui', 409), repo: 'acme/ui', number: 409, title: 'Split settings into sections', createdAt: hoursAgo(97),
      additions: 388, deletions: 240, isDraft: false, checks: 'pass', reviewDecision: 'changes_requested', requestedReviewers: ['tom-ek'],
    },
  ],
  truncated: { merged: false, issues: false, requests: false, waiting: false, open: false },
}

/** ?history=empty: a history with nothing in it. */
export const emptyHistory: MetricsHistory = {
  ...previewHistory, merged: [], closedIssues: [], requests: [], openPulls: [],
}
/** ?history=cut: the merged list stopped at the page cap. */
export const cutHistory: MetricsHistory = { ...previewHistory, truncated: { merged: true, issues: false, requests: false, waiting: false, open: false } }

/** The week's items with more of yours open, for Metrics' work in progress and age chart: 4 open, one stale (12 days). */
export const metricsItems: WorkItem[] = [
  ...weekData.items,
  item(441, 'Rebuild Select on the new tokens', { kind: 'pr', repo: 'acme/ui', reasons: ['created'], updatedAt: '2026-12-14T09:00:00Z' }),
  item(437, 'Date picker keyboard support', { updatedAt: '2026-12-12T09:00:00Z' }),
  item(380, 'Audit empty states across the app', { repo: 'jo-park/dotfiles', updatedAt: '2026-12-04T09:00:00Z' }),
]

// ?history=busy: weeks of very different sizes, nothing done yet this week, long lists. Every number and name is invented.
/** The same invented fractions on every load. */
const fractions = (seed: number) => {
  let n = seed
  return () => { n = (n * 48271) % 2147483647; return n / 2147483647 }
}
const BUSY_WEEKS = [{ pulls: 72, issues: 0 }, { pulls: 6, issues: 3 }, { pulls: 14, issues: 0 }, { pulls: 136, issues: 7 }]
const busyWeek = (w: number) => {
  const next = fractions(67 + w)
  const monday = 16 + 7 * w
  // Up to Friday evening; a cycle from a minute to a couple of weeks, most of them under a day.
  const some = () => at(monday + Math.floor(next() * 5), 9 + Math.floor(next() * 9), Math.floor(next() * 60), 10)
  return {
    pulls: Array.from({ length: BUSY_WEEKS[w].pulls }, (_, k) => mergedPull(
      // Someone's own repositories stand next to the company's.
      k % 9 === 4 ? 'jo-park/recipes' : 'acme/app', 1000 + w * 200 + k, `Busy change ${k + 1}`, some(), Math.exp(((next() + next() + next()) / 3) * 11.5 - 5.5),
    )),
    issues: Array.from({ length: BUSY_WEEKS[w].issues }, (_, k) => closedIssue(2000 + w * 200 + k, some())),
  }
}
const busyWeeks = BUSY_WEEKS.map((_, w) => busyWeek(w))

const busyOpen = (
  repo: string, number: number, title: string, ageHours: number, size: [added: number, deleted: number], over: Partial<OpenPull> = {},
): OpenPull => ({
  url: pullUrl(repo, number), repo, number, title, createdAt: hoursAgo(ageHours),
  additions: size[0], deletions: size[1], isDraft: false, checks: 'pass', reviewDecision: null, requestedReviewers: [], ...over,
})

const ASKED_TITLES = ['Pricing page copy', 'Invoice export', 'Webhook retries', 'Tidy the retry budget', 'Cache the exchange rates for an hour, and say when they were read', 'Bump the linter']
const REVIEW_AUTHORS = ['ria-ng', 'sam-lee', 'tom-ek', 'maximiliana-featherstone', 'jo-park']
/** Requests still waiting, each asked of one of these teams, some of two; the first teams have the most. */
const askedOfTeams = (count: number, teams: string[]) => {
  const next = fractions(29)
  return Array.from({ length: count }, (_, k) => {
    const team = Math.floor(next() ** 1.6 * teams.length)
    const also = k % 6 === 5 && team + 1 < teams.length ? [teams[team + 1]] : []
    return request(700 + k, ASKED_TITLES[k % ASKED_TITLES.length], REVIEW_AUTHORS[k % REVIEW_AUTHORS.length], hoursAgo(0.5 + k * 3.7 * (1 + next())), null, teams[team], ...also)
  })
}

export const busyHistory: MetricsHistory = {
  ...previewHistory,
  merged: busyWeeks.flatMap((w) => w.pulls), closedIssues: busyWeeks.flatMap((w) => w.issues),
  requests: [
    ...earlierRequests,
    request(612, 'Retry the export when the queue is full, and say so in the log', 'maximiliana-featherstone', hoursAgo(430), null),
    request(655, 'Move the session store out of the web process', 'tom-ek', hoursAgo(47), null),
    request(664, 'Drop legacy auth', 'tom-ek', hoursAgo(5), null),
    ...askedOfTeams(37, ['acme/platform', 'acme/web-owners', 'acme/checkout-and-payments-reviewers']),
  ],
  openPulls: [
    busyOpen('acme/storefront', 286, 'Swap the image loader on product pages', 1518, [94, 37], { checks: 'fail' }),
    busyOpen('acme/build-pipeline-shared-templates', 5218, 'Split the release workflow into one job per package, with a cache for each', 3183, [14208, 11976], { checks: 'fail' }),
    busyOpen('acme-labs/docs-site', 874, 'Show the reading time above each article, and keep it out of the printed page', 628, [318, 127], {
      reviewDecision: 'review_required', requestedReviewers: ['maximiliana-featherstone', 'ria-ng', 'tom-ek'],
    }),
    busyOpen('acme/api', 733, 'Cursor pagination for the activity feed', 74, [212, 48], { reviewDecision: 'changes_requested' }),
    busyOpen('acme/ui', 498, 'Select on the new tokens', 70, [388, 240], { requestedReviewers: ['sam-lee'] }),
    busyOpen('acme/api', 741, 'Rate limit the search endpoint', 31, [140, 22], { isDraft: true }),
    busyOpen('acme/app', 1420, 'Cache project metadata between refreshes', 52, [61, 12], { checks: 'pending' }),
    busyOpen('acme/app', 1424, 'Keep the scroll position when the board refreshes', 49, [33, 9], { reviewDecision: 'approved' }),
    busyOpen('acme/app', 1431, 'Split settings into sections', 22, [301, 188], { requestedReviewers: ['ria-ng'] }),
    busyOpen('jo-park/dotfiles', 746, 'Log the request id on every retry', 6, [27, 5]),
    busyOpen('acme/app', 1433, 'Empty state for a new project', 3, [45, 2], { checks: 'none' }),
  ],
}

/** ?history=teams: someone asked through 25 teams, with more waiting than is read. */
const TEAM_AREAS = ['platform', 'network', 'storage', 'identity', 'billing']
const TEAM_ROLES = ['owners', 'reviewers', 'on-call', 'tooling', 'docs']
export const teamsHistory: MetricsHistory = {
  ...busyHistory,
  requests: [
    ...earlierRequests, request(690, 'Name the deploy window', 'sam-lee', hoursAgo(3), null),
    ...askedOfTeams(499, TEAM_ROLES.flatMap((role) => TEAM_AREAS.map((area) => `acme/${area}-${role}`))),
  ],
  truncated: { ...busyHistory.truncated, waiting: true },
}

/** The busy account's open work: 34 on you, 9 of them stale. */
export const busyItems: WorkItem[] = ([
  // How many, how long idle in hours, and what: pull requests or issues.
  [5, 5, 'pr'], [3, 40, 'pr'], [4, 50, 'issue'], [13, 110, 'issue'], [3, 220, 'issue'], [3, 1389, 'pr'], [3, 900, 'issue'],
] as const).flatMap(([count, idle, kind], g) => Array.from({ length: count }, (_, k) => item(3000 + g * 50 + k, `Open work ${g + 1}.${k + 1}`, {
  kind, reasons: [kind === 'pr' ? 'created' : 'assigned'], updatedAt: hoursAgo(idle + k),
})))

// Flow's Team view: [reviewer, author, how many]. Someone who reviews little is there too. All invented.
const TEAM_REVIEWS: [string, string, number][] = [
  ['jo-park', 'ana-ruiz', 14], ['ana-ruiz', 'jo-park', 22], ['jo-park', 'sam-lee', 11], ['sam-lee', 'jo-park', 19], ['jo-park', 'cleo-tan', 6],
  ['finn-oy', 'jo-park', 3], ['dev-rao', 'jo-park', 2], ['ana-ruiz', 'sam-lee', 5], ['sam-lee', 'ana-ruiz', 6], ['ana-ruiz', 'cleo-tan', 3],
  ['dev-rao', 'tom-ek', 4], ['cleo-tan', 'dev-rao', 2],
]
const BUSY_TEAM: [string, string, number][] = [
  ...TEAM_REVIEWS, ['jo-park', 'maximiliana-featherstone', 128], ['maximiliana-featherstone', 'jo-park', 104],
  ...Array.from({ length: 6 }, (_, i): [string, string, number] => [`mate-${i + 1}`, 'jo-park', i + 1]),
  ...Array.from({ length: 5 }, (_, i): [string, string, number] => [`mate-${i + 1}`, 'bartholomew-worthington-smythe', i + 1]),
]
export function teamHistory(repo: string, kind: string | null): TeamHistory {
  let number = 600
  const pull = (author: string, by: string | null, discussed = by !== null): TeamPull => {
    number += 1
    return {
      url: pullUrl(repo, number), number, title: `Change ${number}`, author: person(author), mergedAt: hoursAgo(30), discussed,
      reviews: by === null ? [] : [{ by: person(by), at: hoursAgo(40), state: 'approved' }], mergedBy: 'bot', lines: 40,
    }
  }
  const open = (author: string, over: Partial<TeamOpenPull>): TeamOpenPull => (
    { ...pull(author, null), mergedAt: null, isDraft: false, approved: false, pushedAt: hoursAgo(50), asked: [], ...over })
  const asked = (author: string, who: string, hours: number) => open(author, { asked: [{ who: person(who), at: hoursAgo(hours) }] })
  const again = (author: string, who: string, hours: number) => open(author, {
    reviews: [{ by: person(who), at: hoursAgo(hours + 5), state: 'dismissed' }], pushedAt: hoursAgo(hours), discussed: true,
  })
  const reviews = kind === 'busy' ? BUSY_TEAM : TEAM_REVIEWS
  // Usual hours in the time zone of whoever looks: nearby, a few hours behind, and half a day away in the busy team.
  const works = (login: string, from: number, to: number) => ({
    who: person(login), at: Array.from({ length: 10 }, (_, d) => Array.from({ length: to - from }, (_, h) => new Date(2026, 11, 15 - d, from + h, 5).toISOString())).flat(),
  })
  return {
    repo, since: hoursAgo(28 * 24), fetchedAt: at(16, 9, 12), truncated: kind === 'busy',
    activity: kind === 'empty' ? [] : [
      works('jo-park', 9, 18), works('tom-ek', 9, 18), works('dev-rao', 10, 19), works('sam-lee', 12, 21), works('finn-oy', 13, 22), works('cleo-tan', 14, 23), works('ana-ruiz', 15, 24),
      ...(kind === 'busy' ? [works('maximiliana-featherstone', 21, 30), works('mate-1', 8, 17), works('mate-2', 11, 20)] : []),
    ],
    pulls: kind === 'empty' ? [] : [
      ...reviews.flatMap(([by, author, n]) => Array.from({ length: n }, () => pull(author, by))),
      ...Array.from({ length: 31 }, (_, i) => pull(i % 2 ? 'ana-ruiz' : 'jo-park', null)),
      ...([
        ['ana-ruiz', 'Rewrite the export job', 640], ['dev-rao', 'Add the pricing table', 212], ['jo-park', 'Move the date helpers', 180], ['sam-lee', 'Sort invoices by due date', 95],
        ['tom-ek', 'Empty state for reports', 40], ['dev-rao', 'Rename the billing flag', 22], ['ana-ruiz', 'Pin the test database', 12], ['jo-park', 'Bump the build image', 6], ['jo-park', 'Fix a typo in the guide', 1],
        ...(kind === 'busy' ? [['maximiliana-featherstone', 'Split the release workflow into one job per package, with a cache for each of them', 128406] as const] : []),
      ] as const).map(([author, title, lines]): TeamPull => ({ ...pull(author, null), title, lines, mergedBy: 'author' })),
      ...(kind === 'busy' ? [{ ...pull('mate-1', null), mergedBy: 'other' as const }] : []),
    ],
    open: kind === 'empty' ? [] : [
      again('jo-park', 'ana-ruiz', 20), asked('sam-lee', 'jo-park', 3), asked('tom-ek', 'dev-rao', 1), open('jo-park', {}), open('cleo-tan', {}),
      ...(kind === 'busy' ? [asked('jo-park', 'maximiliana-featherstone', 300), again('maximiliana-featherstone', 'jo-park', 2)] : []),
    ],
  }
}
