import type { Board, Card, Lane, ParentSummary, ProjectMeta, Signal, WorkItem } from '../domain/types'

// Invented data for the dev preview. Repos, titles and logins are made up.
export const today = new Date(2026, 11, 16, 9, 30)

function meta(id: string, title: string, colorIndex: number): ProjectMeta {
  return {
    id, number: colorIndex + 1, title, owner: 'acme', url: `https://github.com/orgs/acme/projects/${colorIndex + 1}`,
    colorIndex, statusFields: [], iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null,
    priority: null,
  }
}
export const projects = [meta('P_app', 'Acme App', 0), meta('P_ds', 'Design system', 1), meta('P_plat', 'Platform', 2)]
const tag = (i: number) => ({ id: projects[i].id, title: projects[i].title, colorIndex: i })

function item(number: number, title: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], ...over,
  }
}

function card(
  it: WorkItem, row: Card['row'], lane: Lane, project: Card['project'], signal: Signal | null, over: Partial<Card> = {},
): Card {
  return { key: it.id, item: it, row, lane, isBug: row === 'bugs', project, alsoIn: 0, signal, parent: null, ...over }
}

const merged: Signal = { kind: 'merged', text: 'Merged', tone: 'merged' }

const kids: [number, string, Lane, boolean, boolean][] = [
  [310, 'TextField', 'progress', true, true],
  [318, 'Page layouts', 'progress', true, false],
  [319, 'Dialog and sheet', 'progress', true, false],
  [311, 'Select menu', 'next', true, false],
  [312, 'Search field', 'next', true, false],
  [313, 'Checkbox group', 'next', true, false],
  [314, 'Radio group', 'next', false, false],
  [315, 'Toggle switch', 'next', true, false],
  [316, 'Slider', 'next', true, false],
  [317, 'Date field', 'next', true, false],
  [320, 'Stepper', 'next', true, false],
  [321, 'Tooltip', 'next', true, false],
  [308, 'Button', 'done', true, false],
  [309, 'Icon button', 'done', true, false],
]
const parent: ParentSummary = {
  done: 2, progress: 3, next: 9, total: 14, bugCount: 0, unfetched: 0,
  children: kids.map(([n, title, lane, mine, checksFailing]) => ({
    item: item(n, title, { repo: 'acme/ui', url: `https://github.com/acme/ui/issues/${n}` }), lane, mine, checksFailing,
  })),
}

export const board: Board = {
  mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
  needsYou: 3,
  generatedAt: today.toISOString(),
  cells: {
    bugs: {
      next: [card(item(412, 'Export button stays disabled after an error', { issueType: 'Bug' }), 'bugs', 'next', tag(0),
        { kind: 'due_soon', text: 'Due tomorrow', tone: 'warn' })],
      progress: [card(item(418, 'Date picker opens on the wrong month after a time zone change', { issueType: 'Bug' }),
        'bugs', 'progress', tag(0), { kind: 'size', text: 'Size S', tone: 'muted' })],
      done: [card(item(340, 'Swipe action gets stuck halfway', { issueType: 'Bug', state: 'closed' }), 'bugs', 'done',
        tag(0), merged)],
    },
    work: {
      next: [
        card(item(398, 'Onboarding checklist copy'), 'work', 'next', tag(0),
          { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' }),
        card(item(401, 'Invite teammates screen'), 'work', 'next', tag(0),
          { kind: 'due_soon', text: 'Due Friday', tone: 'warn' }, { alsoIn: 1 }),
        card(item(77, 'Write the release checklist', { repo: 'acme/notes' }), 'work', 'next', null,
          { kind: 'size', text: '2 points', tone: 'muted' }),
      ],
      progress: [
        card(item(264, 'Component library: form controls', { repo: 'acme/ui', subIssuesTotal: 14 }), 'work', 'progress',
          tag(1), { kind: 'checks_failing', text: 'Checks failing on #310', tone: 'bad' }, { parent }),
        card(item(427, 'Cache project fields between refreshes', { kind: 'pr', repo: 'acme/api' }), 'work', 'progress',
          tag(2), { kind: 'awaiting_approval', text: 'Waiting on approval', tone: 'muted' }),
      ],
      done: [
        card(item(350, 'Empty state translations', { state: 'closed' }), 'work', 'done', tag(0), merged),
        card(item(359, 'Top bar spec', { state: 'closed', repo: 'acme/ui' }), 'work', 'done', tag(1), merged),
      ],
    },
    reviews: {
      next: [card(item(383, 'Seed data for the staging tests', { kind: 'pr', repo: 'acme/api' }), 'reviews', 'next',
        tag(2), { kind: 'from', text: 'From sam-lee', tone: 'review' })],
      progress: [],
      done: [card(item(362, 'Pricing page copy', { kind: 'pr', state: 'merged' }), 'reviews', 'done', tag(0),
        { kind: 'approved', text: 'Approved', tone: 'ok' })],
    },
  },
}
