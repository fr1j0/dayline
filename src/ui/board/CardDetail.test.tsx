import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Card, PullSignal, Signal, WorkItem } from '../../domain/types'
import { Viewer } from '../viewer'
import { CardDetail } from './CardDetail'

const today = new Date(2026, 11, 16, 10)
const pull = (over: Partial<PullSignal> = {}): PullSignal => ({
  number: 431, url: 'https://github.com/acme/app/pull/431', state: 'open', isDraft: false, checks: 'none', reviewDecision: null, ...over,
})
const item = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'I_427', kind: 'issue', number: 427, repo: 'acme/app', title: 'Cache project fields', url: 'https://github.com/acme/app/issues/427',
  state: 'open', closedReason: null, closedAt: null, updatedAt: new Date(today.getTime() - 2 * 3_600_000).toISOString(), issueType: null, labels: [],
  reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [pull()],
  people: [{ login: 'jo-park', avatarUrl: 'https://x/jo.png' }],
  projectValues: [{
    projectId: 'p1', updatedAt: '2026-12-16T08:00:00Z', status: { fieldName: 'Status', option: 'In review' },
    iterationId: null, size: null, estimate: null, targetDate: '2026-12-21', priority: null,
  }],
  ...over,
})
const card = (over: Partial<Card> = {}, it: Partial<WorkItem> = {}): Card => ({
  key: 'I_427', item: item(it), row: 'work', lane: 'progress', isBug: false, project: { id: 'p1', title: 'Platform', colorIndex: 2 }, alsoIn: 0, signal: null, parent: null, ...over,
})
const detail = () => screen.getByRole('region', { name: 'Details of #427 Cache project fields' })

describe('CardDetail', () => {
  it('adds what the card does not say: the description, the due date, its pull requests, who and when', async () => {
    const onOpen = vi.fn()
    render(<CardDetail card={card()} today={today} onOpen={onOpen} loadDescription={async () => 'Keep field values between refreshes.'} />)
    await waitFor(() => expect(within(detail()).getByText('Keep field values between refreshes.')).toBeInTheDocument())
    expect(within(detail()).getByText(/^Due /)).toBeInTheDocument()
    const pr = within(detail()).getByRole('button', { name: 'Open #431 on GitHub' })
    expect(pr.closest('li')).toHaveTextContent('Waiting on review')
    fireEvent.click(pr)
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/pull/431')
    expect(detail()).toHaveTextContent('jo-park')
    expect(detail()).toHaveTextContent('2h ago')
  })

  it('says so while the description loads, and when there is none', async () => {
    let done: (t: string | null) => void = () => {}
    render(<CardDetail card={card()} today={today} onOpen={() => {}} loadDescription={() => new Promise((r) => { done = r })} />)
    expect(within(detail()).getByRole('status', { name: 'Loading the description' })).toBeInTheDocument()
    done(null)
    await waitFor(() => expect(within(detail()).getByText('No description')).toBeInTheDocument())
  })

  it('says the description could not load, not that there is none', async () => {
    render(<CardDetail card={card()} today={today} onOpen={() => {}} loadDescription={() => Promise.reject(new Error('offline'))} />)
    expect(await within(detail()).findByText("Couldn't load the description")).toBeInTheDocument()
    expect(within(detail()).queryByText('No description')).toBeNull()
  })

  it('never repeats the card: no due date its signal already gives, no pulls or "updated" a large card shows, no pulls for a pull request', () => {
    const due: Signal = { kind: 'due_soon', text: 'Due tomorrow' } as Signal
    const { rerender } = render(<CardDetail card={card({ signal: due })} today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByText(/^Due /)).toBeNull()
    rerender(<CardDetail card={card()} size="large" today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByRole('button', { name: /^Open #431/ })).toBeNull()
    expect(detail()).not.toHaveTextContent('2h ago')
    rerender(<CardDetail card={card({}, { kind: 'pr' })} today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByRole('button', { name: /^Open #431/ })).toBeNull()
  })

  it('gives no due date a small card already shows as its one signal', () => {
    // Due on the 17th: tomorrow, so the small card's line says "Due tomorrow".
    const soon = { projectValues: [{ ...item().projectValues[0], targetDate: '2026-12-17' }] }
    const { rerender } = render(<CardDetail card={card({}, soon)} size="small" today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByText(/^Due /)).toBeNull()
    // A medium card shows no such line: its details give the date.
    rerender(<CardDetail card={card({}, soon)} size="medium" today={today} onOpen={() => {}} />)
    expect(within(detail()).getByText(/^Due /)).toBeInTheDocument()
  })

  it('gives no due date for done work', () => {
    render(<CardDetail card={card({ lane: 'done' })} today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByText(/^Due /)).toBeNull()
  })

  it('says when the lane was guessed, and where to choose it', () => {
    const { rerender } = render(<CardDetail card={card({ lane: 'next', unsureOf: 'Parked' })} today={today} onOpen={() => {}} />)
    expect(detail()).toHaveTextContent('Dayline doesn’t know “Parked”, so this is in Next. Choose its lane in Settings.'.replace(/’/g, "'"))
    rerender(<CardDetail card={card()} today={today} onOpen={() => {}} />)
    expect(detail()).not.toHaveTextContent('Choose its lane')
  })

  it('marks a pull request closed without merging as not merged, not as an open one', () => {
    render(<CardDetail card={card({}, { pulls: [pull({ state: 'closed' })] })} today={today} onOpen={() => {}} />)
    const row = within(detail()).getByText('#431').closest('li')!
    expect(row).toHaveTextContent('Not merged')
    expect(row.querySelector('.ic')).toHaveClass('i-fa')
  })

  describe('Ask for review', () => {
    const MINE = { author: 'jo-park', title: 'Turn the export button on again', checks: 'pass' as const }
    const show = (c: Card, size?: 'large') => render(
      <Viewer value="jo-park"><CardDetail card={c} size={size} today={today} onOpen={() => {}} /></Viewer>,
    )
    const asks = () => within(detail()).queryAllByRole('button', { name: /^Ask for review/ }).map((b) => b.getAttribute('aria-label'))

    it('sits beside each of my open pull requests, not beside others', () => {
      show(card({}, { pulls: [pull(MINE), pull({ ...MINE, number: 432, author: 'sam-lee' }), pull({ ...MINE, number: 415, state: 'merged' })] }))
      expect(asks()).toEqual(['Ask for review of #431'])
      expect(within(detail()).getByRole('button', { name: /^Ask/ }).closest('li')).toHaveTextContent('#431')
    })

    it("has a line of its own on a pull request's own card, and on a large card, which lists its pulls itself", () => {
      const { unmount } = show(card({}, { kind: 'pr', pulls: [pull(MINE)] }))
      expect(asks()).toEqual(['Ask for review of #431'])
      unmount()
      show(card({}, { pulls: [pull(MINE), pull({ ...MINE, number: 432 })] }), 'large')
      expect(asks()).toEqual(['Ask for review of #431', 'Ask for review of #432'])
      expect(detail()).toHaveTextContent('Ask for review of #432')
    })

    it('copies the message as a link and as plain text, and says so for a moment', async () => {
      vi.useFakeTimers()
      const write = vi.fn(async (_: unknown[]) => {})
      class Item { constructor(readonly parts: Record<string, Blob>) {} }
      vi.stubGlobal('ClipboardItem', Item)
      Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true })
      show(card({}, { pulls: [pull(MINE)] }))
      fireEvent.click(within(detail()).getByRole('button', { name: /^Ask/ }))
      await act(async () => {})
      const { parts } = write.mock.calls[0][0][0] as Item
      expect(Object.keys(parts).sort()).toEqual(['text/html', 'text/plain'])
      expect(within(detail()).getByRole('status')).toHaveTextContent('Message copied')
      act(() => { vi.advanceTimersByTime(2000) })
      expect(within(detail()).getByRole('status')).toBeEmptyDOMElement()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    it('copies plain text where the clipboard takes nothing else, and says when it takes nothing', async () => {
      const writeText = vi.fn(async (_: string) => {})
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      show(card({}, { pulls: [pull(MINE)] }))
      fireEvent.click(within(detail()).getByRole('button', { name: /^Ask/ }))
      await waitFor(() => expect(within(detail()).getByRole('status')).toHaveTextContent('Message copied'))
      expect(writeText.mock.calls[0][0]).toMatch(/^Review please: Turn the export button on again\n/)
      writeText.mockRejectedValue(new Error('no'))
      fireEvent.click(within(detail()).getByRole('button', { name: /^Ask/ }))
      await waitFor(() => expect(within(detail()).getByRole('status')).toHaveTextContent("Couldn't copy"))
    })
  })
})
