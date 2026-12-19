import { markDay } from '../rules/browse'
import type {
  Board, BoardDay, Card, Lane, ParentSummary, Person, ProjectMeta, ProjectValues, PullSignal, ReviewItem, Signal, WorkItem,
} from '../domain/types'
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
function marked(cells: Board['cells']): Board['cells'] {
  return Object.fromEntries(ROW_KINDS.map((row) => [row, {
    next: markDay(cells[row].next), progress: markDay(cells[row].progress), done: markDay(cells[row].done),
  }])) as Board['cells']
}

/** The fixture board as it shows a past day, holding Tuesday's finishes; today or later is today's board. */
export function boardFor(date: string | null): Board {
  if (date === null || date >= '2026-12-16') return board
  const day: BoardDay = { date }
  const cells = Object.fromEntries(ROW_KINDS.map((row, i) => [row, { ...board.cells[row], done: tuesday[i].done }])) as Board['cells']
  return { ...board, day, cells: marked(cells) }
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
