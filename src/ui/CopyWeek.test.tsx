import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Board, WorkItem } from '../domain/types'
import type { Week } from '../state/useMyWork'
import { CopyWeek } from './CopyWeek'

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
const EXPECTED = /^This week I (wrapped up|closed out|got through) 1 thing on Acme App: fixed toast hides behind the keyboard \(#405\)\.$/

const load = vi.fn()
const week = (over: Partial<Week> = {}): Week => ({
  data: { items: [fixed], reviews: [], projects, board }, loading: false, failed: false, load, ...over,
})
const writeText = vi.fn(async (_t: string) => {})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
  load.mockClear()
  writeText.mockReset()
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})
afterEach(() => { vi.useRealTimers() })

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Copy week' }))
const dialog = () => screen.queryByRole('dialog', { name: 'Your week so far' })

describe('Copy week', () => {
  it('opens a preview of the week over the footer, asks for the week, and focuses Copy', () => {
    render(<CopyWeek week={week()} notice={null} />)
    const button = screen.getByRole('button', { name: 'Copy week' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    open()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Recap').textContent).toMatch(EXPECTED)
    expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus()
  })

  it('copies the text to the clipboard, says Copied for 2s, and announces it', async () => {
    render(<CopyWeek week={week()} notice={null} />)
    open()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy' })) })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toMatch(EXPECTED)
    const done = screen.getByRole('button', { name: 'Copied' })
    expect(done).toHaveClass('done')
    expect(document.querySelector('.wk [aria-live=polite]')).toHaveTextContent('Copied')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.getByRole('button', { name: 'Copy' })).not.toHaveClass('done')
  })

  it('says so when the clipboard refuses, leaving the text to select', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    document.execCommand = vi.fn(() => false)
    render(<CopyWeek week={week()} notice={null} />)
    open()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy' })) })
    expect(screen.getByText("Couldn't copy. Select the text and press ⌘C.", { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
    // A second failure is announced again: the same words would not be read twice.
    const live = () => document.querySelector('.wk [aria-live=polite]')!.textContent
    const first = live()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy' })) })
    expect(live()).not.toBe(first)
    expect(live()?.trim()).toBe(first?.trim())
  })

  it('closes on Esc and on Close, giving the focus back to the button', () => {
    render(<CopyWeek week={week()} notice={null} />)
    const button = screen.getByRole('button', { name: 'Copy week' })
    open()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(dialog()).toBeNull()
    expect(button).toHaveFocus()
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(dialog()).toBeNull()
    expect(button).toHaveFocus()
  })

  it('closes on a click outside', () => {
    render(<CopyWeek week={week()} notice={null} />)
    open()
    fireEvent.mouseDown(document.body)
    expect(dialog()).toBeNull()
  })

  it('closes when the focus moves out of it, leaving the focus where it went', () => {
    render(<><CopyWeek week={week()} notice={null} /><button type="button">Elsewhere</button></>)
    open()
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' })
    fireEvent.blur(screen.getByRole('button', { name: 'Copy' }), { relatedTarget: elsewhere })
    expect(dialog()).toBeNull()
  })

  it('takes Esc first wherever the focus is, so nothing else answers it', () => {
    render(<CopyWeek week={week()} notice={null} />)
    open()
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(e) })
    expect(dialog()).toBeNull()
    expect(e.defaultPrevented).toBe(true)
  })

  it('keeps the note as it was once the week landed: a refresh while open does not rewrite it, reopening does', () => {
    const { rerender } = render(<CopyWeek week={week({ loading: true })} notice={null} />)
    open()
    rerender(<CopyWeek week={week()} notice={null} />)
    expect(screen.getByLabelText('Recap').textContent).toMatch(EXPECTED)
    const quiet = week({ data: { items: [], reviews: [], projects, board } })
    rerender(<CopyWeek week={quiet} notice={null} />)
    expect(screen.getByLabelText('Recap').textContent).toMatch(EXPECTED)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    open()
    expect(screen.getByLabelText('Recap')).toHaveTextContent('Quiet week so far: nothing closed yet.')
  })

  it("says when the week's earlier days could not be fetched, and asks again on each opening", () => {
    render(<CopyWeek week={week({ failed: true })} notice={null} />)
    open()
    expect(screen.getByText("Couldn't load all of this week; the note may be short.")).toBeInTheDocument()
    expect(screen.getByLabelText('Recap').textContent).toMatch(EXPECTED)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    open()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shows one notice at a time: rate-limited, the short-week line stays hidden', () => {
    render(<CopyWeek week={week({ failed: true })} notice={{ kind: 'rate_limited', until: '2026-12-16T05:00:00Z' }} />)
    open()
    expect(screen.getByText(/GitHub rate limit reached/)).toBeInTheDocument()
    expect(screen.queryByText("Couldn't load all of this week; the note may be short.")).toBeNull()
  })

  it('shows one notice at a time: offline, the short-week line stays hidden', () => {
    render(<CopyWeek week={week({ failed: true })} notice={{ kind: 'offline', since: '2026-12-16T02:00:00Z' }} />)
    open()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByText(/Offline, showing data from/)).toBeInTheDocument()
    expect(screen.queryByText("Couldn't load all of this week; the note may be short.")).toBeNull()
  })

  it('opens with ⌘⇧C', () => {
    render(<CopyWeek week={week()} notice={null} />)
    const e = new KeyboardEvent('keydown', { key: 'C', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })
    act(() => { document.body.dispatchEvent(e) })
    expect(dialog()).toBeInTheDocument()
    expect(e.defaultPrevented).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('shows bones while the week is loading, and Copy does nothing', async () => {
    render(<CopyWeek week={week({ loading: true })} notice={null} />)
    open()
    expect(screen.getByRole('status', { name: 'Loading your week' })).toBeInTheDocument()
    const copy = screen.getByRole('button', { name: 'Copy' })
    expect(copy).toHaveAttribute('aria-disabled', 'true')
    await act(async () => { fireEvent.click(copy) })
    expect(writeText).not.toHaveBeenCalled()
  })

  it('offline, shows the notice line and builds from what was fetched', () => {
    render(<CopyWeek week={week()} notice={{ kind: 'offline', since: '2026-12-16T02:00:00Z' }} />)
    open()
    expect(screen.getByRole('status')).toHaveTextContent('Offline, showing data from 09:00')
    expect(screen.getByLabelText('Recap').textContent).toMatch(EXPECTED)
  })
})
