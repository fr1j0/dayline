import { describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Icon } from '../Icon'
import type { Board, Card, Lane, PullSignal, RowKind, WorkItem } from '../../domain/types'
import { SkeletonColumns, YourDay, YourDayMessage } from './YourDay'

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

/** This week's finished work, as the fetch has it: closed as completed, assigned to me. */
function finished(number: number, title: string, closedAt: string, over: Partial<WorkItem> = {}): WorkItem {
  return { ...card('work', 'done', number, title).item, state: 'closed', closedReason: 'completed', closedAt, ...over }
}
const items: WorkItem[] = [
  finished(340, 'Swipe action gets stuck halfway', '2026-12-14T03:00:00Z'),
  finished(433, 'Paginate the activity feed', '2026-12-15T10:45:00Z', { kind: 'pr', state: 'merged', reasons: ['created'] }),
  finished(410, 'Toast hides behind the keyboard', '2026-12-16T01:30:00Z'),
  finished(371, 'Retry banner wording', '2026-12-15T04:20:00Z'),
  // Closed last week: not this week's.
  finished(300, 'Old work', '2026-12-10T04:20:00Z'),
]

const props = (over: Partial<Parameters<typeof YourDay>[0]> = {}) => ({
  board, items, onOpen: () => {}, onOpenBoard: () => {}, now, ...over,
})

const column = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}`) })
const titles = (name: string) => [...column(name).querySelectorAll('[data-row]')].map((b) => b.querySelector('.yd-t')?.textContent)
const card$ = (title: string) => allCards().find((b) => titleOf(b) === title)!
const allCards = () => [...document.querySelectorAll<HTMLElement>('[data-row]')]
/** A mini card's title, as its text shows it: the card carries no tooltip, as its preview shows the whole title. */
const titleOf = (b: Element) => b.querySelector('.yd-t')?.textContent ?? ''

describe('YourDay header', () => {
  it('shows the brand and the expand icon: no "need you" count, no Refresh, no gear, no pin', () => {
    const onOpenBoard = vi.fn()
    render(<YourDay {...props({ onOpenBoard })} />)
    const header = document.querySelector<HTMLElement>('.yd-h')!
    expect(header.querySelector('.yd-brand')).toHaveTextContent(/^Dayline$/)
    expect(header).not.toHaveTextContent(/need/)
    const buttons = within(header).getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName('Open the board (E)')
    expect(buttons[0]).not.toHaveAttribute('title')
    expect(buttons[0].querySelector('svg')).not.toBeNull()
    fireEvent.click(buttons[0])
    expect(onOpenBoard).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Refresh|Settings|Keep open/ })).toBeNull()
    expect(document.querySelector('footer')).toBeNull()
  })

  it('carries the refresh line under the header, quiet by default, streaking while a fetch runs', () => {
    const { rerender } = render(<YourDay {...props()} />)
    const line = () => document.querySelector('.yd-h > .rf-line')!
    expect(line()).toHaveClass('idle')
    expect(line()).toHaveAttribute('aria-hidden', 'true')
    rerender(<YourDay {...props({ line: 'busy' })} />)
    expect(line()).toHaveClass('busy')
    rerender(<YourDay {...props({ line: 'done' })} />)
    expect(line()).toHaveClass('done')
  })
})

describe('YourDay columns', () => {
  it("opens a card's issue from its number, without its preview", () => {
    const onOpen = vi.fn()
    render(<YourDay {...props({ onOpen })} />)
    const first = allCards()[0]
    const number = first.querySelector('.yd-n')!
    fireEvent.click(number)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen.mock.calls[0][0]).toMatch(new RegExp(`/${number.textContent!.slice(1)}$`))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows Next, In progress and Done, each with its lane icon and its total in a count pill', () => {
    render(<YourDay {...props()} />)
    const heads = [...document.querySelectorAll('.yd-col h2')]
    expect(heads.map((h) => h.textContent)).toEqual(['Next6', 'In progress2', 'Done today1'])
    expect(heads.map((h) => h.querySelector('.yd-count')?.textContent)).toEqual(['6', '2', '1'])
    for (const h of heads) expect(h.querySelector('svg')).not.toBeNull()
  })

  it('orders Next and In progress by what needs the user, then board order, every card in its scrolling list', () => {
    render(<YourDay {...props()} />)
    expect(titles('Next')).toEqual([
      'Add retry to the sync worker', 'Date picker opens on the wrong month', 'Invite teammates screen',
      'Onboarding checklist copy', 'Empty state art', 'Retry banner wording',
    ])
    expect(column('Next').querySelector('.yd-list')).not.toBeNull()
    expect(titles('In progress')).toEqual(['Move the status icon next to the title', 'Keyboard shortcuts for the board'])
  })

  it('fills Done with today\'s finished work only, leaving the rest of the week and the board\'s Done lane out', () => {
    render(<YourDay {...props()} />)
    expect(titles('Done')).toEqual(['Toast hides behind the keyboard'])
    expect(screen.queryByText('Paginate the activity feed')).toBeNull()
    expect(screen.queryByText('Old work')).toBeNull()
    expect(screen.queryByText('Empty state copy')).toBeNull()
  })

  it('fills Done with yesterday\'s, and says so, when nothing is finished yet today', () => {
    render(<YourDay {...props({ items: items.filter((i) => i.number !== 410) })} />)
    expect(column('Done').querySelector('h2')).toHaveTextContent('Done yesterday2')
    expect(titles('Done')).toEqual(['Paginate the activity feed', 'Retry banner wording'])
  })

  it('counts the week under Done, when it holds more than Done shows, and opens the board from there', () => {
    const onOpenBoard = vi.fn()
    const { rerender } = render(<YourDay {...props({ onOpenBoard })} />)
    const week = (name: string) => column(name).querySelector('.yd-more')
    expect(week('Next')).toBeNull()
    expect(week('In progress')).toBeNull()
    expect(week('Done')).toHaveTextContent('4 this week')
    fireEvent.click(week('Done')!)
    expect(onOpenBoard).toHaveBeenCalledTimes(1)
    // All the week's finished work is today's: nothing more to count.
    rerender(<YourDay {...props({ onOpenBoard, items: items.filter((i) => i.number === 410) })} />)
    expect(week('Done')).toBeNull()
  })

  it('says "Nothing yet today" quietly in an empty Done, and "Nothing here" in another empty column', () => {
    render(<YourDay {...props({ items: [] })} />)
    expect(within(column('Done')).getByText('Nothing yet today')).toHaveClass('yd-none')
    expect(within(column('Next')).queryByText('Nothing here')).toBeNull()
  })

  it('says so when nothing is open and nothing finished this week, with the board still a click away', () => {
    render(<YourDay {...props({ board: boardOf([]), items: [] })} />)
    expect(screen.getByText('Nothing open. Enjoy the quiet.')).toBeInTheDocument()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Open the board (E)' })).toBeInTheDocument()
  })
})

describe('YourDay scroller', () => {
  it('never fades its bottom edge: the window is see-through, so a fade shows the desktop as a dark band', () => {
    // Content taller than the window, as when the screen is short or a notice lands before the window grows.
    const sizes = [
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(600),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400),
    ]
    try {
      const { container } = render(<YourDay {...props()} />)
      const scroller = container.querySelector('.yd-scroll')!
      expect(scroller.classList.contains('more-below')).toBe(false)
      expect(scroller.classList.contains('more-above')).toBe(false)
    } finally {
      sizes.forEach((s) => s.mockRestore())
    }
  })
})

describe('YourDay cards', () => {
  it('shows the type, "#n" and the signal pill on top, the title below', () => {
    render(<YourDay {...props()} />)
    const c = card$('Date picker opens on the wrong month')
    expect(c.querySelector('.yd-ti')).toHaveAccessibleName('Bug')
    expect(c.querySelector('.yd-n')).toHaveTextContent('#420')
    expect(c.querySelector('.yd-pill')).toHaveTextContent('2d late')
    expect(c.querySelector('.yd-pill')).toHaveClass('due')
    expect(c.querySelector('.yd-t')).toHaveTextContent('Date picker opens on the wrong month')
    expect(c.querySelector('.yd-ct')!.compareDocumentPosition(c.querySelector('.yd-t')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('names each type: bug, review, pull request, issue, closed issue and merged pull request', () => {
    render(<YourDay {...props()} />)
    const type = (title: string) => card$(title).querySelector('.yd-ti')
    expect(type('Add retry to the sync worker')).toHaveAccessibleName('Review')
    expect(type('Keyboard shortcuts for the board')).toHaveAccessibleName('Pull request')
    expect(type('Invite teammates screen')).toHaveAccessibleName('Issue')
    expect(type('Toast hides behind the keyboard')).toHaveAccessibleName('Closed issue')
  })

  it('names a merged pull request in Done', () => {
    // Nothing finished today: Done holds yesterday's, a merged pull among it.
    render(<YourDay {...props({ items: items.filter((i) => i.number !== 410) })} />)
    expect(card$('Paginate the activity feed').querySelector('.yd-ti')).toHaveAccessibleName('Merged pull request')
  })

  it('pills each signal: Failing, Review, late, Due today; tints a failing card; quiets Done', () => {
    render(<YourDay {...props()} />)
    const pill = (title: string) => card$(title).querySelector('.yd-pill')
    expect(pill('Move the status icon next to the title')).toHaveTextContent('Failing')
    expect(pill('Add retry to the sync worker')).toHaveTextContent('Review')
    expect(pill('Invite teammates screen')).toHaveTextContent('Due today')
    expect(pill('Keyboard shortcuts for the board')).toBeNull()
    expect(card$('Move the status icon next to the title')).toHaveClass('yd-card', 't-bad')
    expect(card$('Add retry to the sync worker').className).not.toMatch(/\bt-/)
    expect(card$('Toast hides behind the keyboard')).toHaveClass('dim')
    expect(card$('Toast hides behind the keyboard').querySelector('.yd-pill')).toBeNull()
  })

  it('stays in the app on a click: it opens the card\'s preview, not GitHub', () => {
    const onOpen = vi.fn()
    render(<YourDay {...props({ onOpen })} />)
    fireEvent.click(card$('Add retry to the sync worker'))
    expect(onOpen).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '#436 Add retry to the sync worker' })).toBeInTheDocument()
  })
})

describe('YourDay card preview', () => {
  const open = (title: string) => { fireEvent.click(card$(title)); return screen.getByRole('dialog') }

  it('says what the item is and where it lives, with its whole title and project', () => {
    render(<YourDay {...props()} />)
    const dialog = open('Keyboard shortcuts for the board')
    expect(within(dialog).getByText('Pull request #398')).toBeInTheDocument()
    expect(within(dialog).getByText('· acme/app')).toBeInTheDocument()
    expect(within(dialog).getByText('Acme App')).toBeInTheDocument()
    expect(within(dialog).getByText('Keyboard shortcuts for the board')).toBeInTheDocument()
  })

  it('opens on GitHub only from its GitHub button, and copies the link; the popover, not the button, takes focus', async () => {
    const onOpen = vi.fn()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<YourDay {...props({ onOpen })} />)
    const dialog = open('Invite teammates screen')
    const github = within(dialog).getByRole('button', { name: 'Open on GitHub' })
    expect(dialog).toHaveFocus()
    fireEvent.click(github)
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/401')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://github.com/acme/app/issues/401')
    expect(await within(dialog).findByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  })

  it('lists the pull requests, the failing first, each opening on GitHub', () => {
    const onOpen = vi.fn()
    render(<YourDay {...props({ onOpen })} />)
    const dialog = open('Move the status icon next to the title')
    expect(within(dialog).getByRole('heading', { name: 'Pull request' })).toBeInTheDocument()
    expect(within(dialog).getByText('Checks failing')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open #900 on GitHub' }))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/pull/900')
  })

  it('shows the due date when no pill says it, and the description once it comes', async () => {
    const loadDescription = vi.fn(() => Promise.resolve('Copy for the invite step.'))
    render(<YourDay {...props({ loadDescription })} />)
    const dialog = open('Invite teammates screen')
    expect(loadDescription).toHaveBeenCalledWith('I_401')
    expect(within(dialog).getByRole('status', { name: 'Loading the description' })).toBeInTheDocument()
    expect(await within(dialog).findByText('Copy for the invite step.')).toBeInTheDocument()
    expect(within(dialog).getByText(/^Due /)).toBeInTheDocument()
  })

  it('shows no description when it is empty or fails', async () => {
    const loadDescription = vi.fn(() => Promise.reject(new Error('offline')))
    render(<YourDay {...props({ loadDescription })} />)
    const dialog = open('Empty state art')
    await act(async () => {})
    expect(dialog.querySelector('.ydp-desc')).toBeNull()
  })

  it('closes on Esc, giving focus back to the card; on a second click of the card; and on a click outside', () => {
    render(<YourDay {...props()} />)
    const dialog = open('Empty state art')
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Open on GitHub' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(card$('Empty state art')).toHaveFocus()
    open('Empty state art')
    fireEvent.click(card$('Empty state art'))
    expect(screen.queryByRole('dialog')).toBeNull()
    open('Empty state art')
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes when its column scrolls, as it would no longer sit by the card', () => {
    const { container } = render(<YourDay {...props()} />)
    open('Empty state art')
    fireEvent.scroll(container.querySelector('.yd-list')!)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('moves to another card on its click, one preview at a time', () => {
    render(<YourDay {...props()} />)
    open('Empty state art')
    fireEvent.click(card$('Retry banner wording'))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog')).toHaveAccessibleName('#407 Retry banner wording')
  })
})

describe('YourDay keyboard', () => {
  const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init })

  it('starts on the first card, moves down and up a column, stopping at its ends', () => {
    render(<YourDay {...props()} />)
    press('ArrowDown')
    expect(card$('Add retry to the sync worker')).toHaveFocus()
    press('ArrowUp')
    expect(card$('Add retry to the sync worker')).toHaveFocus()
    for (let i = 0; i < 6; i++) press('ArrowDown')
    expect(card$('Retry banner wording')).toHaveFocus()
    press('ArrowUp')
    expect(card$('Empty state art')).toHaveFocus()
  })

  it('moves across columns with Left and Right, keeping the row, clamped to a shorter column', () => {
    render(<YourDay {...props()} />)
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown')
    expect(card$('Invite teammates screen')).toHaveFocus()
    // In progress has two cards: the third row clamps to its second.
    press('ArrowRight')
    expect(card$('Keyboard shortcuts for the board')).toHaveFocus()
    // Done has today's one: the second row clamps to it.
    press('ArrowRight')
    expect(card$('Toast hides behind the keyboard')).toHaveFocus()
    press('ArrowRight')
    expect(card$('Toast hides behind the keyboard')).toHaveFocus()
    press('ArrowLeft')
    press('ArrowLeft')
    expect(card$('Add retry to the sync worker')).toHaveFocus()
  })

  it('skips a column with no cards', () => {
    render(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'Only next')]) })} />)
    press('ArrowDown')
    press('ArrowRight')
    expect(card$('Toast hides behind the keyboard')).toHaveFocus()
    press('ArrowLeft')
    expect(card$('Only next')).toHaveFocus()
  })

  it('leaves J, K and arrows with a modifier alone', () => {
    render(<YourDay {...props()} />)
    press('j')
    expect(document.body).toHaveFocus()
    press('ArrowDown')
    press('j')
    press('k')
    expect(card$('Add retry to the sync worker')).toHaveFocus()
    press('ArrowDown', { metaKey: true })
    expect(card$('Add retry to the sync worker')).toHaveFocus()
  })

  it('lets Tab walk every card and the week\'s count in reading order', () => {
    render(<YourDay {...props()} />)
    // The hover icons stay out of the Tab order: the preview holds the same two buttons.
    const tabbable = [...document.querySelectorAll<HTMLElement>('.yd-cols button')].filter((b) => b.tabIndex !== -1)
    const order = tabbable.map((b) => b.getAttribute('aria-label') || titleOf(b) || b.textContent)
    // No hover tooltips in the dropdown: a card's click opens its preview, which shows everything.
    expect([...document.querySelectorAll('.yd [title]')]).toEqual([])
    expect(order).toEqual([
      '3 need you', 'Add retry to the sync worker', 'Date picker opens on the wrong month', 'Invite teammates screen',
      'Onboarding checklist copy', 'Empty state art', 'Retry banner wording',
      '1 needs you', 'Move the status icon next to the title', 'Keyboard shortcuts for the board',
      'Toast hides behind the keyboard', '4 this week',
    ])
    for (const b of tabbable) expect(b).not.toHaveAttribute('tabindex')
    expect(document.querySelectorAll('.yd-ca button')).toHaveLength(9 * 2)
  })

  it('keeps focus on its item when a refresh moves it to another place, else on the card at the same place', () => {
    const calm = boardOf([card('work', 'next', 1, 'First calm'), card('work', 'next', 2, 'Second calm'), card('work', 'next', 3, 'Third calm')])
    const { rerender } = render(<YourDay {...props({ board: calm, items: [] })} />)
    act(() => card$('Second calm').focus())
    // #2 becomes due today: it moves to the top of Next, a new element.
    const moved = boardOf([card('work', 'next', 1, 'First calm'), card('work', 'next', 2, 'Second calm', { due: '2026-12-16' }),
      card('work', 'next', 3, 'Third calm')])
    rerender(<YourDay {...props({ board: moved, items: [] })} />)
    expect(card$('Second calm')).toHaveFocus()
    expect(allCards()[0]).toHaveFocus()
    // #2 is gone: focus goes to the card now at its place in the column, clamped to the cards there are.
    rerender(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'First calm')]), items: [] })} />)
    expect(card$('First calm')).toHaveFocus()
  })

  it('moves from the week\'s count within Done: Up to its last card, Down stays, Left to the column before', () => {
    render(<YourDay {...props()} />)
    const week = () => column('Done').querySelector<HTMLElement>('.yd-more')!
    act(() => week().focus())
    press('ArrowUp')
    expect(card$('Toast hides behind the keyboard')).toHaveFocus()
    act(() => week().focus())
    press('ArrowDown')
    expect(week()).toHaveFocus()
    // Below the last card: the column before's last card, clamped as a row is.
    press('ArrowLeft')
    expect(card$('Keyboard shortcuts for the board')).toHaveFocus()
    // Nothing further right of Done: focus stays on the count.
    act(() => week().focus())
    press('ArrowRight')
    expect(week()).toHaveFocus()
  })

  it('moves focus to Done\'s last card when a refresh takes away the focused week\'s count', () => {
    const { rerender } = render(<YourDay {...props()} />)
    act(() => column('Done').querySelector<HTMLElement>('.yd-more')!.focus())
    // The week's finished work is today's alone: no count any longer.
    rerender(<YourDay {...props({ items: items.filter((i) => i.number === 410) })} />)
    expect(column('Done').querySelector('.yd-more')).toBeNull()
    expect(card$('Toast hides behind the keyboard')).toHaveFocus()
  })

  it('leaves focus the user moved elsewhere alone across a refresh', () => {
    const { rerender } = render(<YourDay {...props()} />)
    act(() => allCards()[1].focus())
    const expand = screen.getByRole('button', { name: 'Open the board (E)' })
    act(() => expand.focus())
    rerender(<YourDay {...props({ board: boardOf([card('work', 'next', 1, 'Calm task')]) })} />)
    expect(expand).toHaveFocus()
  })
})

describe('YourDay needs you', () => {
  const need = (col: string) => document.querySelector<HTMLButtonElement>(`[data-col=${col}] .yd-need`)
  const faded = () => allCards().filter((c) => c.classList.contains('faded')).map(titleOf)

  it('puts a need button by Next and In progress, counting their cards that need the user, none by Done', () => {
    render(<YourDay {...props()} />)
    expect(need('next')).toHaveAccessibleName('3 need you')
    expect(need('progress')).toHaveAccessibleName('1 needs you')
    expect(need('done')).toBeNull()
    // No strip under the header: the header holds the app's name alone.
    expect(document.querySelector('.yd-needs')).toBeNull()
  })

  it('tints it as the most urgent need; a bell when its cards need different things, else that need\'s icon', () => {
    const drawn = (name: 'bell' | 'x-circle') => render(<Icon name={name} size={12} />).container.querySelector('svg')!.innerHTML
    const bell = drawn('bell')
    const xCircle = drawn('x-circle')
    cleanup()
    render(<YourDay {...props()} />)
    // Next holds a review, a late card and one due today: mixed, review the most urgent.
    expect(need('next')).toHaveClass('rv')
    expect(need('next')!.querySelector('.ic')!.innerHTML).toBe(bell)
    // In progress holds one failing card.
    expect(need('progress')).toHaveClass('bad')
    expect(need('progress')!.querySelector('.ic')!.innerHTML).toBe(xCircle)
  })

  it('highlights that column\'s cards on a click, fading its others in place, alongside other columns\' highlights, and every card evenly on a second', () => {
    render(<YourDay {...props()} />)
    const next = need('next')!
    expect(next).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(next)
    expect(next).toHaveAttribute('aria-pressed', 'true')
    // Every card stays, counted as before; only Next fades.
    expect(titles('Next')).toHaveLength(6)
    expect(faded()).toEqual(['Onboarding checklist copy', 'Empty state art', 'Retry banner wording'])
    // Another column's button adds its own highlight: each column's is on or off by itself.
    fireEvent.click(need('progress')!)
    expect(next).toHaveAttribute('aria-pressed', 'true')
    expect(need('progress')).toHaveAttribute('aria-pressed', 'true')
    expect(faded()).toEqual(['Onboarding checklist copy', 'Empty state art', 'Retry banner wording', 'Keyboard shortcuts for the board'])
    fireEvent.click(next)
    expect(next).toHaveAttribute('aria-pressed', 'false')
    expect(faded()).toEqual(['Keyboard shortcuts for the board'])
    fireEvent.click(need('progress')!)
    expect(faded()).toEqual([])
  })

  it('scrolls the column to its first highlighted card, which may sit below the fold', () => {
    const seen: string[] = []
    // jsdom lays nothing out and has no scrollIntoView: a stand-in records which card asked.
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true, value(this: HTMLElement) { seen.push(titleOf(this)) },
    })
    try {
      render(<YourDay {...props()} />)
      fireEvent.click(need('progress')!)
      expect(seen).toEqual(['Move the status icon next to the title'])
      // Unpicking moves nothing.
      seen.length = 0
      fireEvent.click(need('progress')!)
      expect(seen).toEqual([])
    } finally {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('has no button when nothing in the column needs the user', () => {
    render(<YourDay {...props({ board: boardOf([card('work', 'next', 405, 'Onboarding checklist copy')]) })} />)
    expect(document.querySelector('.yd-need')).toBeNull()
  })
})

describe('YourDay projects', () => {
  const meta = { id: 'P_app', number: 1, title: 'Acme App', owner: 'acme', url: '', colorIndex: 2, statusFields: [],
    iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null }

  it('shows each card\'s project, its colour mark and name, under the title', () => {
    render(<YourDay {...props({ projects: [meta] })} />)
    const pj = card$('Invite teammates screen').querySelector('.yd-pj')!
    expect(pj).toHaveTextContent('Acme App')
    expect(pj.querySelector('.pm')).toHaveClass('c0')
    // Finished work takes its project from the fetch's projects.
    expect(card$('Toast hides behind the keyboard').querySelector('.yd-pj .pm')).toHaveClass('c2')
  })

  it('shows no project line on work with no project', () => {
    render(<YourDay {...props()} />)
    expect(card$('Toast hides behind the keyboard').querySelector('.yd-pj')).toBeNull()
  })
})

describe('YourDay notices', () => {
  it('puts an offline or rate-limit notice on one line at the bottom, under the columns', () => {
    const { rerender } = render(<YourDay {...props({ notice: { kind: 'offline', since: '2026-12-16T04:00:00Z' } })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Offline, showing data from 11:00')
    rerender(<YourDay {...props({ notice: { kind: 'rate_limited', until: '2026-12-16T05:00:00Z' } })} />)
    expect(screen.getByRole('status')).toHaveTextContent(/rate limit/i)
    const notice = document.querySelector('.yd-notice')!
    expect(document.querySelector('.yd-scroll')!.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(notice.nextElementSibling).toBeNull()
  })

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
  it('shows three columns of loading cards as one status, under the header', () => {
    const { container } = render(<YourDayMessage onOpenBoard={() => {}} plain><SkeletonColumns /></YourDayMessage>)
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    expect(container.querySelectorAll('.yd-cols > .yd-col')).toHaveLength(3)
    expect(container.querySelectorAll('.sk-mini').length).toBeGreaterThanOrEqual(3)
    expect(screen.getByRole('button', { name: 'Open the board (E)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Refresh|Settings/ })).toBeNull()
  })

  it('shows a message and what to do about it', () => {
    render(<YourDayMessage onOpenBoard={() => {}} action={<button type="button">Sign in again</button>}>GitHub refused the token.</YourDayMessage>)
    expect(screen.getByText('GitHub refused the token.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
  })

  it('carries the refresh line too', () => {
    render(<YourDayMessage onOpenBoard={() => {}} line="busy" plain><SkeletonColumns /></YourDayMessage>)
    expect(document.querySelector('.yd-h > .rf-line')).toHaveClass('busy')
  })
})
