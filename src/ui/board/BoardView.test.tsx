import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { board } from '../../preview/fixtures'
import type { Board, Card, ProjectMeta, RowKind, WorkItem } from '../../domain/types'
import { buildBoard } from '../../rules/board'
import type { CardChange } from '../../rules/changed'
import { CLOSE_MS } from '../Collapse'
import { BoardView } from './BoardView'

const LANES = ['next', 'progress', 'done'] as const
const NAMES = ['Next', 'In progress', 'Done this week']
const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/** The board with the group fold state kept, as the app keeps it in settings. */
function Folding({ b = board }: { b?: Board }) {
  const [groups, setGroups] = useState<RowKind[]>([])
  return <BoardView board={b} onOpen={() => {}} foldedGroups={groups} onFoldedGroupsChange={setGroups} />
}

const column = (name: string) => screen.getByRole('region', { name })
// A folded heading's name goes on with what still needs attention ("Bugs 1, Due tomorrow").
const groupButtons = (name: string) => screen.getAllByRole('button', { name: new RegExp(`^${name} \\d+(,|$)`) })
const groupButton = (col: string, name: string) =>
  within(column(col)).getByRole('button', { name: new RegExp(`^${name} \\d+(,|$)`) })

describe('BoardView columns and groups', () => {
  it('shows three tinted columns, each named in its lane colour with a muted count', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const cols = [...container.querySelectorAll('.col')]
    expect(cols.map((c) => c.className)).toEqual(['col next', 'col doing', 'col done'])
    expect(cols.map((c) => c.querySelector('.cn')!.textContent)).toEqual(NAMES)
    const total = (l: typeof LANES[number]) => board.cells.bugs[l].length + board.cells.work[l].length + board.cells.reviews[l].length
    expect(cols.map((c) => c.querySelector('.cc')!.textContent)).toEqual(LANES.map((l) => items(total(l))))
  })

  it('has no row-label gutter: the columns take the full width', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.rh, .fold-line, .lane-col, .cell')).toBeNull()
  })

  it('lists cards in groups inside each column, leaving empty groups out', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const groupsOf = (col: string) => within(column(col)).getAllByRole('region').map((g) => g.getAttribute('aria-label'))
    expect(groupsOf('Next')).toEqual(['Bugs, Next', 'Features and tasks, Next', 'Your reviews, Next'])
    // No reviews in progress: no "Your reviews" heading there, and never a "None".
    expect(groupsOf('In progress')).toEqual(['Bugs, In progress', 'Features and tasks, In progress'])
    expect(within(column('In progress')).queryByText('None')).toBeNull()
    const bugs = screen.getByRole('region', { name: 'Bugs, Next' })
    expect(within(bugs).getAllByRole('article')).toHaveLength(board.cells.bugs.next.length)
  })

  it('heads each group with its icon, name, count and a chevron at the end', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const head = groupButton('Next', 'Features and tasks')
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(head.querySelector('.gn')).toHaveTextContent('Features and tasks')
    expect(head.querySelector('.gc')).toHaveTextContent(String(board.cells.work.next.length))
    const icons = head.querySelectorAll('svg')
    expect(icons).toHaveLength(2)
    expect(head.lastElementChild).toBe(icons[1])
    expect(groupButton('Next', 'Bugs')).toHaveClass('cgh', 'bugs')
  })

  it('folds a group in every column from any of its headings, and unfolds it again', () => {
    // The closing cards stay mounted for CLOSE_MS on a timer: the fake clock moves past it, so the test never
    // races a real timer under load.
    vi.useFakeTimers()
    try {
      const onChange = vi.fn()
      const { rerender } = render(<BoardView board={board} onOpen={() => {}} foldedGroups={[]} onFoldedGroupsChange={onChange} />)
      fireEvent.click(groupButton('Done this week', 'Bugs'))
      expect(onChange).toHaveBeenLastCalledWith(['bugs'])

      rerender(<BoardView board={board} onOpen={() => {}} foldedGroups={['bugs']} onFoldedGroupsChange={onChange} />)
      // A folded group is only its heading line, in every column, once its cards have closed.
      for (const head of groupButtons('Bugs')) expect(head).toHaveAttribute('aria-expanded', 'false')
      expect(groupButtons('Bugs')).toHaveLength(3)
      expect(screen.queryByRole('button', { name: /#412/, hidden: true })).not.toBeNull()
      act(() => { vi.advanceTimersByTime(CLOSE_MS) })
      expect(screen.queryByRole('button', { name: /#412/, hidden: true })).toBeNull()
      for (const name of NAMES) expect(within(screen.getByRole('region', { name: `Bugs, ${name}` })).queryAllByRole('article')).toHaveLength(0)
      fireEvent.click(groupButton('Next', 'Bugs'))
      expect(onChange).toHaveBeenLastCalledWith([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves focus to the heading in the same column when folding the group that holds the focused card', () => {
    render(<Folding />)
    const bugCard = within(screen.getByRole('region', { name: 'Bugs, In progress' })).getAllByRole('button')[1]
    expect(bugCard).toHaveAttribute('data-card')
    bugCard.focus()
    fireEvent.click(groupButton('Next', 'Bugs'))
    expect(groupButton('In progress', 'Bugs')).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(groupButton('In progress', 'Bugs'))
  })

  it('leaves focus alone when folding a group that does not hold it', () => {
    render(<Folding />)
    const workCard = within(screen.getByRole('region', { name: 'Features and tasks, Next' })).getAllByRole('button')[1]
    workCard.focus()
    fireEvent.click(groupButton('Next', 'Bugs'))
    expect(document.activeElement).toBe(workCard)
  })

  it('counts a group under the project filter by the filtered project only', () => {
    const today = new Date(2026, 11, 16, 10, 0)
    const meta = (id: string, title: string): ProjectMeta => ({
      id, number: 1, title, owner: 'acme', url: 'u', colorIndex: 0, statusFields: [], iteration: null, size: null,
      estimateFieldName: null, targetDateFieldName: null, priority: null,
    })
    const issue = (n: number, projectId: string, option: string): WorkItem => ({
      id: `I_${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Task ${n}`, url: `u${n}`, state: 'open',
      closedReason: null, closedAt: null, updatedAt: '2026-12-15T00:00:00Z', issueType: null, labels: [],
      reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
      projectValues: [{
        projectId, updatedAt: '2026-12-15T00:00:00Z', status: { fieldName: 'Status', option }, iterationId: null,
        size: null, estimate: null, targetDate: null, priority: null,
      }],
    })
    const input = {
      items: [issue(1, 'p1', 'Todo'), issue(2, 'p1', 'Todo'), issue(3, 'p2', 'Todo'), issue(4, 'p2', 'In progress')],
      reviews: [], projects: [meta('p1', 'Web'), meta('p2', 'Mobile')], mappings: {}, doneWindowDays: 7, today,
    }
    const counts = (filterProjectId: string | null) => {
      const { unmount } = render(
        <BoardView board={buildBoard({ ...input, filterProjectId })} onOpen={() => {}} foldedGroups={['work']} onFoldedGroupsChange={() => {}} />,
      )
      const text = groupButtons('Features and tasks').map((b) => b.textContent)
      unmount()
      return text
    }
    expect(counts(null)).toEqual(['Features and tasks 3', 'Features and tasks 1'])
    expect(counts('p1')).toEqual(['Features and tasks 2'])
    expect(counts('p2')).toEqual(['Features and tasks 1', 'Features and tasks 1'])
  })

  it('says so quietly when a column is empty', () => {
    const today = new Date(2026, 11, 16, 10, 0)
    const b = buildBoard({ items: [], reviews: [], projects: [], mappings: {}, filterProjectId: null, doneWindowDays: 7, today })
    render(<BoardView board={b} onOpen={() => {}} />)
    expect(within(column('Next')).getByText('Nothing here')).toBeInTheDocument()
    expect(within(column('Next')).queryAllByRole('region')).toHaveLength(0)
  })

  it('shows no pill that only repeats the column', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const pills = [...container.querySelectorAll('.spill')].map((p) => p.textContent)
    expect(pills).not.toContain('In progress')
    expect(pills).not.toContain('Done')
    expect(pills).not.toContain('Done this week')
    expect(pills).not.toContain('Next')
  })

  it('walks the cards in visual order with J and K, column by column, skipping folded groups', () => {
    render(<BoardView board={board} onOpen={() => {}} foldedGroups={['bugs']} onFoldedGroupsChange={() => {}} />)
    const order = [
      ...board.cells.work.next, ...board.cells.reviews.next, ...board.cells.work.progress, ...board.cells.work.done,
      ...board.cells.reviews.done,
    ].map((c) => `#${c.item.number}`)
    const seen: string[] = []
    for (let i = 0; i < order.length; i++) {
      fireEvent.keyDown(document.body, { key: 'j' })
      seen.push(document.activeElement!.closest('article')!.querySelector('.nm')!.textContent!)
    }
    expect(seen).toEqual(order)
    fireEvent.keyDown(document.body, { key: 'k' })
    expect(document.activeElement).toHaveAccessibleName(expect.stringContaining(order[order.length - 2]))
  })

  it('walks the cards with the up and down arrows once a card has focus, leaving them to scroll otherwise', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const down = fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(down).toBe(true)
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toHaveAccessibleName(expect.stringMatching(/^#412 /))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toHaveAccessibleName(expect.stringContaining(`#${board.cells.work.next[0].item.number} `))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toHaveAccessibleName(expect.stringMatching(/^#412 /))
  })
})

describe('BoardView on a browsed day', () => {
  it("names a past day's Done column for that date, weekday and all, and outlines it", () => {
    const { container } = render(<BoardView board={{ ...board, day: { date: '2026-12-15' } }} onOpen={() => {}} />)
    expect(column('Done on Tue 15 Dec')).toHaveClass('on-day')
    expect(container.querySelectorAll('.col.on-day')).toHaveLength(1)
  })

  it('tags Next and In progress as now on a past day, and only then', () => {
    const { container, rerender } = render(<BoardView board={{ ...board, day: { date: '2026-12-15' } }} onOpen={() => {}} />)
    expect(container.querySelector('[data-anchor=heading-next] .now-tag')).toHaveTextContent('Now')
    expect(container.querySelector('[data-anchor=heading-progress] .now-tag')).toHaveTextContent('Now')
    expect(container.querySelectorAll('.now-tag')).toHaveLength(2)
    expect(container.querySelector('.as-of')).toBeNull()
    rerender(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.now-tag')).toBeNull()
    expect(container.querySelector('.col.on-day')).toBeNull()
  })

  it('dims parent cards too', () => {
    const progress = board.cells.work.progress.map((c) => ({ ...c, dim: 'now' as const }))
    const b = { ...board, cells: { ...board.cells, work: { ...board.cells.work, progress } } }
    const { container } = render(<BoardView board={b} onOpen={() => {}} />)
    expect(container.querySelectorAll('article.pc.dim')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^#264 Component library: form controls, as it is now$/ })).toBeInTheDocument()
  })
})

describe('BoardView on a past day', () => {
  it("keeps that day's finishes at full strength", () => {
    const { container, rerender } = render(<BoardView board={{ ...board, day: { date: '2026-12-15' } }} onOpen={() => {}} />)
    expect(container.querySelector('.board')).toHaveClass('past-day')
    rerender(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.board')).not.toHaveClass('past-day')
  })
})

describe('BoardView with filters', () => {
  const empty = (lane: typeof LANES[number]) => ({
    ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, [lane]: [] }, work: { ...board.cells.work, [lane]: [] }, reviews: { ...board.cells.reviews, [lane]: [] } },
  })

  it('says a column is empty because of the filters, with a way to clear them', () => {
    const onClearFilters = vi.fn()
    render(<BoardView board={empty('done')} onOpen={() => {}} filtersActive onClearFilters={onClearFilters} />)
    const done = column('Done this week')
    expect(done).toHaveTextContent('Nothing here with these filters')
    expect(within(column('Next')).queryByText(/with these filters/)).toBeNull()
    fireEvent.click(within(done).getByRole('button', { name: 'Clear filters' }))
    expect(onClearFilters).toHaveBeenCalledTimes(1)
  })

  it("says when nothing finished on a past day, and when the filters hide what did", () => {
    const onClearFilters = vi.fn()
    const past = { ...empty('done'), day: { date: '2026-12-15' } }
    const { rerender } = render(
      <BoardView board={{ ...past, hidden: { next: 0, progress: 0, done: 0 } }} onOpen={() => {}} filtersActive onClearFilters={onClearFilters} />,
    )
    expect(column('Done on Tue 15 Dec')).toHaveTextContent('Nothing finished on Tue 15 Dec')
    expect(within(column('Done on Tue 15 Dec')).queryByRole('button', { name: 'Clear filters' })).toBeNull()
    rerender(<BoardView board={{ ...past, hidden: { next: 0, progress: 0, done: 3 } }} onOpen={() => {}} filtersActive onClearFilters={onClearFilters} />)
    expect(column('Done on Tue 15 Dec')).toHaveTextContent('3 finished on Tue 15 Dec, none match these filters')
    fireEvent.click(within(column('Done on Tue 15 Dec')).getByRole('button', { name: 'Clear filters' }))
    expect(onClearFilters).toHaveBeenCalledTimes(1)
  })

  it('counts what the filters hide: all of a column, or the rest under the cards shown', () => {
    const { rerender } = render(
      <BoardView board={{ ...empty('next'), hidden: { next: 1, progress: 0, done: 0 } }} onOpen={() => {}} filtersActive onClearFilters={() => {}} />,
    )
    expect(column('Next')).toHaveTextContent('1 item, none match these filters')
    rerender(<BoardView board={{ ...board, hidden: { next: 0, progress: 2, done: 0 } }} onOpen={() => {}} filtersActive />)
    expect(within(column('In progress')).getByText('2 more hidden by filters')).toBeInTheDocument()
    expect(within(column('Next')).queryByText(/hidden by filters/)).toBeNull()
  })

  it('keeps the plain empty line without filters', () => {
    render(<BoardView board={empty('done')} onOpen={() => {}} />)
    expect(column('Done this week')).toHaveTextContent(/^Done this week0 itemsNothing here$/)
  })
})

describe('BoardView card sizes', () => {
  it('renders every card at the chosen size, medium by default, and spaces them to match', () => {
    const { container, rerender } = render(<BoardView board={board} onOpen={() => {}} />)
    const cards = () => [...container.querySelectorAll('article.cd')]
    expect(container.querySelector('.board')).toHaveClass('size-medium')
    expect(cards().every((c) => c.classList.contains('md'))).toBe(true)
    for (const [size, cls] of [['small', 'sm'], ['large', 'lg']] as const) {
      rerender(<BoardView board={board} onOpen={() => {}} cardSize={size} />)
      expect(container.querySelector('.board')).toHaveClass(`size-${size}`)
      expect(cards().length).toBeGreaterThan(0)
      expect(cards().every((c) => c.classList.contains(cls))).toBe(true)
    }
  })
})

describe('BoardView scrolling', () => {
  it('gives each column its own scroller under a fixed title, with the groups inside it', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const cols = [...container.querySelectorAll('section.col')]
    expect(cols).toHaveLength(3)
    for (const col of cols) {
      expect([...col.children].map((c) => c.className)).toEqual(['ch', 'col-list'])
      const list = col.querySelector('.col-list')!
      // Group headings scroll with their cards.
      expect(list.querySelectorAll('.cg').length + list.querySelectorAll('.col-empty').length).toBeGreaterThan(0)
    }
  })

  it('fades a column list at the edge with more cards', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const list = container.querySelector('.col-list') as HTMLElement
    for (const [k, v] of Object.entries({ scrollHeight: 900, clientHeight: 300, scrollTop: 100 })) {
      Object.defineProperty(list, k, { configurable: true, value: v, writable: true })
    }
    fireEvent.scroll(list)
    expect(list).toHaveClass('more-above', 'more-below')
  })

  it('scrolls a card focused by J or K into view within its column', () => {
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      render(<BoardView board={board} onOpen={() => {}} />)
      fireEvent.keyDown(document.body, { key: 'j' })
      expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scroll.mock.contexts[0]).toBe(document.activeElement!.closest('article'))
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('has no status legend: the column titles and group headings carry the meaning', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    expect(screen.queryByRole('list', { name: 'Status legend' })).toBeNull()
  })
})

describe('BoardView folded tiles', () => {
  const folded = () => render(<BoardView board={board} onOpen={() => {}} foldedGroups={['bugs', 'work', 'reviews']} onFoldedGroupsChange={() => {}} />)

  it('sums up what still needs attention on a second line, each part with its own ink and icon', () => {
    folded()
    const head = groupButton('Next', 'Features and tasks')
    const parts = [...head.querySelectorAll('.gsum .st')]
    expect(parts.map((p) => p.textContent)).toEqual(['1 overdue', 'Due Friday'])
    expect(parts.map((p) => p.className)).toEqual(['st bad', 'st due'])
    for (const p of parts) expect(p.querySelector('svg')).not.toBeNull()
    expect([...groupButton('In progress', 'Features and tasks').querySelectorAll('.gsum .st')].map((p) => p.textContent))
      .toEqual(['1 failing check', 'Due Friday'])
  })

  it('adds the summary to the heading\'s name, and keeps it a single line when nothing needs attention', () => {
    folded()
    expect(groupButton('Next', 'Features and tasks')).toHaveAccessibleName(
      `Features and tasks ${board.cells.work.next.length}, 1 overdue, Due Friday`,
    )
    const done = groupButton('Done this week', 'Features and tasks')
    expect(done.querySelector('.gsum')).toBeNull()
    expect(done).toHaveAccessibleName(`Features and tasks ${board.cells.work.done.length}`)
  })

  it('shows no summary while the group is open', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.gsum')).toBeNull()
  })

  it('marks the folded group for its tile, and keeps the chevron last, turning with the state', () => {
    folded()
    const head = groupButton('Next', 'Bugs')
    expect(head.closest('.cg')).toHaveClass('folded')
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(head.lastElementChild).toHaveClass('chev')
  })
})

describe('BoardView folding motion', () => {
  it('folds a group into an inert wrapper, its chevron turning, and J skips the closing cards', () => {
    const { container } = render(<Folding />)
    const head = groupButton('Next', 'Bugs')
    const wrap = head.nextElementSibling!
    expect(wrap).toHaveClass('collapse', 'open')
    expect(head.querySelector('.chev')).not.toBeNull()
    fireEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(wrap).toHaveAttribute('inert')
    // Mid-animation the bug cards are still in the DOM, but J passes over them.
    expect(wrap.querySelector('[data-card]')).not.toBeNull()
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toHaveAccessibleName(expect.stringContaining(`#${board.cells.work.next[0].item.number} `))
    expect(container.querySelector('[inert] [data-card]:focus')).toBeNull()
  })
})

describe('BoardView motion', () => {
  const firstKey = board.cells.work.next[0].key

  it('marks every card for the layout animation by its key, and lets each column clip it', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const cards = [...container.querySelectorAll('article.cd')]
    expect(cards.length).toBeGreaterThan(5)
    for (const c of cards) expect(c).toHaveAttribute('data-flip')
    expect(container.querySelector(`[data-flip="${firstKey}"]`)).not.toBeNull()
    for (const list of container.querySelectorAll('.col-list')) expect(list).toHaveAttribute('data-flip-clip')
  })

  it('says what a refresh did: a new card, the column one came from in its colour, and just the part that changed', () => {
    const mark = (over: Partial<CardChange>): CardChange => ({ was: null, isNew: false, from: null, parts: new Set(), ...over })
    const [a, b] = board.cells.work.next
    const failing = board.cells.bugs.progress.find((c) => c.signal)!
    const changes = new Map([[a.key, mark({ isNew: true })], [b.key, mark({ from: 'progress' })], [failing.key, mark({ parts: new Set(['signal']) })]])
    const { container, rerender } = render(<BoardView board={board} onOpen={() => {}} changes={changes} />)
    const at = (key: string) => container.querySelector(`article[data-flip="${key}"]`)!
    expect(at(a.key)).toHaveClass('chg-card')
    expect(at(a.key).querySelector('.chg-tag')).toHaveTextContent(/^New$/)
    expect(at(b.key).querySelector('.chg-tag.doing')).toHaveTextContent(/^From In progress$/)
    expect(at(failing.key)).not.toHaveClass('chg-card')
    expect(at(failing.key).querySelector('.chg')).toHaveTextContent(failing.signal!.text)
    expect(container.querySelectorAll('.chg')).toHaveLength(1)
    rerender(<BoardView board={board} onOpen={() => {}} changes={changes} fading />)
    expect(container.querySelector('.board')).toHaveClass('chg-fading')
    rerender(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.chg-card, .chg-tag, .chg, .chg-fading')).toBeNull()
  })

  it('outlines a parent\'s progress and a large card\'s pull request when that is what changed', () => {
    const parent = board.cells.work.progress.find((c) => c.parent)!
    const [bug] = board.cells.bugs.progress
    const pull = { number: 90, url: 'https://github.com/acme/app/pull/90', state: 'open' as const, isDraft: false, checks: 'fail' as const, reviewDecision: null }
    const pulled = { ...bug, item: { ...bug.item, pulls: [pull] } }
    const b = { ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, progress: [pulled] } } }
    const mark = (part: string): CardChange => ({ was: null, isNew: false, from: null, parts: new Set([part]) })
    const changes = new Map([[parent.key, mark('progress')], [pulled.key, mark('checks:90')]])
    const { container } = render(<BoardView board={b} onOpen={() => {}} cardSize="large" changes={changes} />)
    expect([...container.querySelectorAll('.chg')].map((e) => e.classList[0]).sort()).toEqual(['pb-b', 'prl-b'])
  })
})

describe('BoardView: a card opens in place', () => {
  const titles = () => [...document.querySelectorAll<HTMLButtonElement>('.board [data-card]')]
  const regionOf = (title: HTMLElement) => title.closest('article')!.querySelector('[role=region]')

  it('opens a clicked card in place, under its own line, and folds it on a second click; never a popover', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const first = titles()[0]
    expect(first).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'true')
    expect(first.closest('article')).toHaveClass('open')
    expect(regionOf(first)).toHaveAccessibleName(/^Details of #\d+ /)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(first.closest('article')).not.toHaveClass('open')
  })

  it('opens one card at a time', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const [a, b] = titles()
    fireEvent.click(a)
    fireEvent.click(b)
    expect(a).toHaveAttribute('aria-expanded', 'false')
    expect(b).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens from a click anywhere on the card but its controls, and a click inside the details keeps it open', () => {
    const onOpen = vi.fn()
    render(<BoardView board={board} onOpen={onOpen} />)
    const first = titles()[0]
    fireEvent.click(first.closest('article')!.querySelector('.ft, .cm, .tt')!)
    expect(first).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(regionOf(first)!)
    expect(first).toHaveAttribute('aria-expanded', 'true')
    // The GitHub button on the card does its own thing.
    fireEvent.click(within(first.closest('article')!).getByRole('button', { name: 'Open on GitHub' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(first).toHaveAttribute('aria-expanded', 'true')
  })

  it('folds on Esc, focus back on the title, and the window never hears it', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const first = titles()[0]
    fireEvent.click(first)
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(esc) })
    expect(esc.defaultPrevented).toBe(true)
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(first)
  })
})

describe('BoardView: Done, today first', () => {
  const at = (day: number, hour = 5) => `2026-12-${day}T0${hour}:00:00Z`
  const stamp = (cards: Card[], ...days: number[]) => cards.map((c, i) => ({ ...c, doneAt: at(days[i % days.length], 5 - i % 5) }))
  /** The bug and the review were finished today; the two tasks yesterday and on Monday. */
  const b: Board = { ...board, cells: {
    bugs: { ...board.cells.bugs, done: stamp(board.cells.bugs.done, 16) },
    work: { ...board.cells.work, done: stamp(board.cells.work.done, 15, 14) },
    reviews: { ...board.cells.reviews, done: stamp(board.cells.reviews.done, 16) },
  } }
  const done = () => column('Done this week')
  const earlier = () => within(done()).getByRole('button', { name: '2 earlier this week' })
  const shown = () => [...done().querySelectorAll('article')].filter((a) => !a.closest('[inert]')).map((a) => a.getAttribute('data-peek'))

  it("lists today's cards, counts them, and leaves the rest behind one line", () => {
    render(<BoardView board={b} onOpen={() => {}} />)
    expect(done().querySelector('.cc')).toHaveTextContent('2 today')
    expect(shown()).toEqual(['I_340', 'I_362'])
    expect(earlier()).toHaveAttribute('aria-expanded', 'false')
  })

  it('fades out the latest earlier cards under it, for the eye only, and a click on them opens the rest', () => {
    render(<BoardView board={b} onOpen={() => {}} />)
    const faded = done().querySelector('.dn-peek')!
    expect(faded).toHaveAttribute('aria-hidden', 'true')
    expect([...faded.querySelectorAll('article')].map((a) => a.getAttribute('data-peek'))).toEqual(['I_350', 'I_359'])
    expect(faded.querySelector('[data-flip], [data-anchor]')).toBeNull()
    fireEvent.click(faded)
    expect(earlier()).toHaveAttribute('aria-expanded', 'true')
    expect(done().querySelector('.dn-peek')).toBeNull()
  })

  it('opens by day, the latest one open and the others folded', () => {
    render(<BoardView board={b} onOpen={() => {}} />)
    fireEvent.click(earlier())
    expect(within(done()).getByRole('button', { name: 'Yesterday 1' })).toHaveAttribute('aria-expanded', 'true')
    const monday = within(done()).getByRole('button', { name: 'Mon 14 Dec 1' })
    expect(monday).toHaveAttribute('aria-expanded', 'false')
    expect(shown()).toEqual(['I_340', 'I_362', 'I_350'])
    fireEvent.click(monday)
    expect(shown()).toEqual(['I_340', 'I_362', 'I_350', 'I_359'])
  })

  it('says when nothing is finished yet today', () => {
    const none = { ...b, cells: { ...b.cells, bugs: { ...b.cells.bugs, done: [] }, reviews: { ...b.cells.reviews, done: [] } } }
    render(<BoardView board={none} onOpen={() => {}} />)
    expect(done()).toHaveTextContent('Nothing finished yet today')
    expect(done().querySelector('.cc')).toHaveTextContent('0 today')
  })

  it("shows a past day's Done whole", () => {
    render(<BoardView board={{ ...b, day: { date: '2026-12-15' } }} onOpen={() => {}} />)
    const past = column('Done on Tue 15 Dec')
    expect(past.querySelector('.dn')).toBeNull()
    expect(past.querySelectorAll('article')).toHaveLength(4)
  })
})
