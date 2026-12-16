import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Board, Card, Lane, PullSignal, RowKind, WorkItem } from '../../domain/types'
import { SkeletonRows, YourDay, YourDayMessage } from './YourDay'
import type { RefreshControl } from '../Footer'

// Invented data. Wednesday 16 December 2026, 11:36 in the test zone (+07:00).
const now = new Date('2026-12-16T04:36:00Z')

const failing: PullSignal = {
  number: 900, url: 'https://github.com/acme/app/pull/900', state: 'open', isDraft: false, checks: 'fail', reviewDecision: null,
}

function card(row: RowKind, lane: Lane, number: number, title: string, over: {
  due?: string; pulls?: PullSignal[]; kind?: 'issue' | 'pr'
} = {}): Card {
  const item: WorkItem = {
    id: `I_${number}`, kind: over.kind ?? 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: lane === 'done' ? 'closed' : 'open',
    closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'],
    projectValues: [{
      projectId: 'P_app', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
      targetDate: over.due ?? null, priority: null,
    }],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: over.pulls ?? [], people: [],
  }
  return {
    key: item.id, item, row, lane, isBug: row === 'bugs', project: { id: 'P_app', title: 'Acme App', colorIndex: 0 },
    alsoIn: 0, signal: null, parent: null,
  }
}

const empty = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
function boardOf(cards: Card[]): Board {
  const cells: Board['cells'] = { bugs: empty(), work: empty(), reviews: empty() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 0, generatedAt: now.toISOString(),
  }
}

const board = boardOf([
  card('work', 'progress', 584, 'Move the status icon next to the title', { pulls: [failing] }),
  card('reviews', 'next', 436, 'Add retry to the sync worker', { kind: 'pr' }),
  card('bugs', 'next', 420, 'Date picker opens on the wrong month', { due: '2026-12-14' }),
  card('work', 'next', 401, 'Invite teammates screen', { due: '2026-12-16' }),
  card('work', 'progress', 398, 'Keyboard shortcuts for the board', { kind: 'pr' }),
  card('work', 'next', 405, 'Onboarding checklist copy'),
  card('work', 'next', 406, 'Empty state art'),
  card('work', 'next', 407, 'Retry banner wording'),
  card('work', 'done', 350, 'Empty state copy'),
])

const refresh: RefreshControl = { phase: 'idle', failures: 0, refused: 0, run: () => {}, paused: null }
const props = (over: Partial<Parameters<typeof YourDay>[0]> = {}) => ({
  board, onOpen: () => {}, onOpenSettings: () => {}, onOpenBoard: () => {}, now, refresh, ...over,
})

const section = (name: string | RegExp) => screen.getByRole('region', { name })
const rows = (name: string | RegExp) => within(section(name)).getAllByRole('button')
const rowTitles = (name: string | RegExp) => rows(name).map((b) => b.querySelector('.yd-t')?.textContent)
const allRows = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('data-row'))

describe('YourDay', () => {
  it('shows the brand and the expand icon in its header: no greeting, no pin', () => {
    const onOpenBoard = vi.fn()
    render(<YourDay {...props({ onOpenBoard })} />)
    const header = document.querySelector<HTMLElement>('.yd-h')!
    expect(header).toHaveTextContent(/^Dayline$/)
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Keep open' })).toBeNull()
    const expand = within(header).getByRole('button', { name: 'Open the board (E)' })
    expect(expand).toHaveAttribute('title', 'Open the board (E)')
    expect(expand.querySelector('svg')).not.toBeNull()
    fireEvent.click(expand)
    expect(onOpenBoard).toHaveBeenCalledTimes(1)
  })

  it('lists what needs the user, failing first, then reviews, overdue and due today, each with its pill', () => {
    render(<YourDay {...props()} />)
    expect(rowTitles(/^Needs you/)).toEqual([
      'Move the status icon next to the title', 'Add retry to the sync worker', 'Date picker opens on the wrong month',
      'Invite teammates screen',
    ])
    expect(rows(/^Needs you/).map((r) => r.querySelector('.yd-pill')?.textContent)).toEqual(['Failing', 'Review', '2d late', 'Due today'])
    expect(rows(/^Needs you/).map((r) => r.querySelector('.yd-pill')?.className)).toEqual([
      'yd-pill bad', 'yd-pill rv', 'yd-pill due', 'yd-pill due',
    ])
    expect(within(section(/^Needs you/)).getByRole('heading', { level: 2 })).toHaveTextContent('Needs you 4')
  })

  it('counts everything that needs the user in the heading, even past the seven rows shown', () => {
    const urgent = Array.from({ length: 9 }, (_, i) => card('work', 'next', 700 + i, `Failing task ${i}`, { pulls: [failing] }))
    render(<YourDay {...props({ board: boardOf(urgent) })} />)
    expect(within(section(/^Needs you/)).getByRole('heading', { level: 2 })).toHaveTextContent('Needs you 9')
    expect(allRows()).toHaveLength(7)
    expect(document.querySelector('.yd-more')).toHaveTextContent('2 more')
  })

  it('makes the first "needs you" row the start-here row, tinted by its signal', () => {
    render(<YourDay {...props()} />)
    const [first, second] = rows(/^Needs you/)
    expect(first).toHaveClass('yd-row', 'top', 't-bad')
    expect(first).toHaveAttribute('data-anchor', 'yd-top')
    expect(second).not.toHaveClass('top')
    expect(second.className).not.toMatch(/\bt-/)
  })

  it('then "Up next": in progress first, then the top of Next, with no pill, seven rows in all', () => {
    render(<YourDay {...props()} />)
    expect(rowTitles('Up next')).toEqual(['Keyboard shortcuts for the board', 'Onboarding checklist copy', 'Empty state art'])
    expect(section('Up next').querySelector('.yd-pill')).toBeNull()
    expect(allRows()).toHaveLength(7)
  })

  it('marks each row with its type: bug, review, pull request or issue', () => {
    render(<YourDay {...props()} />)
    const type = (title: string) => screen.getByTitle(title).querySelector('.yd-ti')
    expect(type('Date picker opens on the wrong month')).toHaveAccessibleName('Bug')
    expect(type('Add retry to the sync worker')).toHaveAccessibleName('Review')
    expect(type('Keyboard shortcuts for the board')).toHaveAccessibleName('Pull request')
    expect(type('Onboarding checklist copy')).toHaveAccessibleName('Issue')
  })

  it('keeps the number and the open arrow in one slot, so hover swaps them without moving anything', () => {
    render(<YourDay {...props()} />)
    const slot = screen.getByTitle('Onboarding checklist copy').querySelector('.yd-n')!
    expect(slot.children).toHaveLength(2)
    expect(slot.querySelector('.yd-num')).toHaveTextContent('#405')
    expect(slot.querySelector('.yd-go svg')).not.toBeNull()
  })

  it('leaves out Done', () => {
    render(<YourDay {...props()} />)
    expect(screen.queryByText('Empty state copy')).toBeNull()
  })

  it('opens a row on GitHub on click (Enter on a button clicks it)', () => {
    const onOpen = vi.fn()
    render(<YourDay {...props({ onOpen })} />)
    fireEvent.click(screen.getByTitle('Add retry to the sync worker'))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/436')
  })

  it('moves between rows with Down and Up, and with J and K, stopping at the ends', () => {
    render(<YourDay {...props()} />)
    const all = allRows()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(all[0]).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'j' })
    expect(all[1]).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(all[0]).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'k' })
    expect(all[0]).toHaveFocus()
    for (let i = 0; i < 10; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(all[6]).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'k', metaKey: true })
    expect(all[6]).toHaveFocus()
  })

  it('keeps focus on its item when a refresh moves it to "Needs you", else on the row at the same place', () => {
    const calm = boardOf([card('work', 'next', 1, 'First calm'), card('work', 'next', 2, 'Second calm'), card('work', 'next', 3, 'Third calm')])
    const { rerender } = render(<YourDay {...props({ board: calm })} />)
    act(() => screen.getByTitle('Second calm').focus())
    // #2 becomes due today: it moves to "Needs you", a new element.
    const moved = boardOf([card('work', 'next', 1, 'First calm'), card('work', 'next', 2, 'Second calm', { due: '2026-12-16' }),
      card('work', 'next', 3, 'Third calm')])
    rerender(<YourDay {...props({ board: moved })} />)
    expect(screen.getByTitle('Second calm')).toHaveFocus()
    expect(rows(/^Needs you/)[0]).toHaveFocus()
    // #2 is gone: focus goes to the row now first (its place), clamped to the rows there are.
    rerender(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'First calm')]) })} />)
    expect(screen.getByTitle('First calm')).toHaveFocus()
  })

  it('leaves focus the user moved elsewhere alone across a refresh', () => {
    const { rerender } = render(<YourDay {...props()} />)
    act(() => allRows()[1].focus())
    act(() => screen.getByRole('button', { name: 'Settings' }).focus())
    rerender(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'Calm task')]) })} />)
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus()
  })

  it('starts from the last row with Up when none is focused', () => {
    render(<YourDay {...props()} />)
    fireEvent.keyDown(document.body, { key: 'k' })
    expect(allRows().slice(-1)[0]).toHaveFocus()
  })

  it('has Refresh and Settings on the left, and how many more on the right, which opens the board', () => {
    const onOpenSettings = vi.fn()
    const onOpenBoard = vi.fn()
    const run = vi.fn()
    render(<YourDay {...props({ onOpenSettings, onOpenBoard, refresh: { ...refresh, run } })} />)
    const footer = document.querySelector<HTMLElement>('footer.yd-ft')!
    const buttons = within(footer).getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.querySelector('.rf-in')?.textContent ?? b.textContent))
      .toEqual(['Refresh', 'Settings', '1 more'])
    expect(buttons[2]).toHaveClass('yd-more')
    expect(buttons[2]).toHaveAttribute('title', 'Open the board')
    for (const b of buttons) fireEvent.click(b)
    expect(run).toHaveBeenCalledTimes(1)
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
    expect(onOpenBoard).toHaveBeenCalledTimes(1)
    // No Quit: ⌘Q and the settings menu do that.
    expect(within(footer).queryByText(/Quit/)).toBeNull()
  })

  it('leaves the count out when every open item shows', () => {
    render(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'Only one')]) })} />)
    expect(document.querySelector('.yd-more')).toBeNull()
  })

  it('leaves "Needs you" out when nothing needs the user', () => {
    render(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'Calm task')]) })} />)
    expect(screen.queryByRole('region', { name: /^Needs you/ })).toBeNull()
    expect(rowTitles('Up next')).toEqual(['Calm task'])
  })

  it('says so when nothing is open, with the board still a click away', () => {
    render(<YourDay {...props({ board: boardOf([card('work', 'done', 1, 'Finished')]) })} />)
    expect(screen.getByText('Nothing open. Enjoy the quiet.')).toBeInTheDocument()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
    expect(document.querySelector('.yd-more')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open the board (E)' })).toBeInTheDocument()
  })

  it('puts an offline or rate-limit notice on one line above the rows', () => {
    const { rerender } = render(<YourDay {...props({ notice: { kind: 'offline', since: '2026-12-16T04:00:00Z' } })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Offline, showing data from 11:00')
    rerender(<YourDay {...props({ notice: { kind: 'rate_limited', until: '2026-12-16T05:00:00Z' } })} />)
    expect(screen.getByRole('status')).toHaveTextContent(/rate limit/i)
    const notice = document.querySelector('.yd-notice')!
    expect(notice.compareDocumentPosition(document.querySelector('.yd-scroll')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('YourDay notices that need an action', () => {
  it.each([
    ['auth', { kind: 'auth' as const }],
    ['scope', { kind: 'scope' as const, missing: ['read:project'] }],
  ])('offers Sign in on the %s notice line', (_, notice) => {
    const onSignIn = vi.fn()
    render(<YourDay {...props({ notice, onSignIn })} />)
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Sign in' }))
    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it('offers nothing on an offline or rate-limit line', () => {
    render(<YourDay {...props({ notice: { kind: 'offline', since: '2026-12-16T04:00:00Z' }, onSignIn: () => {} })} />)
    expect(within(screen.getByRole('status')).queryByRole('button')).toBeNull()
  })

  it('says so when signing in again failed', () => {
    render(<YourDay {...props({ notice: { kind: 'auth' }, onSignIn: () => {}, signInError: 'Could not sign out. Try again.' })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out. Try again.')
  })
})

describe('YourDayMessage', () => {
  const footer = { refresh, onOpenSettings: () => {}, onOpenBoard: () => {} }

  it('shows two or three loading rows as one status, with the footer', () => {
    const { container } = render(<YourDayMessage {...footer} plain><SkeletonRows /></YourDayMessage>)
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    expect(container.querySelectorAll('.sk-row').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('.sk-row').length).toBeLessThanOrEqual(3)
    expect(screen.getByRole('button', { name: 'Open the board (E)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })

  it('leaves Refresh out when a refresh cannot help', () => {
    render(<YourDayMessage {...footer} refreshable={false}>GitHub refused the token.</YourDayMessage>)
    expect(screen.getByText('GitHub refused the token.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  })
})
