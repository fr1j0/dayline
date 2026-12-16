import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Board, Card, Lane, RowKind, Signal, WorkItem } from '../../domain/types'
import { writeBrief } from '../../rules/brief'
import { browseBounds } from '../../rules/browse'
import { YourDay, YourDayMessage } from './YourDay'
import type { RefreshControl } from '../Footer'

// Invented data. Wednesday 16 December 2026, 11:36 in the test zone (+07:00).
const now = new Date('2026-12-16T04:36:00Z')

const PROJECTS = [
  { id: 'P_app', title: 'Acme App', colorIndex: 0 },
  { id: 'P_ds', title: 'Design system', colorIndex: 1 },
  { id: 'P_plat', title: 'Platform', colorIndex: 2 },
]

let seq = 0
function card(
  row: RowKind, lane: Lane, number: number, title: string, project: number | null,
  over: { signal?: Signal | null; isBug?: boolean; priority?: string } = {},
): Card {
  const p = project === null ? null : PROJECTS[project]
  const item: WorkItem = {
    id: `I_${number}_${seq++}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: lane === 'done' ? 'closed' : 'open',
    closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [],
    reasons: ['assigned'],
    projectValues: p ? [{
      projectId: p.id, updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
      targetDate: null, priority: over.priority ?? null,
    }] : [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
  }
  return {
    key: item.id, item, row, lane, isBug: over.isBug ?? row === 'bugs', project: p, alsoIn: 0,
    signal: over.signal ?? null, parent: null,
  }
}

const sig = (kind: Signal['kind'], text: string, tone: Signal['tone']): Signal => ({ kind, text, tone })
const empty = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })

function makeBoard(cards: Card[]): Board {
  const cells: Board['cells'] = { bugs: empty(), work: empty(), reviews: empty() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 2, generatedAt: now.toISOString(),
  }
}

const board = makeBoard([
  // Next: five cards, listed out of urgency order on purpose.
  card('work', 'next', 401, 'Plain task', 0),
  card('reviews', 'next', 383, 'Review the seed script', 2, { signal: sig('from', 'From sam-lee', 'review') }),
  card('bugs', 'next', 412, 'Export button stays disabled', 0, { priority: 'High' }),
  card('work', 'next', 398, 'Onboarding copy', 0, { signal: sig('overdue', 'Overdue 1 day', 'bad') }),
  card('work', 'next', 405, 'Invite screen', 1, { signal: sig('due_soon', 'Due Friday', 'warn') }),
  // Doing: three cards.
  card('work', 'progress', 310, 'TextField', 1, { signal: sig('checks_failing', 'Checks failing', 'bad') }),
  card('work', 'progress', 318, 'Page layouts', 1),
  card('bugs', 'progress', 418, 'Date picker month', 0),
  // Done: four cards.
  card('work', 'done', 350, 'Empty state copy', 0),
  card('work', 'done', 359, 'Top bar spec', 1),
  card('bugs', 'done', 340, 'Swipe gets stuck', 0),
  card('reviews', 'done', 362, 'Pricing copy', 0),
])

const refresh: RefreshControl = { phase: 'idle', failures: 0, refused: 0, run: () => {}, paused: null }
const props = (over: Partial<Parameters<typeof YourDay>[0]> = {}) => ({
  board, onOpen: () => {}, onOpenSettings: () => {}, onQuit: () => {}, now, refresh,
  ...over,
})

const lane = (name: string) => screen.getByRole('region', { name })
const titles = (name: string) => within(lane(name)).queryAllByRole('button').map((b) => b.textContent)

describe('YourDay', () => {
  it('greets with the hello and the name it is given', () => {
    render(<YourDay {...props()} greeting={<span>Hola Rowan</span>} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Hola Rowan$/)
  })

  it('shows the heading and the weekdays, with today marked', () => {
    render(<YourDay {...props()} />)
    expect(screen.getByRole('heading', { level: 1 }).querySelector('.hello')).toHaveAttribute('aria-label', expect.stringMatching(/: hello$/))
    const days = within(screen.getByRole('list', { name: 'This week' })).getAllByRole('button')
    expect(days.map((d) => d.textContent)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr'])
    expect(days.map((d) => d.getAttribute('title'))).toEqual([
      'Monday 14 December', 'Tuesday 15 December', 'Wednesday 16 December', 'Thursday 17 December', 'Friday 18 December',
    ])
    expect(days[2]).toHaveAttribute('aria-current', 'date')
    expect(days.filter((d) => d.hasAttribute('aria-current'))).toHaveLength(1)
    expect(days[0]).toHaveClass('past')
    expect(days[3]).toHaveClass('future')
    expect(days[2]).toHaveClass('now')
  })

  it('marks the local weekday during a sprint', () => {
    const sprint: Board = {
      ...board, mode: { kind: 'sprint', title: 'Sprint 12', start: '2026-12-07', end: '2026-12-18', daysLeft: 2 },
    }
    render(<YourDay {...props({ board: sprint })} />)
    const days = within(screen.getByRole('list', { name: 'This week' })).getAllByRole('button')
    expect(days[2]).toHaveAttribute('aria-current', 'date')
  })

  it('makes the chips choose a day, the shown one pressed', () => {
    const onSelect = vi.fn()
    const bounds = browseBounds(board.mode, now)
    const { rerender } = render(<YourDay {...props({ browse: { day: null, bounds, loading: false, onSelect } })} />)
    const days = () => within(screen.getByRole('list', { name: 'This week' })).getAllByRole('button')
    expect(days().map((d) => d.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false'])
    fireEvent.click(screen.getByRole('button', { name: 'Show Tuesday 15 December' }))
    expect(onSelect).toHaveBeenLastCalledWith('2026-12-15')
    rerender(<YourDay {...props({ browse: { day: '2026-12-15', bounds, loading: false, onSelect } })} />)
    expect(days()[1]).toHaveAttribute('aria-pressed', 'true')
    const bar = screen.getByRole('status')
    expect(bar).toHaveTextContent('Showing Tuesday, 15 December')
    expect(bar).toHaveTextContent('In progress shows how things are now.')
    fireEvent.click(within(bar).getByRole('button', { name: 'Back to today' }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  it('dims the cards the browsed day does not concern, saying why', () => {
    const dimmed: Board = {
      ...board, day: { date: '2026-12-18', kind: 'future' },
      cells: { ...board.cells, work: { ...board.cells.work, next: board.cells.work.next.map((c) => ({ ...c, dim: 'not_due' as const })) } },
    }
    const { container } = render(<YourDay {...props({ board: dimmed })} />)
    expect(container.querySelectorAll('.yd-lane .cd.dim').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /^#398 Onboarding copy.*, not due this day$/ })).toBeInTheDocument()
  })

  it('names the lanes Next, In progress and Done, as the board does, each on its tint with a count', () => {
    const { container } = render(<YourDay {...props()} />)
    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual(['Next', 'In progress', 'Done'])
    expect(headings.map((h) => h.className)).toEqual(['cn', 'cn', 'cn'])
    expect(container.querySelector('.yd-lane .spill')).toBeNull()
    expect(['Next', 'In progress', 'Done'].map((n) => lane(n).className)).toEqual(['yd-lane next', 'yd-lane doing', 'yd-lane done'])
    expect(['Next', 'In progress', 'Done'].map((n) => lane(n).querySelector('.cc')!.textContent)).toEqual(['5', '3', '4'])
  })

  it("uses the board's own card, compact", () => {
    const { container } = render(<YourDay {...props()} />)
    expect(container.querySelectorAll('.yd-lane article.cd.compact')).toHaveLength(9)
    expect(container.querySelector('.yd-card')).toBeNull()
  })

  it('picks at most three cards per lane by urgency and counts the rest', () => {
    render(<YourDay {...props()} />)
    // Overdue, then the bug, then due soon; the review and the plain task are left over.
    expect(titles('Next')).toEqual(['#398 Onboarding copy', '#412 Export button stays disabled', '#405 Invite screen'])
    expect(within(lane('Next')).getByText('+2 more')).toBeInTheDocument()
    // Checks failing first, then the bug, then the rest.
    expect(titles('In progress')).toEqual(['#310 TextField', '#418 Date picker month', '#318 Page layouts'])
    expect(within(lane('In progress')).queryByText(/more$/)).toBeNull()
    expect(titles('Done')).toHaveLength(3)
    expect(within(lane('Done')).getByText('+1 more')).toBeInTheDocument()
  })

  it('ranks a review above a plain task', () => {
    const b = makeBoard([
      card('work', 'next', 1, 'One', 0), card('work', 'next', 2, 'Two', 0), card('work', 'next', 3, 'Three', 0),
      card('reviews', 'next', 4, 'Review', 2, { signal: sig('from', 'From sam-lee', 'review') }),
    ])
    render(<YourDay {...props({ board: b })} />)
    expect(titles('Next')).toEqual(['#4 Review', '#1 One', '#2 Two'])
    expect(within(lane('Next')).getByText('+1 more')).toBeInTheDocument()
  })

  it('says why a card is urgent, never repeating that a bug is a bug', () => {
    render(<YourDay {...props()} />)
    expect(within(lane('Next')).getByText('Overdue 1 day')).toBeInTheDocument()
    expect(within(lane('Next')).getByText('High priority')).toBeInTheDocument()
    expect(within(lane('Next')).getByText('Due Friday')).toBeInTheDocument()
    expect(within(lane('In progress')).getByText('Checks failing')).toBeInTheDocument()
    expect(screen.queryByText(/^Bug/)).toBeNull()
  })

  it('lists each project shown, with its colour mark', () => {
    render(<YourDay {...props()} />)
    const items = within(screen.getByRole('list', { name: 'Projects' })).getAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual(['Acme App', 'Design system'])
    expect(items[0].querySelector('.pm')).toHaveClass('c0')
    expect(items[1].querySelector('.pm')).toHaveClass('c1')
  })

  it('puts a square project mark, and for a bug the bug icon, before the number', () => {
    render(<YourDay {...props()} />)
    const bug = within(lane('Next')).getByRole('button', { name: /#412/ })
    const [mark, icon, number] = [...bug.querySelector('.tc')!.children]
    expect(mark).toHaveClass('pm', 'c0')
    expect(icon.tagName.toLowerCase()).toBe('svg')
    expect(icon).toHaveClass('i-bad')
    expect(number).toHaveTextContent('#412')
    const plain = within(lane('In progress')).getByRole('button', { name: /#318/ })
    expect(plain.querySelector('.tc')!.firstElementChild).toHaveClass('pm', 'c1')
    expect(plain.querySelector('svg')).toBeNull()
  })

  it('shows no lane totals as count tiles', () => {
    const { container } = render(<YourDay {...props()} />)
    expect(container.querySelector('.count-tile')).toBeNull()
  })

  it('opens a card and quits, with no separate window to open', () => {
    const onOpen = vi.fn()
    const onQuit = vi.fn()
    render(<YourDay {...props({ onOpen, onQuit })} />)
    fireEvent.click(within(lane('In progress')).getAllByRole('button')[0])
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/310')
    expect(screen.queryByRole('button', { name: /Open Dayline/ })).not.toBeInTheDocument()
    const quit = screen.getByRole('button', { name: 'Quit Dayline ⌘Q' })
    fireEvent.click(quit)
    expect(onQuit).toHaveBeenCalled()
  })

  it('says Quit Dayline in words, with its shortcut, and no icon to mistake for sign out or close', () => {
    render(<YourDay {...props()} />)
    const quit = screen.getByRole('button', { name: 'Quit Dayline ⌘Q' })
    expect(quit).toHaveClass('yd-quit')
    expect(quit.querySelector('svg')).toBeNull()
    expect(quit.querySelector('kbd')).toHaveTextContent('⌘Q')
  })

  it('shows the window controls it is given in its header', () => {
    render(<YourDay {...props({ controls: <button type="button">Expand</button> })} />)
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Expand' })).toBeInTheDocument()
  })

  it('shows the window controls with a message too', () => {
    render(
      <YourDayMessage onOpenSettings={() => {}} onQuit={() => {}} refresh={refresh} controls={<button type="button">Expand</button>}>
        Loading your work.
      </YourDayMessage>,
    )
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Expand' })).toBeInTheDocument()
  })

  it('opens settings from the gear', () => {
    const onOpenSettings = vi.fn()
    render(<YourDay {...props({ onOpenSettings })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(onOpenSettings).toHaveBeenCalled()
  })

  it('refreshes from a Refresh button in its footer, and no longer says when it updated', () => {
    const run = vi.fn()
    const { container } = render(<YourDay {...props({ refresh: { ...refresh, run } })} />)
    const footer = container.querySelector('.yd-ft')!
    expect(footer).not.toHaveTextContent('Updated')
    fireEvent.click(within(footer as HTMLElement).getByRole('button', { name: 'Refresh' }))
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('leaves Refresh out of the message footer when only signing in again can help', () => {
    render(<YourDayMessage onOpenSettings={() => {}} onQuit={() => {}} refresh={refresh} refreshable={false}>Sign in again.</YourDayMessage>)
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
  })

  it('has the same Refresh in the message footer', () => {
    render(<YourDayMessage onOpenSettings={() => {}} onQuit={() => {}} refresh={refresh}>Loading your work.</YourDayMessage>)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
    expect(screen.queryByText('Not updated yet')).toBeNull()
  })
})

describe('YourDay scrolling', () => {
  it('keeps the header and footer outside the one scroller, which holds the lanes', () => {
    const { container } = render(<YourDay {...props()} />)
    const yd = container.querySelector('.yd')!
    const scroll = yd.querySelector('.yd-scroll')!
    expect(scroll.parentElement).toBe(yd)
    expect(scroll.querySelector('.yd-lanes')).not.toBeNull()
    expect(scroll.querySelector('.yd-h, .yd-ft')).toBeNull()
    expect(yd.firstElementChild).toHaveClass('yd-h')
    expect(yd.lastElementChild).toHaveClass('yd-ft')
  })
})

describe('YourDay brief', () => {
  const brief = writeBrief(board, now)

  it('puts the brief at the top of the list, above the lanes, and only when it has one', () => {
    const { container, rerender } = render(<YourDay {...props({ brief })} />)
    const scroll = container.querySelector('.yd-scroll')!
    expect(scroll.firstElementChild).toHaveClass('bf')
    expect(screen.getByRole('region', { name: 'Brief' })).toHaveTextContent(/^Start with #310 TextField\. .* Then review #383 Review the seed script\./)
    rerender(<YourDay {...props()} />)
    expect(container.querySelector('.bf')).toBeNull()
  })

  it('hides the brief while another day is browsed: it describes today', () => {
    const bounds = browseBounds(board.mode, now)
    const browsed: Board = { ...board, day: { date: '2026-12-15', kind: 'past' } }
    render(<YourDay {...props({ brief, board: browsed, browse: { day: '2026-12-15', bounds, loading: false, onSelect: () => {} } })} />)
    expect(screen.queryByRole('region', { name: 'Brief' })).toBeNull()
  })

  it('tells the app when a reference opens', () => {
    const onBriefOpened = vi.fn()
    render(<YourDay {...props({ brief, onBriefOpened })} />)
    fireEvent.click(within(document.querySelector<HTMLElement>('.bf-text')!).getAllByRole('button')[0])
    expect(onBriefOpened).toHaveBeenCalledTimes(1)
  })

  it('scrolls the list to the lanes from "Everything else"', () => {
    const { container } = render(<YourDay {...props({ brief })} />)
    const scroll = container.querySelector<HTMLElement>('.yd-scroll')!
    const lanes = container.querySelector<HTMLElement>('.yd-lanes')!
    const scrollTo = vi.fn()
    scroll.scrollTo = scrollTo
    scroll.getBoundingClientRect = () => ({ top: 100 } as DOMRect)
    lanes.getBoundingClientRect = () => ({ top: 260 } as DOMRect)
    fireEvent.click(screen.getByRole('button', { name: /^Everything else/ }))
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 160 }))
  })

  it('lets J and K move through the cards below, from a reference, never through the references', () => {
    render(<YourDay {...props({ brief })} />)
    const first = within(document.querySelector<HTMLElement>('.bf-text')!).getAllByRole('button')[0]
    act(() => first.focus())
    fireEvent.keyDown(first, { key: 'j' })
    expect(document.activeElement).toBe(within(lane('Next')).getAllByRole('button')[0])
    fireEvent.keyDown(document.activeElement!, { key: 'k' })
    expect(document.activeElement).toBe(within(lane('Next')).getAllByRole('button')[0])
  })
})
