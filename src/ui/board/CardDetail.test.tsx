import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Card, PullSignal, Signal, WorkItem } from '../../domain/types'
import { Viewer } from '../viewer'
import { CardDetail, CardFacts } from './CardDetail'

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
/** The named facts, in order: each name with its value. */
const facts = () => [...detail().querySelectorAll('.facts > div')].map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent])

describe('CardDetail', () => {
  it('adds what the card does not say: the description, the due date, its pull requests and when it changed', async () => {
    const onOpen = vi.fn()
    render(<CardDetail card={card()} today={today} onOpen={onOpen} loadDescription={async () => 'Keep field values between refreshes.'} />)
    await waitFor(() => expect(within(detail()).getByText('Keep field values between refreshes.')).toBeInTheDocument())
    expect(facts().map(([name]) => name)).toEqual(['Updated', 'Due'])
    const pr = within(detail()).getByRole('button', { name: 'Open #431 on GitHub' })
    expect(pr.closest('li')).toHaveTextContent('Needs review')
    fireEvent.click(pr)
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/pull/431')
    expect(facts()[0]).toEqual(['Updated', '2h ago'])
    // Its avatar is on the card.
    expect(detail()).not.toHaveTextContent('jo-park')
  })

  it('says so while the description loads, and when there is none', async () => {
    let done: (t: string | null) => void = () => {}
    render(<CardDetail card={card()} today={today} onOpen={() => {}} loadDescription={() => new Promise((r) => { done = r })} />)
    expect(within(detail()).getByRole('status', { name: 'Loading the description' })).toBeInTheDocument()
    done(null)
    await waitFor(() => expect(within(detail()).getByText('No description')).toBeInTheDocument())
  })

  describe('the named facts of a pull request', () => {
    const show = (over: Partial<PullSignal>, it: Partial<WorkItem> = {}, size?: 'small' | 'large') => {
      const c = card({}, { kind: 'pr', projectValues: [], pulls: [pull({ checks: 'pass', reviewDecision: 'approved', comments: 0, ...over })], ...it })
      return render(<Viewer value="jo-park"><CardDetail card={c} size={size} today={today} onOpen={() => {}} /></Viewer>)
    }

    it('gives each its name and the same place, whatever its value, and a due date only when there is one', () => {
      const { unmount } = show({})
      expect(facts()).toEqual([['Checks', 'Passed'], ['Review', 'Approved'], ['Comments', 'None'], ['Updated', '2h ago']])
      unmount()
      show({ checks: 'fail', blocking: ['Unit tests'], comments: 2, reviewDecision: 'changes_requested' }, { projectValues: item().projectValues })
      expect(facts().slice(0, 4)).toEqual([['Checks', 'Unit tests failed'], ['Review', 'Changes requested'], ['Comments', '2 open'], ['Updated', '2h ago']])
      expect(facts()[4][0]).toBe('Due')
    })

    it('counts several failing checks, naming them in the tooltip, and says when they do not block', () => {
      const { unmount } = show({ checks: 'fail', blocking: ['Unit tests', 'Build'] })
      expect(facts()[0]).toEqual(['Checks', '2 checks failed'])
      expect(within(detail()).getByTitle('Unit tests, Build')).toBeInTheDocument()
      unmount()
      show({ optional: ['Bundle size'] })
      expect(facts()[0]).toEqual(['Optional checks', 'Bundle size'])
    })

    it('marks what the folded card counts with the same icon and tone, naming every optional check that failed', () => {
      const { unmount } = show({ checks: 'fail', blocking: ['Unit tests'], optional: ['Bundle size', 'Lint'], comments: 2 })
      expect(facts().slice(0, 2)).toEqual([['Checks', 'Unit tests failed'], ['Optional checks', 'Bundle size, Lint']])
      const marked = () => [...detail().querySelectorAll('dd.mk')].map((el) => [el.previousElementSibling!.textContent, el.className, el.querySelectorAll('svg').length])
      expect(marked()).toEqual([['Checks', 'mk bad', 1], ['Optional checks', 'mk due', 1], ['Comments', 'mk due', 1]])
      unmount()
      show({})
      expect(marked()).toEqual([])
    })

    it('counts optional checks when more than two failed, as the folded card does, naming them in the tooltip', () => {
      show({ optional: ['Bundle size', 'Lint', 'Docs'] })
      expect(facts()[0]).toEqual(['Optional checks', '3 failed'])
      expect(within(detail()).getByTitle('Bundle size, Lint, Docs')).toBeInTheDocument()
    })

    it('says no more than it knows', () => {
      const { unmount } = show({ checks: 'fail', comments: undefined, reviewDecision: null })
      expect(facts()).toEqual([['Checks', 'Failing'], ['Updated', '2h ago']])
      // Marked as the folded card marks it, with a name or without.
      expect(detail().querySelector('dd.mk.bad svg')).toBeInTheDocument()
      unmount()
      show({ state: 'merged' })
      expect(facts()).toEqual([['Updated', '2h ago']])
    })

    it('puts Ask for review where its review would be said, and Needed for one that is not mine', () => {
      const { unmount } = show({ reviewDecision: 'review_required', author: 'jo-park', title: 'Cache' })
      expect(within(detail()).getByRole('button', { name: 'Ask for review of #431' }).closest('.facts > div')).toHaveTextContent(/^Review/)
      unmount()
      show({ reviewDecision: 'review_required', author: 'sam-lee' })
      expect(facts()[1]).toEqual(['Review', 'Needed'])
    })

    it('names the people on a small card only, which shows no avatars', () => {
      show({}, {}, 'small')
      expect(facts()).toContainEqual(['Who', 'jo-park'])
    })
  })

  it('never says when done work was updated, and leaves out the band with nothing else to say', () => {
    const { container, rerender } = render(<CardFacts open card={card({ lane: 'done' }, { pulls: [] })} today={today} onOpen={() => {}} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<CardDetail card={card({ lane: 'done' })} link today={today} onOpen={() => {}} />)
    expect(within(detail()).getByRole('button', { name: 'Open #427 on GitHub' })).toBeInTheDocument()
    expect(detail()).not.toHaveTextContent('Updated')
  })

  it('leaves out the band of a large card that has nothing to add', () => {
    const c = card({}, { projectValues: [], pulls: [] })
    const { container } = render(<CardFacts open card={c} size="large" today={today} onOpen={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says the description could not load, not that there is none', async () => {
    render(<CardDetail card={card()} today={today} onOpen={() => {}} loadDescription={() => Promise.reject(new Error('offline'))} />)
    expect(await within(detail()).findByText("Couldn't load the description")).toBeInTheDocument()
    expect(within(detail()).queryByText('No description')).toBeNull()
  })

  it('never repeats the card: no due date its signal already gives, no pulls or "updated" a large card shows, no pulls for a pull request', () => {
    const due: Signal = { kind: 'due_soon', text: 'Due tomorrow' } as Signal
    const { rerender } = render(<CardDetail card={card({ signal: due })} today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByText('Due')).toBeNull()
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
    expect(within(detail()).queryByText('Due')).toBeNull()
    // A medium card shows no such line: its details give the date.
    rerender(<CardDetail card={card({}, soon)} size="medium" today={today} onOpen={() => {}} />)
    expect(within(detail()).getByText('Due')).toBeInTheDocument()
  })

  it('gives no due date for done work', () => {
    render(<CardDetail card={card({ lane: 'done' })} today={today} onOpen={() => {}} />)
    expect(within(detail()).queryByText('Due')).toBeNull()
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

    it("is among the facts of a pull request's own card, and has a line each on a large card with several, which lists them itself", () => {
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
