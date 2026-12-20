import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { Board, WorkItem } from '../domain/types'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import type { Topic } from '../rules/recap'
import { cardSeconds, clock, Standup, weekRange, type StandupView } from './Standup'

// Invented: one bug of mine closed on Monday 14 December 2026, in an invented project.
const fixed: WorkItem = {
  id: 'I_405', kind: 'issue', number: 405, repo: 'acme/app', title: 'fix: Toast hides behind the keyboard',
  url: 'https://github.com/acme/app/issues/405', state: 'closed', closedReason: 'completed', closedAt: '2026-12-14T03:00:00Z',
  updatedAt: '2026-12-14T03:00:00Z', issueType: 'Bug', labels: [], reasons: ['assigned'], parentId: null, subIssues: [],
  subIssuesTotal: 0, pulls: [], people: [],
  projectValues: [{ projectId: 'P_app', updatedAt: '2026-12-14T03:00:00Z', status: null, iterationId: null, size: null,
    estimate: null, targetDate: null, priority: null }],
}
const none = () => ({ next: [], progress: [], done: [] })
const board: Board = {
  mode: { kind: 'week', weekdays: [], todayIndex: 2, doneSince: '2026-12-09' }, needsYou: 0, generatedAt: '', day: null,
  cells: { bugs: none(), work: none(), reviews: none() },
}
const projects = [{
  id: 'P_app', number: 1, title: 'Acme App', owner: 'acme', url: 'https://github.com/orgs/acme/projects/1', colorIndex: 0,
  statusFields: [], iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
}]
const SAID = /^(Fixed) toast hides behind the keyboard #405\.$/
const COPIED = /^Monday: Fixed toast hides behind the keyboard #405\.$/

const load = vi.fn()
const week = (over: Partial<Week> = {}): Week => ({
  data: { items: [fixed], reviews: [], projects, board }, loading: false, failed: false, load, ...over,
})
const writeText = vi.fn(async (_t: string) => {})
const onOpen = vi.fn()
const onView = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
  load.mockClear()
  onOpen.mockClear()
  onView.mockClear()
  writeText.mockReset()
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})
afterEach(() => { vi.useRealTimers() })

function Harness({ w = week(), notice = null, view = 'prompter' }: { w?: Week; notice?: ReadyNotice | null; view?: StandupView }) {
  return <Standup week={w} notice={notice} view={view} onView={onView} onOpen={onOpen} />
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Standup' }))
const dialog = () => screen.queryByRole('dialog', { name: 'Standup' })
const script = () => screen.getByLabelText('Script')
const current = () => document.querySelector('[aria-current=step][data-topic]')
const press = (key: string, over: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement!, { key, ...over })

// Two done on Monday in two projects, a review on Tuesday, one in progress today: three days to step through.
const busy = (): Week => {
  const other = { ...fixed, id: 'I_7', number: 7, title: 'Write the spec', issueType: 'Task',
    url: 'https://github.com/acme/app/issues/7', projectValues: [{ ...fixed.projectValues[0], projectId: 'P_ds' }] }
  const going = { ...fixed, id: 'I_9', number: 9, title: 'Date picker', state: 'open' as const, closedAt: null, closedReason: null,
    url: 'https://github.com/acme/app/issues/9' }
  const ds = { ...projects[0], id: 'P_ds', title: 'Design system', colorIndex: 3 }
  return week({ data: {
    items: [fixed, other], projects: [...projects, ds],
    reviews: [{ pr: { ...fixed, id: 'PR_1', kind: 'pr' }, reviewState: 'submitted', requestedBy: null, submittedAt: '2026-12-15T03:00:00Z' }],
    board: { ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, progress: [{ item: going } as never] } } },
  } })
}

describe('weekRange', () => {
  it('names the days, the month once, or on both sides across a month; Monday alone', () => {
    expect(weekRange('2026-12-14', '2026-12-16')).toBe('Monday 14 – Wednesday 16 December')
    expect(weekRange('2026-11-30', '2026-12-02')).toBe('Monday 30 November – Wednesday 2 December')
    expect(weekRange('2026-12-14', '2026-12-14')).toBe('Monday 14 December')
  })
})

describe('cardSeconds', () => {
  const topic = (words: number): Topic => ({
    id: 't', kind: 'day', label: 'Monday', date: '2026-12-14', tally: null, say: [{ text: Array(words).fill('word').join(' ') }], items: [],
  })
  it('gives a card its words at 150 a minute, 4s at least, divided by the speed', () => {
    expect(cardSeconds(topic(5), 1)).toBe(4)
    expect(cardSeconds(topic(30), 1)).toBe(12)
    expect(cardSeconds(topic(30), 2)).toBe(6)
    expect(cardSeconds(topic(5), 0.5)).toBe(8)
  })
})

describe('Standup', () => {
  it('opens the week as a script over the window, asks for the week, and takes the focus', () => {
    render(<Harness />)
    const button = screen.getByRole('button', { name: 'Standup' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    open()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(dialog()).toHaveAttribute('aria-modal', 'true')
    expect(dialog()).toHaveFocus()
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Monday 14 – Wednesday 16 December')).toBeInTheDocument()
    expect(script().querySelector('.su-say')!.textContent).toMatch(SAID)
    expect(script().querySelector('.su-dh')!.textContent).toBe('Monday14 Dec1 bug fixed')
  })

  it('shows where the week went above the teleprompter: done by project, then the totals', () => {
    render(<Harness w={busy()} />)
    open()
    const legend = within(screen.getByRole('list', { name: 'Done by project' })).getAllByRole('listitem')
    expect(legend.map((l) => l.textContent)).toEqual(['Acme App1', 'Design system1'])
    expect([...document.querySelectorAll<HTMLElement>('.su-bar i')].map((i) => i.style.background)).toEqual(['var(--p0)', 'var(--p3)'])
    const totals = [...document.querySelectorAll('.su-tot div')].map((d) => d.textContent)
    expect(totals).toEqual(['done2', 'reviewed1', 'in progress1', 'waiting on review0'])
  })

  it('tells the week by day, each item marked with its project colour', () => {
    render(<Harness w={busy()} />)
    open()
    expect([...script().querySelectorAll('.su-dh')].map((h) => h.firstChild!.textContent)).toEqual(['Monday', 'Tuesday', 'Today'])
    const marks = [...document.querySelectorAll<HTMLElement>('[data-topic="0"] .su-ref .su-mk')].map((m) => m.style.background)
    expect(marks).toEqual(['var(--p0)', 'var(--p3)'])
  })

  it('steps through the days with the arrows, Home and End, never past either end', () => {
    render(<Harness w={busy()} />)
    open()
    const label = () => current()!.querySelector('.su-dh')!.firstChild!.textContent
    expect(label()).toBe('Monday')
    press('ArrowDown')
    expect(label()).toBe('Tuesday')
    press('ArrowRight')
    expect(label()).toBe('Today')
    press('ArrowLeft')
    expect(label()).toBe('Tuesday')
    press('End')
    press('ArrowDown')
    expect(label()).toBe('Today')
    press('Home')
    press('ArrowUp')
    expect(label()).toBe('Monday')
    // What was read fades; the bar on top and the count say where the reader is.
    press('ArrowRight')
    expect(document.querySelector('[data-topic="0"]')).toHaveClass('read')
    expect([...document.querySelectorAll('.su-prog i')].map((i) => i.className)).toEqual(['done', 'now', ''])
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
  })

  it('jumps to a topic on a click', () => {
    render(<Harness w={busy()} />)
    open()
    fireEvent.click(document.querySelector('[data-topic="2"]')!)
    expect(current()).toHaveAttribute('data-topic', '2')
  })

  it('plays and pauses from its button and from Space, the button saying which it would do', () => {
    render(<Harness w={busy()} />)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    press(' ')
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
    press(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    // Space on a control presses that control instead.
    screen.getByRole('button', { name: 'Back to board' }).focus()
    press(' ')
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
  })

  it('sets the speed from 0.5× to 2× with − and + (or their keys), each end disabled', () => {
    render(<Harness w={busy()} />)
    open()
    const speed = () => screen.getByRole('group', { name: 'Speed' }).textContent
    expect(speed()).toBe('1×')
    fireEvent.click(screen.getByRole('button', { name: 'Slower' }))
    press('-')
    expect(speed()).toBe('0.5×')
    expect(screen.getByRole('button', { name: 'Slower' })).toHaveAttribute('aria-disabled', 'true')
    press('=')
    press('=')
    press('=')
    fireEvent.click(screen.getByRole('button', { name: 'Faster' }))
    fireEvent.click(screen.getByRole('button', { name: 'Faster' }))
    fireEvent.click(screen.getByRole('button', { name: 'Faster' }))
    expect(speed()).toBe('2×')
    expect(screen.getByRole('button', { name: 'Faster' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('turns the cards on its own while playing, each up for its words at the speed, stopping on the last', () => {
    render(<Harness w={busy()} view="cards" />)
    open()
    // Monday has 13 words: 5.2s at 1×.
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    act(() => { vi.advanceTimersByTime(5100) })
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    // Paused, it stays; at 2×, Tuesday's 4s take 2s.
    press(' ')
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    press('=')
    press('=')
    press('=')
    press('=')
    press(' ')
    act(() => { vi.advanceTimersByTime(2100) })
    expect(screen.getByText('3 of 3')).toBeInTheDocument()
    // Each turn re-renders, which act() holds until it ends: one card per step here.
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByText('3 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
  })

  it('starts the clock on the first Play, and keeps it running through a pause', () => {
    render(<Harness w={busy()} view="cards" />)
    open()
    const t = () => screen.getByRole('timer')
    // Open but not yet started: the clock waits at 0:00, its dot still.
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(t()).toHaveTextContent('0:00')
    expect(t()).not.toHaveClass('on')
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    act(() => { vi.advanceTimersByTime(3000) })
    expect(t()).toHaveTextContent('0:03')
    expect(t()).toHaveClass('on')
    // Paused for a question: still the user's turn, so it keeps counting.
    press(' ')
    act(() => { vi.advanceTimersByTime(20_000) })
    expect(t()).toHaveTextContent('0:23')
    expect(t()).toHaveClass('on')
    expect(t()).toHaveAccessibleName('Speaking for 0:23')
    expect(clock(725)).toBe('12:05')
  })

  it('starts the clock again from 0:00 on each opening', () => {
    render(<Harness w={busy()} view="cards" />)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    act(() => { vi.advanceTimersByTime(4000) })
    press('Escape')
    open()
    expect(screen.getByRole('timer')).toHaveTextContent('0:00')
  })

  it('opens an item from its number, without moving the place', () => {
    render(<Harness w={busy()} />)
    open()
    fireEvent.click(screen.getByRole('link', { name: '#405' }))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/405')
    expect(current()).toHaveAttribute('data-topic', '0')
  })

  it('switches between Teleprompter and Cards, saying which is on', () => {
    render(<Harness />)
    open()
    const views = screen.getByRole('group', { name: 'View' })
    expect(within(views).getByRole('button', { name: 'Teleprompter' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(views).getByRole('button', { name: 'Cards' }))
    expect(onView).toHaveBeenCalledWith('cards')
  })

  it('shows one day at a time, its items under it, Back and Next, keeping the place across the views', () => {
    const { rerender } = render(<Harness w={busy()} />)
    open()
    press('ArrowDown')
    press('ArrowUp')
    rerender(<Harness w={busy()} view="cards" />)
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
    const card = script()
    expect(card.querySelector('.su-dh')!.firstChild!.textContent).toBe('Monday')
    expect(within(card).getByRole('link', { name: /Write the spec\s*#7/ })).toBeInTheDocument()
    expect(screen.getByText('Up next')).toHaveTextContent('Up next Tuesday')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(within(script()).getByRole('link', { name: /Toast hides behind the keyboard/ }))
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/405')
  })

  it('copies the script as text, shows a tick for 2s, and announces it', async () => {
    render(<Harness />)
    open()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy as text' })) })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toMatch(COPIED)
    expect(screen.getByRole('button', { name: 'Copy as text' })).toHaveClass('done')
    expect(document.querySelector('.wk [aria-live=polite]')).toHaveTextContent('Copied')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.getByRole('button', { name: 'Copy as text' })).not.toHaveClass('done')
  })

  it('says so when the clipboard refuses, and announces a second failure again', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    document.execCommand = vi.fn(() => false)
    render(<Harness />)
    open()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy as text' })) })
    expect(screen.getByText("Couldn't copy the text. Try again.", { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy as text' })).not.toHaveClass('done')
    const live = () => document.querySelector('.wk [aria-live=polite]')!.textContent
    const first = live()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy as text' })) })
    expect(live()).not.toBe(first)
    expect(live()?.trim()).toBe(first?.trim())
  })

  it('closes on Esc and on the back arrow, giving the focus back to the button', () => {
    render(<Harness />)
    const button = screen.getByRole('button', { name: 'Standup' })
    open()
    press('Escape')
    expect(dialog()).toBeNull()
    expect(button).toHaveFocus()
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    expect(dialog()).toBeNull()
    expect(button).toHaveFocus()
  })

  it('heads the page as Settings and Metrics do: the back arrow first, the dates beside the title, Esc last', () => {
    render(<Harness />)
    open()
    const row = dialog()!.querySelector('.su-h')!
    const parts = [...row.children]
    expect(parts[0]).toBe(screen.getByRole('button', { name: 'Back to board' }))
    expect(parts[0]).toHaveAttribute('aria-keyshortcuts', 'Escape')
    expect(parts[parts.length - 1]).toHaveTextContent(/^Esc$/)
    expect(parts[parts.length - 1].tagName).toBe('KBD')
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
    const title = row.querySelector('.su-t')!
    expect(title.parentElement).toBe(row.querySelector('.su-range')!.parentElement)
  })

  it('takes Esc first wherever the focus is, so nothing else answers it', () => {
    render(<Harness />)
    open()
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(e) })
    expect(dialog()).toBeNull()
    expect(e.defaultPrevented).toBe(true)
  })

  it('keeps the focus inside: Tab wraps from the last control to the first, ⇧Tab back', () => {
    render(<Harness w={busy()} />)
    open()
    const controls = [...dialog()!.querySelectorAll<HTMLElement>('button, a[href]')]
    controls[controls.length - 1].focus()
    press('Tab')
    expect(controls[0]).toHaveFocus()
    press('Tab', { shiftKey: true })
    expect(controls[controls.length - 1]).toHaveFocus()
  })

  it('keeps the script once the week landed: a refresh while open does not rewrite it, reopening does', () => {
    const { rerender } = render(<Harness w={week({ loading: true })} />)
    open()
    rerender(<Harness />)
    expect(script().querySelector('.su-say')!.textContent).toMatch(SAID)
    const quiet = week({ data: { items: [], reviews: [], projects, board } })
    rerender(<Harness w={quiet} />)
    expect(script().querySelector('.su-say')!.textContent).toMatch(SAID)
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    open()
    expect(script()).toHaveTextContent('Quiet week so far: nothing closed yet.')
  })

  it("says when the week's earlier days could not be fetched, and asks again on each opening", () => {
    render(<Harness w={week({ failed: true })} />)
    open()
    expect(screen.getByText("Couldn't load all of this week; the script may be short.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    open()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shows one notice at a time: rate-limited, the short-week line stays hidden', () => {
    render(<Harness w={week({ failed: true })} notice={{ kind: 'rate_limited', until: '2026-12-16T05:00:00Z' }} />)
    open()
    expect(screen.getByText(/GitHub rate limit reached/)).toBeInTheDocument()
    expect(screen.queryByText(/the script may be short/)).toBeNull()
  })

  it('offline, shows the notice line once and builds from what was fetched', () => {
    render(<Harness w={week({ failed: true })} notice={{ kind: 'offline', since: '2026-12-16T02:00:00Z' }} />)
    open()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Offline, showing data from 09:00')
    expect(script().querySelector('.su-say')!.textContent).toMatch(SAID)
  })

  it('opens with ⌘⇧S', () => {
    render(<Harness />)
    const e = new KeyboardEvent('keydown', { key: 'S', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(e) })
    expect(dialog()).toBeInTheDocument()
    expect(e.defaultPrevented).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('shows bones while the week is loading, and Copy does nothing', async () => {
    render(<Harness w={week({ loading: true })} />)
    open()
    expect(screen.getByRole('status', { name: 'Loading your week' })).toBeInTheDocument()
    const copy = screen.getByRole('button', { name: 'Copy as text' })
    expect(copy).toHaveAttribute('aria-disabled', 'true')
    await act(async () => { fireEvent.click(copy) })
    expect(writeText).not.toHaveBeenCalled()
  })
})
